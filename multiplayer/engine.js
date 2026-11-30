// Room + match engine as pure functions over a JSON room state (stored in the database between requests).
// There are no timers: every request calls tick(room, now), which advances the match to wherever the
// server clock says it should be. All scoring happens here on the server.
//
// fx collects side effects: fx.emit('room' | playerId, event, data) and fx.ended (match result to persist).
import crypto from 'node:crypto';
import { randomChallenge, easyChallenge, ctfBoard, publicChallenge, checkAnswer } from './challengeGen.js';

export const MODES = {
  hvh: { name: 'Hacker vs Hacker', teams: false, max: 8, rounds: 8, roundTime: 30, desc: 'Free-for-all. First correct answer earns the most points.' },
  rvb: { name: 'Red Team vs Blue Team', teams: true, max: 10, rounds: 8, roundTime: 35, desc: 'Red gets offensive challenges, Blue gets defensive ones. Team score wins.' },
  ctf: { name: 'CTF Battle', teams: false, max: 8, duration: 300, board: 8, desc: 'A board of challenges, 5 minutes. First blood bonus +50.' },
  speed: { name: 'Speed Hacking Challenge', teams: false, max: 8, rounds: 10, roundTime: 15, desc: '10 rapid-fire challenges. The faster you answer, the more you score.' },
};
const COUNTDOWN_MS = 3000;
const REVEAL_MS = 2500;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)]).join('');

export function newFx() {
  const fx = { events: [], ended: null };
  fx.emit = (to, ev, data) => fx.events.push({ to, ev, data });
  return fx;
}

export function createRoom({ code, mode, isPublic, hostId, maxPlayers, now }) {
  const cfg = MODES[mode];
  return {
    code, mode, isPublic: !!isPublic, hostId, maxPlayers: Math.min(maxPlayers || cfg.max, cfg.max),
    state: 'lobby', teamScores: { red: 0, blue: 0 }, players: [], match: null, lastResult: null, createdAt: now,
  };
}

const cfgOf = (room) => MODES[room.mode];
export const isFull = (room) => room.players.length >= room.maxPlayers;
export const findPlayer = (room, id) => room.players.find((p) => p.id === id);

export function addPlayer(room, p) {
  let team = null;
  if (cfgOf(room).teams) {
    const red = room.players.filter((x) => x.team === 'red').length;
    team = red <= room.players.length - red ? 'red' : 'blue';
  }
  room.players.push({ id: p.id, nickname: p.nickname, avatar: p.avatar, rating: p.rating, team, ready: false, score: 0, solved: [], lastWrong: 0 });
}

export function removePlayer(room, id, now, fx) {
  room.players = room.players.filter((p) => p.id !== id);
  if (room.hostId === id) room.hostId = room.players[0]?.id || null;
  if (room.state !== 'lobby' && room.players.length === 0) abort(room);
  else if (room.state !== 'lobby' && room.players.length < 2 && room.match?.rated) end(room, now, fx);
}

export function setTeam(room, id, team) {
  const p = findPlayer(room, id);
  if (!p || !cfgOf(room).teams || room.state !== 'lobby' || !['red', 'blue'].includes(team)) return false;
  const count = room.players.filter((x) => x.team === team).length;
  if (count >= room.players.length - count + 1) return false; // keep teams balanced
  p.team = team;
  return true;
}

export function snapshot(room) {
  const cfg = cfgOf(room);
  return {
    code: room.code, mode: room.mode, modeName: cfg.name, modeDesc: cfg.desc, isPublic: room.isPublic,
    maxPlayers: room.maxPlayers, hostId: room.hostId, state: room.state, teamScores: room.teamScores,
    nextAt: nextDeadline(room),
    players: room.players.map((p) => ({ id: p.id, nickname: p.nickname, avatar: p.avatar, rating: p.rating, team: p.team, ready: p.ready, score: p.score, solved: p.solved.length })),
  };
}

/** When the room next needs a tick (ms), or null. */
export function nextDeadline(room) {
  const m = room.match;
  if (!m || room.state === 'lobby') return null;
  return m.deadline;
}

// ---------------- match lifecycle ----------------
export function start(room, now, fx) {
  if (room.state !== 'lobby') return 'Match already running.';
  if (cfgOf(room).teams && room.players.length >= 2) {
    const reds = room.players.filter((p) => p.team === 'red').length;
    if (reds === 0 || reds === room.players.length) return 'Both teams need at least one player.';
  }
  room.state = 'countdown';
  for (const p of room.players) { p.score = 0; p.solved = []; p.lastWrong = 0; }
  room.teamScores = { red: 0, blue: 0 };
  const rated = room.players.length >= 2;
  room.match = { id: crypto.randomUUID(), rated, startedAt: now, round: 0, phase: 'countdown', deadline: now + COUNTDOWN_MS };
  fx.emit('room', 'match:countdown', { seconds: COUNTDOWN_MS / 1000, rated, mode: room.mode, modeName: cfgOf(room).name, matchId: room.match.id });
  return null;
}

