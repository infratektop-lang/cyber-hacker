// Multiplayer over plain HTTP + a database, so it runs on stateless servers (Vercel functions) as well as
// on a normal Node process. Every command runs in one transaction: load room → advance clock → apply →
// save → append events. Clients then fetch their events via poll(); pokes (bus.js) only say "poll now".
import express from 'express';
import { query, one, tx } from '../database/db.js';
import { repo } from '../database/repo.js';
import { requirePlayer } from '../backend/middleware/auth.js';
import { rateLimit } from '../backend/middleware/security.js';
import { grant, checkAchievements } from '../backend/services/progress.js';
import * as E from './engine.js';
import { poke, topicFor, realtimeConfig, sseHandler, sseEnabled } from './bus.js';

const ONLINE_MS = 40_000;        // a player counts as online if they polled this recently
const EVENT_WINDOW_MS = 6_000;   // poll overlap (clients de-duplicate by event id)
const EVENT_TTL_MS = 120_000;
const CODE_RE = /^[A-Z0-9]{5}$/;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const roomCh = (code) => 'room:' + code;
const playerCh = (pid) => 'p:' + pid;

// ---------- per-player throttles (best effort: per server instance) ----------
const limits = new Map();
function limited(pid, key, max, windowMs) {
  const now = Date.now();
  const k = pid + ':' + key;
  const list = (limits.get(k) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { limits.set(k, list); return true; }
  list.push(now);
  limits.set(k, list);
  if (limits.size > 5000) limits.clear();
  return false;
}

// ---------- context collected during one transaction ----------
function newCtx(pid) {
  return { pid, now: Date.now(), events: [], channels: new Set() };
}
function emit(ctx, channel, ev, data) {
  ctx.events.push({ channel, ev, data });
  ctx.channels.add(channel);
}
function flushFx(ctx, room, fx) {
  for (const e of fx.events) emit(ctx, e.to === 'room' ? roomCh(room.code) : playerCh(e.to), e.ev, e.data);
}

// ---------- storage ----------
async function lockRoom(code) {
  const row = await one('SELECT state FROM mp_rooms WHERE code = $1 FOR UPDATE', [code]);
  return row ? row.state : null;
}
async function saveRoom(ctx, room) {
  if (!room.players.length) {
    await query('DELETE FROM mp_rooms WHERE code = $1', [room.code]);
    return;
  }
  const open = room.isPublic && room.state === 'lobby' && !E.isFull(room) ? 1 : 0;
  const { _dirty, ...data } = room; // eslint-disable-line no-unused-vars
  await query(`INSERT INTO mp_rooms (code, state, is_open, updated_at) VALUES ($1, ($2::text)::jsonb, $3, $4)
               ON CONFLICT (code) DO UPDATE SET state = EXCLUDED.state, is_open = EXCLUDED.is_open, updated_at = EXCLUDED.updated_at`,
  [room.code, JSON.stringify(data), open, ctx.now]);
}
async function getPresence(pid) {
  return one('SELECT * FROM mp_presence WHERE player_id = $1', [pid]);
}
async function setRoomOf(ctx, pid, code) {
  await query(`INSERT INTO mp_presence (player_id, last_seen, room_code) VALUES ($1, $2, $3)
               ON CONFLICT (player_id) DO UPDATE SET room_code = EXCLUDED.room_code`, [pid, ctx.now, code]);
}
async function writeEvents(ctx) {
  for (const e of ctx.events) {
    const row = await one('INSERT INTO mp_events (channel, ev, data, created_at) VALUES ($1, $2, ($3::text)::jsonb, $4) RETURNING id',
      [e.channel, e.ev, JSON.stringify(e.data ?? {}), ctx.now]);
    e.id = row.id;
  }
}

/** Removes players who stopped polling or moved elsewhere, then advances the match clock. */
async function refreshRoom(ctx, room) {
  const ids = room.players.map((p) => p.id);
  const rows = ids.length ? await query('SELECT player_id, last_seen, room_code FROM mp_presence WHERE player_id = ANY($1::text[])', [ids]) : [];
  const fresh = new Set(rows.filter((r) => r.room_code === room.code && ctx.now - r.last_seen < ONLINE_MS).map((r) => r.player_id));
  const fx = E.newFx();
  let changed = false;
  for (const p of [...room.players]) {
    if (fresh.has(p.id)) continue;
    E.removePlayer(room, p.id, ctx.now, fx);
    emit(ctx, roomCh(room.code), 'chat:msg', { system: true, text: `${p.nickname} disconnected.`, ts: ctx.now, scope: 'room' });
    changed = true;
  }
  if (E.tick(room, ctx.now, fx)) changed = true;
  if (fx.events.length) changed = true;
  flushFx(ctx, room, fx);
  await persistMatch(ctx, fx.ended);
  return changed;
}

async function persistMatch(ctx, result) {
  if (!result) return;
  await repo.saveMatch({ id: result.id, mode: result.mode, rated: result.rated, startedAt: result.startedAt, result });
  if (!result.rated) return;
  for (const s of result.standings) {
    if (!(await repo.getPlayer(s.id))) continue;
    await repo.applyMatchResult(s.id, s.ratingDelta, s.result);
    const win = s.result === 'win';
    await grant(s.id, win ? 50 : 20, win ? 40 : 15, 'match', E.MODES[result.mode].name);
    const ach = await checkAchievements(s.id);
    emit(ctx, playerCh(s.id), 'player:refresh', { newAchievements: ach });
  }
  emit(ctx, 'lobby', 'lobby:changed', {});
}

/** Loads + locks + refreshes a room. Returns null if it does not exist. */
async function openRoom(ctx, code) {
  const room = await lockRoom(code);
  if (!room) return null;
  room._dirty = await refreshRoom(ctx, room);
  return room;
}
async function closeRoom(ctx, room) {
  if (room._dirty !== false) { delete room._dirty; await saveRoom(ctx, room); }
}

// ---------- room membership ----------
async function leaveCurrentRoom(ctx, pid) {
  const pres = await getPresence(pid);
  if (!pres?.room_code) return;
  const room = await lockRoom(pres.room_code);
  await setRoomOf(ctx, pid, null);
  if (!room) return;
  const p = E.findPlayer(room, pid);
  const fx = E.newFx();
  E.removePlayer(room, pid, ctx.now, fx);
  flushFx(ctx, room, fx);
  await persistMatch(ctx, fx.ended);
  if (p && room.players.length) {
    emit(ctx, roomCh(room.code), 'chat:msg', { system: true, text: `${p.nickname} left the room.`, ts: ctx.now, scope: 'room' });
    emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
  }
  await saveRoom(ctx, room);
  emit(ctx, 'lobby', 'lobby:changed', {});
}

async function joinRoom(ctx, pid, room) {
  if (E.findPlayer(room, pid)) return null;
  if (E.isFull(room)) return 'Room is full.';
  if (room.state !== 'lobby') return 'Match already in progress.';
  const p = await repo.getPlayer(pid);
  if (!p) return 'Unknown player.';
  E.addPlayer(room, p);
  await setRoomOf(ctx, pid, room.code);
  await query('DELETE FROM mp_queue WHERE player_id = $1', [pid]);
  emit(ctx, roomCh(room.code), 'chat:msg', { system: true, text: `${p.nickname} joined the room.`, ts: ctx.now, scope: 'room' });
  emit(ctx, 'lobby', 'lobby:changed', {});
  return null;
}

async function newRoomCode() {
  for (;;) {
    const code = E.makeCode();
    if (!(await one('SELECT 1 AS x FROM mp_rooms WHERE code = $1', [code]))) return code;
  }
}

// ---------- matchmaking ----------
async function tryMatchmake(ctx, mode) {
  await query('SELECT pg_advisory_xact_lock(hashtext($1))', ['mm:' + mode]);
  const rows = await query(`SELECT q.player_id FROM mp_queue q JOIN mp_presence pr ON pr.player_id = q.player_id
                            WHERE q.mode = $1 AND pr.last_seen > $2 ORDER BY q.joined_at`, [mode, ctx.now - ONLINE_MS]);
  if (rows.length < 2) return rows.length;
  const group = rows.slice(0, mode === 'rvb' ? 6 : 4).map((r) => r.player_id);
  await query('DELETE FROM mp_queue WHERE player_id = ANY($1::text[])', [group]);
  const room = E.createRoom({ code: await newRoomCode(), mode, isPublic: true, hostId: group[0], maxPlayers: E.MODES[mode].max, now: ctx.now });
  for (const id of group) {
    await leaveCurrentRoom(ctx, id);
    await joinRoom(ctx, id, room);
    emit(ctx, playerCh(id), 'mm:matched', { code: room.code });
  }
  const fx = E.newFx();
  E.start(room, ctx.now, fx);
  flushFx(ctx, room, fx);
  emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
  await saveRoom(ctx, room);
  return 0;
}

// ---------- lobby data ----------
async function lobbyData(ctx) {
  const since = ctx.now - ONLINE_MS;
  const [players, rooms] = await Promise.all([
    query(`SELECT p.id, p.nickname, p.avatar, p.rating, r.state->>'state' AS room_state
           FROM mp_presence pr JOIN players p ON p.id = pr.player_id
           LEFT JOIN mp_rooms r ON r.code = pr.room_code
           WHERE pr.last_seen > $1 ORDER BY pr.last_seen DESC LIMIT 100`, [since]),
    query(`SELECT r.state FROM mp_rooms r WHERE r.is_open = 1
           AND EXISTS (SELECT 1 FROM mp_presence pr WHERE pr.room_code = r.code AND pr.last_seen > $1)
           ORDER BY r.updated_at DESC LIMIT 30`, [since]),
  ]);
  const count = (await one('SELECT COUNT(*)::int AS n FROM mp_presence WHERE last_seen > $1', [since])).n;
  return {
    online: {
      count,
      players: players.map((p) => ({
        id: p.id, nickname: p.nickname, avatar: p.avatar, rating: p.rating,
        status: !p.room_state ? 'idle' : p.room_state === 'lobby' ? 'in lobby' : 'in match',
      })),
    },
    rooms: rooms.map(({ state: r }) => ({
      code: r.code, mode: r.mode, modeName: E.MODES[r.mode].name, players: r.players.length, maxPlayers: r.maxPlayers,
      host: r.players.find((p) => p.id === r.hostId)?.nickname,
    })),
  };
}

// ---------- commands ----------
const COMMANDS = {
  async 'lobby:get'(ctx) {
    const pres = await getPresence(ctx.pid);
    let room = null;
    let match = null;
    if (pres?.room_code) {
      const r = await openRoom(ctx, pres.room_code);
      if (r && E.findPlayer(r, ctx.pid)) {
        room = E.snapshot(r);
        match = E.matchView(r, ctx.pid, ctx.now);
        await closeRoom(ctx, r);
      } else if (r) {
        await closeRoom(ctx, r);
      }
    }
    return { ...(await lobbyData(ctx)), room, match };
  },

  async 'room:create'(ctx, { mode, isPublic, maxPlayers }) {
    if (!E.MODES[mode]) return { error: 'Unknown mode.' };
    if (limited(ctx.pid, 'create', 5, 60_000)) return { error: 'Slow down.' };
    await leaveCurrentRoom(ctx, ctx.pid);
    const room = E.createRoom({ code: await newRoomCode(), mode, isPublic, hostId: ctx.pid, maxPlayers: Number(maxPlayers) || 0, now: ctx.now });
    const err = await joinRoom(ctx, ctx.pid, room);
    if (err) return { error: err };
    await saveRoom(ctx, room);
    return { room: E.snapshot(room) };
  },

  async 'room:join'(ctx, { code }) {
    const c = clean(code, 5).toUpperCase();
    if (!CODE_RE.test(c)) return { error: 'Invalid room code.' };
    const pres = await getPresence(ctx.pid);
    if (pres?.room_code && pres.room_code !== c) await leaveCurrentRoom(ctx, ctx.pid);
    const room = await openRoom(ctx, c);
    if (!room || !room.players.length) return { error: 'Room not found.' };
    const err = await joinRoom(ctx, ctx.pid, room);
    if (err) return { error: err };
    emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
    await saveRoom(ctx, room);
    return { room: E.snapshot(room) };
  },

  async 'room:leave'(ctx) {
    await leaveCurrentRoom(ctx, ctx.pid);
    return { ok: true };
  },

  async 'room:team'(ctx, { team }) {
    return withMyRoom(ctx, (room) => {
      if (!E.setTeam(room, ctx.pid, team)) return { error: 'Cannot switch team (teams must stay balanced).' };
      return { ok: true, sync: true };
    });
  },

  async 'room:ready'(ctx) {
    return withMyRoom(ctx, (room) => {
      const me = E.findPlayer(room, ctx.pid);
      me.ready = !me.ready;
      return { ok: true, sync: true };
    });
  },

  async 'room:start'(ctx) {
    return withMyRoom(ctx, (room, fx) => {
      if (room.hostId !== ctx.pid) return { error: 'Only the host can start.' };
      const err = E.start(room, ctx.now, fx);
      if (err) return { error: err };
      emit(ctx, 'lobby', 'lobby:changed', {});
      return { ok: true, sync: true };
    });
  },

  async 'match:answer'(ctx, { challengeId, answer }) {
    if (limited(ctx.pid, 'answer', 8, 5000)) return { error: 'Slow down.' };
    return withMyRoom(ctx, (room, fx) => {
      const r = E.answer(room, ctx.pid, { challengeId: clean(challengeId, 20), answer: clean(answer, 200) }, ctx.now, fx);
      if (r.wrong) return { wrong: true, cooldown: !!r.cooldown, challengeId: r.challengeId, sync: true };
      return { ok: !!r.ok, ignored: !!r.ignored, sync: !!r.ok };
    });
  },

  async 'chat:send'(ctx, { text, scope }) {
    const msg = clean(text, 200);
    if (!msg) return { error: 'Empty message.' };
    if (limited(ctx.pid, 'chat', 5, 5000)) return { error: 'You are sending messages too fast.' };
    const p = await repo.getPlayer(ctx.pid);
    const payload = { from: { id: p.id, nickname: p.nickname, avatar: p.avatar }, text: msg, ts: ctx.now };
    const pres = await getPresence(ctx.pid);
    if (scope === 'room' && pres?.room_code) emit(ctx, roomCh(pres.room_code), 'chat:msg', { ...payload, scope: 'room' });
    else emit(ctx, 'lobby', 'chat:msg', { ...payload, scope: 'lobby' });
    return { ok: true };
  },

  async 'mm:join'(ctx, { mode }) {
    if (!E.MODES[mode]) return { error: 'Unknown mode.' };
    await leaveCurrentRoom(ctx, ctx.pid);
    await query(`INSERT INTO mp_queue (player_id, mode, joined_at) VALUES ($1, $2, $3)
                 ON CONFLICT (player_id) DO UPDATE SET mode = EXCLUDED.mode, joined_at = EXCLUDED.joined_at`, [ctx.pid, mode, ctx.now]);
    const waiting = await tryMatchmake(ctx, mode);
    return waiting ? { ok: true, waiting } : { ok: true, matched: true };
  },

  async 'mm:leave'(ctx) {
    await query('DELETE FROM mp_queue WHERE player_id = $1', [ctx.pid]);
    return { ok: true };
  },

  async 'challenge:send'(ctx, { targetId, mode }) {
    if (typeof targetId !== 'string' || targetId === ctx.pid) return { error: 'Player is not online.' };
    if (!E.MODES[mode]) return { error: 'Unknown mode.' };
    const target = await getPresence(targetId);
    if (!target || ctx.now - target.last_seen > ONLINE_MS) return { error: 'Player is not online.' };
    if (target.room_code) {
      const r = await one('SELECT state->>\'state\' AS s FROM mp_rooms WHERE code = $1', [target.room_code]);
      if (r && r.s !== 'lobby') return { error: 'Player is in a match.' };
    }
    if (limited(ctx.pid, 'invite', 5, 60_000)) return { error: 'Slow down.' };
    await query(`INSERT INTO mp_invites (from_id, to_id, mode, expires_at) VALUES ($1, $2, $3, $4)
                 ON CONFLICT (from_id, to_id) DO UPDATE SET mode = EXCLUDED.mode, expires_at = EXCLUDED.expires_at`,
    [ctx.pid, targetId, mode, ctx.now + 30_000]);
    const me = await repo.getPlayer(ctx.pid);
    emit(ctx, playerCh(targetId), 'challenge:incoming', {
      from: { id: me.id, nickname: me.nickname, avatar: me.avatar, rating: me.rating }, mode, modeName: E.MODES[mode].name,
    });
    return { ok: true };
  },

  async 'challenge:respond'(ctx, { fromId, accept }) {
    if (typeof fromId !== 'string') return { error: 'Challenge expired.' };
    const inv = await one('DELETE FROM mp_invites WHERE from_id = $1 AND to_id = $2 RETURNING mode, expires_at', [fromId, ctx.pid]);
    if (!inv || inv.expires_at < ctx.now) return { error: 'Challenge expired.' };
    const me = await repo.getPlayer(ctx.pid);
    if (!accept) { emit(ctx, playerCh(fromId), 'challenge:declined', { by: me.nickname }); return { ok: true }; }
    const from = await getPresence(fromId);
    if (!from || ctx.now - from.last_seen > ONLINE_MS) return { error: 'Challenger went offline.' };
    await leaveCurrentRoom(ctx, fromId);
    await leaveCurrentRoom(ctx, ctx.pid);
    const room = E.createRoom({ code: await newRoomCode(), mode: inv.mode, isPublic: false, hostId: fromId, maxPlayers: 2, now: ctx.now });
    await joinRoom(ctx, fromId, room);
    await joinRoom(ctx, ctx.pid, room);
    if (inv.mode === 'rvb') { room.players[0].team = 'red'; if (room.players[1]) room.players[1].team = 'blue'; }
    for (const id of [fromId, ctx.pid]) emit(ctx, playerCh(id), 'mm:matched', { code: room.code });
    const fx = E.newFx();
    E.start(room, ctx.now, fx);
    flushFx(ctx, room, fx);
    emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
    await saveRoom(ctx, room);
    return { ok: true, code: room.code };
  },

  async 'profile:refresh'(ctx) {
    const pres = await getPresence(ctx.pid);
    const p = await repo.getPlayer(ctx.pid);
    if (pres?.room_code) {
      const room = await openRoom(ctx, pres.room_code);
      const me = room && E.findPlayer(room, ctx.pid);
      if (me) {
        Object.assign(me, { nickname: p.nickname, avatar: p.avatar, rating: p.rating });
        emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
        room._dirty = true;
      }
      if (room) await closeRoom(ctx, room);
    }
    emit(ctx, 'lobby', 'lobby:changed', {});
    return { ok: true };
  },
};

/** Runs fn(room, fx) on the caller's room inside the transaction. fn returns the ack; ack.sync broadcasts room:update. */
async function withMyRoom(ctx, fn) {
  const pres = await getPresence(ctx.pid);
  if (!pres?.room_code) return { error: 'Not in a room.' };
  const room = await openRoom(ctx, pres.room_code);
  if (!room || !E.findPlayer(room, ctx.pid)) {
    if (room) await closeRoom(ctx, room);
    return { error: 'Not in a room.' };
  }
  const fx = E.newFx();
  const ack = fn(room, fx);
  flushFx(ctx, room, fx);
  await persistMatch(ctx, fx.ended);
  if (ack.sync) emit(ctx, roomCh(room.code), 'room:update', E.snapshot(room));
  delete ack.sync;
  if (!ack.error) room._dirty = true;
  await closeRoom(ctx, room);
  return ack;
}

// ---------- presence + poll ----------
async function touchPresence(ctx) {
  const prev = await one(`INSERT INTO mp_presence (player_id, last_seen) VALUES ($1, $2)
                          ON CONFLICT (player_id) DO UPDATE SET last_seen = EXCLUDED.last_seen
                          RETURNING (SELECT last_seen FROM mp_presence WHERE player_id = $1) AS before, room_code`, [ctx.pid, ctx.now]);
  if (!prev?.before || ctx.now - prev.before > ONLINE_MS) emit(ctx, 'lobby', 'lobby:changed', {});
  return prev;
}

async function poll(ctx, { since }) {
  const pres = await touchPresence(ctx);
  let room = null;
  let match = null;
  let lastResult = null;
  if (pres?.room_code) {
    const r = await openRoom(ctx, pres.room_code);
    if (r && E.findPlayer(r, ctx.pid)) {
      room = E.snapshot(r);
      match = E.matchView(r, ctx.pid, ctx.now);
      if (r.lastResult && ctx.now - r.lastResult.endedAt < 60_000) lastResult = r.lastResult;
    } else {
      await setRoomOf(ctx, ctx.pid, null);
    }
    if (r) await closeRoom(ctx, r);
  }
  const queued = await one('SELECT mode FROM mp_queue WHERE player_id = $1', [ctx.pid]);
  let queue = null;
  if (queued) {
    const waiting = await tryMatchmake(ctx, queued.mode);
    if (waiting) queue = { mode: queued.mode, waiting };
  }
  if (Math.random() < 0.03) {
    await query('DELETE FROM mp_events WHERE created_at < $1', [ctx.now - EVENT_TTL_MS]);
    await query(`DELETE FROM mp_rooms r WHERE r.updated_at < $1 AND NOT EXISTS
                 (SELECT 1 FROM mp_presence pr WHERE pr.room_code = r.code AND pr.last_seen > $2)`, [ctx.now - 600_000, ctx.now - ONLINE_MS]);
    await query('DELETE FROM mp_invites WHERE expires_at < $1', [ctx.now]);
    await query('DELETE FROM mp_queue q WHERE NOT EXISTS (SELECT 1 FROM mp_presence pr WHERE pr.player_id = q.player_id AND pr.last_seen > $1)', [ctx.now - ONLINE_MS]);
  }
  return { room, match, lastResult, queue, since: Number(since) || 0 };
}

async function fetchEvents(ctx, since, roomCode) {
  const channels = [playerCh(ctx.pid), 'lobby'];
  if (roomCode) channels.push(roomCh(roomCode));
  const from = Math.max(Number(since) || 0, ctx.now - 60_000) - EVENT_WINDOW_MS;
  const rows = await query(`SELECT id, channel, ev, data FROM mp_events WHERE channel = ANY($1::text[]) AND created_at >= $2
                            ORDER BY id LIMIT 300`, [channels, from]);
  return rows.map((r) => ({ id: r.id, ev: r.ev, data: r.data }));
}

const topicsFor = (pid, roomCode) => [topicFor(playerCh(pid)), topicFor('lobby'), ...(roomCode ? [topicFor(roomCh(roomCode))] : [])];

/** Runs a command/poll in a transaction, stores its events, pokes subscribers and returns the caller's view. */
async function run(pid, fn) {
  const ctx = newCtx(pid);
  const out = await tx(async () => {
    const result = await fn(ctx);
    await writeEvents(ctx);
    return result;
  });
  await poke([...ctx.channels]);
  return { ctx, out };
}

// ---------- HTTP ----------
export const mpRouter = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

mpRouter.get('/stream', sseHandler);

mpRouter.post('/hello', rateLimit({ windowMs: 60_000, max: 30, key: ':mphello' }), requirePlayer, wrap(async (req, res) => {
  res.json({ modes: E.MODES, realtime: realtimeConfig(), sse: sseEnabled(), serverNow: Date.now(), you: { id: req.player.id, nickname: req.player.nickname, rating: req.player.rating } });
}));

mpRouter.post('/poll', rateLimit({ windowMs: 60_000, max: 150, key: ':mppoll' }), requirePlayer, wrap(async (req, res) => {
  const pid = req.player.id;
  const { ctx, out } = await run(pid, (c) => poll(c, req.body || {}));
  const pres = await getPresence(pid);
  const roomCode = pres?.room_code || null;
  const events = await fetchEvents(ctx, out.since, roomCode);
  res.json({ serverNow: ctx.now, events, room: out.room, match: out.match, lastResult: out.lastResult, queue: out.queue, topics: topicsFor(pid, roomCode) });
}));

mpRouter.post('/cmd', rateLimit({ windowMs: 60_000, max: 120, key: ':mpcmd' }), requirePlayer, wrap(async (req, res) => {
  const { ev, data } = req.body || {};
  const handler = typeof ev === 'string' && Object.hasOwn(COMMANDS, ev) ? COMMANDS[ev] : null;
  if (!handler) return res.status(400).json({ error: 'Unknown command.' });
  const pid = req.player.id;
  await touchPresenceOnly(pid);
  const { ctx, out } = await run(pid, (c) => handler(c, data && typeof data === 'object' ? data : {}));
  const pres = await getPresence(pid);
  const mine = new Set([playerCh(pid), 'lobby', ...(pres?.room_code ? [roomCh(pres.room_code)] : [])]);
  res.json({ ...out, _events: ctx.events.filter((e) => mine.has(e.channel)).map((e) => ({ id: e.id, ev: e.ev, data: e.data })), _topics: topicsFor(pid, pres?.room_code) });
}));

// Sent with navigator.sendBeacon when the tab closes (no custom headers possible, so the token is in the body).
mpRouter.post('/bye', express.text({ type: '*/*', limit: '2kb' }), wrap(async (req, res) => {
  let body = {};
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}; } catch { /* ignore */ }
  const { verifyPlayer } = await import('../backend/middleware/auth.js');
  const p = await verifyPlayer(body.id, body.token);
  if (p) {
    const { ctx } = await run(p.id, async (c) => {
      await leaveCurrentRoom(c, p.id);
      await query('DELETE FROM mp_queue WHERE player_id = $1', [p.id]);
      await query('UPDATE mp_presence SET last_seen = 0 WHERE player_id = $1', [p.id]);
      emit(c, 'lobby', 'lobby:changed', {});
    });
    void ctx;
  }
  res.status(204).end();
}));

async function touchPresenceOnly(pid) {
  await query(`INSERT INTO mp_presence (player_id, last_seen) VALUES ($1, $2)
               ON CONFLICT (player_id) DO UPDATE SET last_seen = EXCLUDED.last_seen`, [pid, Date.now()]);
}
