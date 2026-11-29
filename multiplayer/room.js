// Room + match engine. All scoring happens here on the server.
import crypto from 'node:crypto';
import { randomChallenge, easyChallenge, ctfBoard, publicChallenge, checkAnswer } from './challengeGen.js';

export const MODES = {
  hvh: { name: 'Hacker vs Hacker', teams: false, max: 8, rounds: 8, roundTime: 30, desc: 'Free-for-all. First correct answer earns the most points.' },
  rvb: { name: 'Red Team vs Blue Team', teams: true, max: 10, rounds: 8, roundTime: 35, desc: 'Red gets offensive challenges, Blue gets defensive ones. Team score wins.' },
  ctf: { name: 'CTF Battle', teams: false, max: 8, duration: 300, board: 8, desc: 'A board of challenges, 5 minutes. First blood bonus +50.' },
  speed: { name: 'Speed Hacking Challenge', teams: false, max: 8, rounds: 10, roundTime: 15, desc: '10 rapid-fire challenges. The faster you answer, the more you score.' },
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)]).join('');

export class Room {
  constructor({ code, mode, isPublic, hostId, maxPlayers, emit, emitTo, onEnd }) {
    this.code = code;
    this.mode = mode;
    this.cfg = MODES[mode];
    this.isPublic = isPublic;
    this.hostId = hostId;
    this.maxPlayers = Math.min(maxPlayers || this.cfg.max, this.cfg.max);
    this.players = new Map();
    this.state = 'lobby';
    this.emit = emit;       // (event, data) -> room broadcast
    this.emitTo = emitTo;   // (playerId, event, data)
    this.onEnd = onEnd;     // (room, result) -> persistence
    this.timers = new Set();
    this.match = null;
    this.teamScores = { red: 0, blue: 0 };
    this.createdAt = Date.now();
  }

  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
    return t;
  }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  get full() { return this.players.size >= this.maxPlayers; }

  add(p) {
    let team = null;
    if (this.cfg.teams) {
      const red = [...this.players.values()].filter((x) => x.team === 'red').length;
      team = red <= this.players.size - red ? 'red' : 'blue';
    }
    this.players.set(p.id, { id: p.id, nickname: p.nickname, avatar: p.avatar, rating: p.rating, team, ready: false, score: 0, solved: new Set(), lastWrong: 0 });
  }

  remove(id) {
    this.players.delete(id);
    if (this.hostId === id) this.hostId = this.players.keys().next().value || null;
    if (this.state === 'playing' && this.players.size === 0) this.abort();
    else if (this.state === 'playing' && this.players.size < 2 && this.match?.rated) this.end();
  }

  setTeam(id, team) {
    const p = this.players.get(id);
    if (!p || !this.cfg.teams || this.state !== 'lobby' || !['red', 'blue'].includes(team)) return false;
    const count = [...this.players.values()].filter((x) => x.team === team).length;
    const other = this.players.size - count;
    if (count >= other + 1) return false; // keep teams balanced
    p.team = team;
    return true;
  }

  snapshot() {
    return {
      code: this.code, mode: this.mode, modeName: this.cfg.name, modeDesc: this.cfg.desc, isPublic: this.isPublic,
      maxPlayers: this.maxPlayers, hostId: this.hostId, state: this.state, teamScores: this.teamScores,
      players: [...this.players.values()].map((p) => ({ id: p.id, nickname: p.nickname, avatar: p.avatar, rating: p.rating, team: p.team, ready: p.ready, score: p.score, solved: p.solved.size })),
    };
  }
  sync() { this.emit('room:update', this.snapshot()); }

  // ---------------- match lifecycle ----------------
  start() {
    if (this.state !== 'lobby') return 'Match already running.';
    if (this.cfg.teams && this.players.size >= 2) {
      const reds = [...this.players.values()].filter((p) => p.team === 'red').length;
      if (reds === 0 || reds === this.players.size) return 'Both teams need at least one player.';
    }
    this.state = 'countdown';
    for (const p of this.players.values()) { p.score = 0; p.solved = new Set(); }
    this.teamScores = { red: 0, blue: 0 };
    const rated = this.players.size >= 2;
    this.match = { id: crypto.randomUUID(), rated, startedAt: Date.now(), round: 0 };
    this.emit('match:countdown', { seconds: 3, rated, mode: this.mode, modeName: this.cfg.name });
    this.sync();
    this.later(() => this.begin(), 3000);
    return null;
  }

  begin() {
    this.state = 'playing';
    this.sync();
    if (this.mode === 'ctf') this.beginCtf();
    else this.nextRound();
  }

  challengeFor(p) {
    const ch = this.match.challenges;
    return this.mode === 'rvb' ? ch[p.team] : ch.all;
  }

  nextRound() {
    const m = this.match;
    m.round++;
    if (m.round > this.cfg.rounds) return this.end();
    m.challenges = this.mode === 'rvb'
      ? { red: randomChallenge('red'), blue: randomChallenge('blue') }
      : { all: this.mode === 'speed' ? easyChallenge() : randomChallenge() };
    m.solvedRound = new Map();
    m.roundStart = Date.now();
    m.endsAt = m.roundStart + this.cfg.roundTime * 1000;
    m.roundOpen = true;
    for (const p of this.players.values()) {
      this.emitTo(p.id, 'match:round', {
        round: m.round, total: this.cfg.rounds, endsAt: m.endsAt, serverNow: Date.now(), duration: this.cfg.roundTime,
        team: p.team, challenge: publicChallenge(this.challengeFor(p)),
      });
    }
    m.roundTimer = this.later(() => this.endRound(), this.cfg.roundTime * 1000);
  }

  endRound() {
    const m = this.match;
    if (!m?.roundOpen) return;
    m.roundOpen = false;
    clearTimeout(m.roundTimer);
    this.timers.delete(m.roundTimer);
    const reveal = (c) => (c.type === 'choice' ? c.choices[Number(c.answer)] : c.answer);
    const answers = this.mode === 'rvb'
      ? { red: reveal(m.challenges.red), blue: reveal(m.challenges.blue) }
      : { all: reveal(m.challenges.all) };
    this.emit('match:roundEnd', { round: m.round, answers });
    this.later(() => this.nextRound(), 2500);
  }

  beginCtf() {
    const m = this.match;
    m.board = ctfBoard(this.cfg.board);
    m.firstBlood = new Map();
    m.endsAt = Date.now() + this.cfg.duration * 1000;
    this.emit('match:board', { challenges: m.board.map(publicChallenge), endsAt: m.endsAt, serverNow: Date.now() });
    this.later(() => this.end(), this.cfg.duration * 1000);
  }

  answer(pid, { challengeId, answer }) {
    const p = this.players.get(pid);
    const m = this.match;
    if (!p || this.state !== 'playing' || !m) return;
    const now = Date.now();
    if (now - p.lastWrong < 1500) return this.emitTo(pid, 'match:wrong', { cooldown: true });

    if (this.mode === 'ctf') {
      const c = m.board.find((x) => x.id === challengeId);
      if (!c || p.solved.has(c.id)) return;
      if (!checkAnswer(c, answer)) { p.lastWrong = now; return this.emitTo(pid, 'match:wrong', { challengeId }); }
      const first = !m.firstBlood.has(c.id);
      if (first) m.firstBlood.set(c.id, pid);
      const pts = c.points + (first ? 50 : 0);
      p.solved.add(c.id);
      p.score += pts;
      this.emit('match:solved', { playerId: pid, nickname: p.nickname, challengeId: c.id, title: c.title, points: pts, firstBlood: first });
      this.sync();
      const allDone = [...this.players.values()].every((x) => x.solved.size === m.board.length);
      if (allDone) this.later(() => this.end(), 800);
      return;
    }

    if (!m.roundOpen) return;
    const c = this.challengeFor(p);
    if (!c || c.id !== challengeId || m.solvedRound.has(pid)) return;
    if (!checkAnswer(c, answer)) {
      p.lastWrong = now;
      p.score = Math.max(0, p.score - 5);
      this.sync();
      return this.emitTo(pid, 'match:wrong', { challengeId });
    }
    const order = [...m.solvedRound.values()].filter((x) => x.cid === c.id).length + 1;
    const frac = Math.max(0, (m.endsAt - now) / (this.cfg.roundTime * 1000));
    const pts = this.mode === 'speed'
      ? 50 + Math.round(100 * frac)
      : [100, 80, 65, 50][Math.min(order - 1, 3)] + Math.round(20 * frac);
    m.solvedRound.set(pid, { cid: c.id, pts });
    p.score += pts;
    if (p.team) this.teamScores[p.team] += pts;
    p.solved.add(c.id);
    this.emit('match:solved', { playerId: pid, nickname: p.nickname, team: p.team, points: pts, order, title: c.title });
    this.sync();
    if (m.solvedRound.size >= this.players.size) this.later(() => this.endRound(), 700);
  }

  abort() {
    this.clearTimers();
    this.state = 'lobby';
    this.match = null;
  }

  end() {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    const m = this.match;
    this.clearTimers();
    const list = [...this.players.values()].sort((a, b) => b.score - a.score);
    const results = new Map();
    let winnerTeam = null;
    if (this.cfg.teams) {
      const { red, blue } = this.teamScores;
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
    const rated = m?.rated && list.length >= 2;
    if (rated) {
      const K = 32;
      if (this.cfg.teams) {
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
      result: results.get(p.id), ratingDelta: deltas.get(p.id), solved: p.solved.size,
    }));
    this.state = 'lobby';
    for (const p of this.players.values()) { p.ready = false; p.rating += deltas.get(p.id) || 0; }
    const result = { standings, teamScores: this.teamScores, winnerTeam, rated, mode: this.mode, modeName: this.cfg.name };
    this.onEnd?.(this, { id: m?.id || crypto.randomUUID(), startedAt: m?.startedAt || Date.now(), ...result });
    this.emit('match:end', result);
    this.match = null;
    this.sync();
  }
}