/** Advances the match to the current time. Returns true if anything changed. */
export function tick(room, now, fx) {
  let changed = false;
  for (let guard = 0; guard < 50; guard++) {
    const m = room.match;
    if (!m || room.state === 'lobby' || now < m.deadline) break;
    changed = true;
    if (m.phase === 'countdown') {
      room.state = 'playing';
      if (room.mode === 'ctf') beginCtf(room, now, fx); else nextRound(room, now, fx);
    } else if (m.phase === 'round') {
      endRound(room, now, fx);
    } else if (m.phase === 'reveal') {
      nextRound(room, now, fx);
    } else if (m.phase === 'ctf') {
      end(room, now, fx);
    }
  }
  return changed;
}

const challengeFor = (room, p) => (room.mode === 'rvb' ? room.match.challenges[p.team] : room.match.challenges.all);

function nextRound(room, now, fx) {
  const m = room.match;
  const cfg = cfgOf(room);
  m.round++;
  if (m.round > cfg.rounds) return end(room, now, fx);
  m.challenges = room.mode === 'rvb'
    ? { red: randomChallenge('red'), blue: randomChallenge('blue') }
    : { all: room.mode === 'speed' ? easyChallenge() : randomChallenge() };
  m.solvedRound = {};
  m.phase = 'round';
  m.roundStart = now;
  m.endsAt = now + cfg.roundTime * 1000;
  m.deadline = m.endsAt;
  if (room.mode === 'rvb') {
    for (const p of room.players) fx.emit(p.id, 'match:round', roundView(room, p, now));
  } else {
    fx.emit('room', 'match:round', roundView(room, room.players[0], now));
  }
}

function roundView(room, p, now) {
  const m = room.match;
  const cfg = cfgOf(room);
  return {
    matchId: m.id, round: m.round, total: cfg.rounds, endsAt: m.endsAt, serverNow: now, duration: cfg.roundTime,
    team: p?.team || null, challenge: publicChallenge(challengeFor(room, p || {})),
  };
}

const reveal = (c) => (c.type === 'choice' ? c.choices[Number(c.answer)] : c.answer);

function endRound(room, now, fx) {
  const m = room.match;
  m.phase = 'reveal';
  m.deadline = now + REVEAL_MS;
  const answers = room.mode === 'rvb'
    ? { red: reveal(m.challenges.red), blue: reveal(m.challenges.blue) }
    : { all: reveal(m.challenges.all) };
  m.revealed = answers;
  fx.emit('room', 'match:roundEnd', { matchId: m.id, round: m.round, answers });
}

function beginCtf(room, now, fx) {
  const m = room.match;
  const cfg = cfgOf(room);
  m.board = ctfBoard(cfg.board);
  m.firstBlood = {};
  m.phase = 'ctf';
  m.endsAt = now + cfg.duration * 1000;
  m.deadline = m.endsAt;
  fx.emit('room', 'match:board', boardView(room, now));
}

const boardView = (room, now) => ({ matchId: room.match.id, challenges: room.match.board.map(publicChallenge), endsAt: room.match.endsAt, serverNow: now });

/** Everything a (re)connecting client needs to draw the current match for player pid. */
export function matchView(room, pid, now) {
  const m = room.match;
  const p = findPlayer(room, pid);
  if (!m || room.state === 'lobby' || !p) return null;
  if (m.phase === 'countdown') {
    return { kind: 'countdown', matchId: m.id, seconds: Math.max(1, Math.ceil((m.deadline - now) / 1000)), rated: m.rated, modeName: cfgOf(room).name };
  }
  if (m.phase === 'ctf') return { kind: 'ctf', ...boardView(room, now), solved: p.solved };
  const view = { kind: 'round', ...roundView(room, p, now), solved: !!m.solvedRound[pid] };
  if (m.phase === 'reveal') view.reveal = p.team ? m.revealed[p.team] : m.revealed.all;
  return view;
}

/** Returns { ok } | { wrong, cooldown? } | { ignored } */
export function answer(room, pid, { challengeId, answer: value }, now, fx) {
  const p = findPlayer(room, pid);
  const m = room.match;
  if (!p || room.state !== 'playing' || !m) return { ignored: true };
  if (now - p.lastWrong < 1500) return { wrong: true, cooldown: true };

  if (room.mode === 'ctf') {
    if (m.phase !== 'ctf') return { ignored: true };
    const c = m.board.find((x) => x.id === challengeId);
    if (!c || p.solved.includes(c.id)) return { ignored: true };
    if (!checkAnswer(c, value)) { p.lastWrong = now; return { wrong: true, challengeId }; }
    const first = !m.firstBlood[c.id];
    if (first) m.firstBlood[c.id] = pid;
    const pts = c.points + (first ? 50 : 0);
    p.solved.push(c.id);
    p.score += pts;
    fx.emit('room', 'match:solved', { matchId: m.id, playerId: pid, nickname: p.nickname, challengeId: c.id, title: c.title, points: pts, firstBlood: first });
    if (room.players.every((x) => x.solved.length === m.board.length)) m.deadline = Math.min(m.deadline, now + 800);
    return { ok: true };
  }

  if (m.phase !== 'round') return { ignored: true };
  const c = challengeFor(room, p);
  if (!c || c.id !== challengeId || m.solvedRound[pid]) return { ignored: true };
  if (!checkAnswer(c, value)) {
    p.lastWrong = now;
    p.score = Math.max(0, p.score - 5);
    return { wrong: true, challengeId };
  }
  const cfg = cfgOf(room);
  const order = Object.values(m.solvedRound).filter((x) => x.cid === c.id).length + 1;
  const frac = Math.max(0, (m.endsAt - now) / (cfg.roundTime * 1000));
  const pts = room.mode === 'speed'
    ? 50 + Math.round(100 * frac)
    : [100, 80, 65, 50][Math.min(order - 1, 3)] + Math.round(20 * frac);
  m.solvedRound[pid] = { cid: c.id, pts };
  p.score += pts;
  if (p.team) room.teamScores[p.team] += pts;
  p.solved.push(c.id);
  fx.emit('room', 'match:solved', { matchId: m.id, playerId: pid, nickname: p.nickname, team: p.team, points: pts, order, title: c.title });
  if (Object.keys(m.solvedRound).length >= room.players.length) m.deadline = Math.min(m.deadline, now + 700);
  return { ok: true };
}

function abort(room) {
  room.state = 'lobby';
  room.match = null;
}

export function end(room, now, fx) {
  if (room.state !== 'playing' && room.state !== 'countdown') return;
  const m = room.match;
  const cfg = cfgOf(room);
  const list = [...room.players].sort((a, b) => b.score - a.score);
  const results = new Map();
  let winnerTeam = null;
  if (cfg.teams) {
    const { red, blue } = room.teamScores;
    winnerTeam = red === blue ? null : red > blue ? 'red' : 'blue';
    for (const p of list) results.set(p.id, winnerTeam === null ? 'draw' : p.team === winnerTeam ? 'win' : 'loss');
  } else {
    const top = list[0]?.score ?? 0;
    const tops = list.filter((p) => p.score === top);
    for (const p of list) {
      if (tops.length === list.length) results.set(p.id, 'draw');
      else if (p.score === top) results.set(p.id, tops.length > 1 ? 'draw' : 'win');
      else results.set(p.id, 'loss');
    }
  }

  // Elo-style rating change
  const deltas = new Map(list.map((p) => [p.id, 0]));
  const rated = !!m?.rated && list.length >= 2;
  if (rated) {
    const K = 32;
    if (cfg.teams) {
      const avg = (t) => { const xs = list.filter((p) => p.team === t); return xs.reduce((s, p) => s + p.rating, 0) / (xs.length || 1); };
      const rR = avg('red'), rB = avg('blue');
      const eR = 1 / (1 + 10 ** ((rB - rR) / 400));
      const sR = winnerTeam === null ? 0.5 : winnerTeam === 'red' ? 1 : 0;
      for (const p of list) deltas.set(p.id, Math.round(p.team === 'red' ? K * (sR - eR) : K * ((1 - sR) - (1 - eR))));
    } else {
      for (const a of list) {
        let d = 0;
        for (const b of list) {
          if (a === b) continue;
          const s = a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0;
          const e = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
          d += (K * (s - e)) / (list.length - 1);
        }
        deltas.set(a.id, Math.round(d));
      }
    }
  }

  const standings = list.map((p, i) => ({
    place: i + 1, id: p.id, nickname: p.nickname, avatar: p.avatar, team: p.team, score: p.score,
    result: results.get(p.id), ratingDelta: deltas.get(p.id), solved: p.solved.length,
  }));
  room.state = 'lobby';
  for (const p of room.players) { p.ready = false; p.rating += deltas.get(p.id) || 0; }
  const matchId = m?.id || crypto.randomUUID();
  const result = { matchId, standings, teamScores: room.teamScores, winnerTeam, rated, mode: room.mode, modeName: cfg.name };
  room.lastResult = { ...result, endedAt: now };
  room.match = null;
  fx.ended = { id: matchId, startedAt: m?.startedAt || now, ...result };
  fx.emit('room', 'match:end', result);
}
