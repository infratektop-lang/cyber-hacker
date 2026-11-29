// Socket.IO multiplayer engine: presence, rooms, matchmaking, chat, challenges.
import { verifyPlayer } from '../backend/middleware/auth.js';
import { repo } from '../database/repo.js';
import { grant, checkAchievements } from '../backend/services/progress.js';
import { Room, MODES, makeCode } from './room.js';

const CODE_RE = /^[A-Z0-9]{5}$/;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

export function initMultiplayer(io) {
  const online = new Map();   // playerId -> { id, nickname, avatar, rating, socketId, room }
  const rooms = new Map();    // code -> Room
  const queues = Object.fromEntries(Object.keys(MODES).map((m) => [m, []]));
  const invites = new Map();  // `${from}>${to}` -> { mode, expires }
  const limits = new Map();   // socketId -> { key: [timestamps] }

  const socketOf = (pid) => { const o = online.get(pid); return o && io.sockets.sockets.get(o.socketId); };
  const emitTo = (pid, ev, data) => socketOf(pid)?.emit(ev, data);

  function limited(socket, key, max, windowMs) {
    const l = limits.get(socket.id) || {};
    const now = Date.now();
    l[key] = (l[key] || []).filter((t) => now - t < windowMs);
    if (l[key].length >= max) return true;
    l[key].push(now);
    limits.set(socket.id, l);
    return false;
  }

  let presenceTimer = null;
  function broadcastPresence() {
    if (presenceTimer) return;
    presenceTimer = setTimeout(() => {
      presenceTimer = null;
      const list = [...online.values()].slice(0, 100).map((o) => ({
        id: o.id, nickname: o.nickname, avatar: o.avatar, rating: o.rating,
        status: o.room ? (rooms.get(o.room)?.state === 'lobby' ? 'in lobby' : 'in match') : 'idle',
      }));
      io.to('lobby').emit('online:update', { count: online.size, players: list });
      io.to('lobby').emit('rooms:update', publicRooms());
    }, 400);
  }

  const publicRooms = () => [...rooms.values()]
    .filter((r) => r.isPublic && r.state === 'lobby' && !r.full)
    .map((r) => ({ code: r.code, mode: r.mode, modeName: r.cfg.name, players: r.players.size, maxPlayers: r.maxPlayers, host: r.players.get(r.hostId)?.nickname }));

  function persistMatch(room, result) {
    try {
      repo.saveMatch({ id: result.id, mode: result.mode, rated: result.rated, startedAt: result.startedAt, result });
      if (!result.rated) return;
      for (const s of result.standings) {
        if (!repo.getPlayer(s.id)) continue;
        repo.applyMatchResult(s.id, s.ratingDelta, s.result);
        const win = s.result === 'win';
        grant(s.id, win ? 50 : 20, win ? 40 : 15, 'match', room.cfg.name);
        const ach = checkAchievements(s.id);
        const p = repo.getPlayer(s.id);
        const o = online.get(s.id);
        if (o) o.rating = p.rating;
        emitTo(s.id, 'player:refresh', { newAchievements: ach });
      }
    } catch (err) { console.error('persistMatch failed', err); }
  }

  function createRoom({ mode, isPublic, hostId, maxPlayers }) {
    let code;
    do code = makeCode(); while (rooms.has(code));
    const room = new Room({
      code, mode, isPublic, hostId, maxPlayers,
      emit: (ev, data) => io.to('room:' + code).emit(ev, data),
      emitTo, onEnd: persistMatch,
    });
    rooms.set(code, room);
    return room;
  }

  function joinRoom(pid, room) {
    const o = online.get(pid);
    const socket = socketOf(pid);
    if (!o || !socket) return 'Not connected.';
    if (o.room === room.code) return null;
    if (room.full) return 'Room is full.';
    if (room.state !== 'lobby') return 'Match already in progress.';
    leaveRoom(pid);
    leaveQueues(pid);
    room.add(o);
    o.room = room.code;
    socket.join('room:' + room.code);
    room.emit('chat:msg', { system: true, text: `${o.nickname} joined the room.`, ts: Date.now(), scope: 'room' });
    room.sync();
    broadcastPresence();
    return null;
  }

  function leaveRoom(pid) {
    const o = online.get(pid);
    if (!o?.room) return;
    const room = rooms.get(o.room);
    socketOf(pid)?.leave('room:' + o.room);
    o.room = null;
    if (!room) return;
    room.remove(pid);
    if (room.players.size === 0) { room.clearTimers(); rooms.delete(room.code); }
    else { room.emit('chat:msg', { system: true, text: `${o.nickname} left the room.`, ts: Date.now(), scope: 'room' }); room.sync(); }
    broadcastPresence();
  }

  function leaveQueues(pid) {
    for (const q of Object.values(queues)) { const i = q.indexOf(pid); if (i >= 0) q.splice(i, 1); }
  }

  // Matchmaking: every 2s, any queue with >= 2 players gets a public auto-start room.
  setInterval(() => {
    for (const [mode, q] of Object.entries(queues)) {
      while (q.length >= 2) {
        const group = q.splice(0, Math.min(q.length, mode === 'rvb' ? 6 : 4));
        const room = createRoom({ mode, isPublic: true, hostId: group[0], maxPlayers: MODES[mode].max });
        for (const pid of group) { joinRoom(pid, room); emitTo(pid, 'mm:matched', { code: room.code }); }
        room.start();
      }
      for (const pid of q) emitTo(pid, 'mm:status', { mode, waiting: q.length });
    }
  }, 2000).unref();

  // ---------- auth ----------
  io.use((socket, next) => {
    const { playerId, token } = socket.handshake.auth || {};
    const p = verifyPlayer(playerId, token);
    if (!p) return next(new Error('unauthorized'));
    socket.data.pid = p.id;
    next();
  });

  io.on('connection', (socket) => {
    const pid = socket.data.pid;
    const p = repo.getPlayer(pid);
    const prev = online.get(pid);
    if (prev && prev.socketId !== socket.id) {
      const old = io.sockets.sockets.get(prev.socketId);
      if (prev.room) leaveRoom(pid);
      old?.emit('session:replaced');
      old?.disconnect(true);
    }
    online.set(pid, { id: pid, nickname: p.nickname, avatar: p.avatar, rating: p.rating, socketId: socket.id, room: null });
    socket.join('lobby');
    socket.emit('hello', { modes: MODES, you: { id: pid, nickname: p.nickname, rating: p.rating } });
    broadcastPresence();

    const on = (ev, fn) => socket.on(ev, (data, ack) => {
      try { fn(data || {}, typeof ack === 'function' ? ack : () => {}); }
      catch (err) { console.error('socket handler', ev, err); }
    });

    on('profile:refresh', () => {
      const fresh = repo.getPlayer(pid);
      const o = online.get(pid);
      if (o && fresh) Object.assign(o, { nickname: fresh.nickname, avatar: fresh.avatar, rating: fresh.rating });
      broadcastPresence();
    });

    on('lobby:get', (_, ack) => {
      const o = online.get(pid);
      ack({ rooms: publicRooms(), room: o?.room ? rooms.get(o.room)?.snapshot() : null });
      broadcastPresence();
    });

    on('room:create', ({ mode, isPublic, maxPlayers }, ack) => {
      if (!MODES[mode]) return ack({ error: 'Unknown mode.' });
      if (limited(socket, 'create', 5, 60_000)) return ack({ error: 'Slow down.' });
      const room = createRoom({ mode, isPublic: !!isPublic, hostId: pid, maxPlayers: Number(maxPlayers) || MODES[mode].max });
      const err = joinRoom(pid, room);
      ack(err ? { error: err } : { room: room.snapshot() });
    });

    on('room:join', ({ code }, ack) => {
      const c = clean(code, 5).toUpperCase();
      if (!CODE_RE.test(c)) return ack({ error: 'Invalid room code.' });
      const room = rooms.get(c);
      if (!room) return ack({ error: 'Room not found.' });
      const err = joinRoom(pid, room);
      ack(err ? { error: err } : { room: room.snapshot() });
    });

    on('room:leave', (_, ack) => { leaveRoom(pid); ack({ ok: true }); });

    on('room:team', ({ team }, ack) => {
      const room = rooms.get(online.get(pid)?.room);
      if (!room || !room.setTeam(pid, team)) return ack({ error: 'Cannot switch team (teams must stay balanced).' });
      room.sync();
      ack({ ok: true });
    });

    on('room:ready', (_, ack) => {
      const room = rooms.get(online.get(pid)?.room);
      const me = room?.players.get(pid);
      if (!me) return ack({ error: 'Not in a room.' });
      me.ready = !me.ready;
      room.sync();
      ack({ ok: true });
    });

    on('room:start', (_, ack) => {
      const room = rooms.get(online.get(pid)?.room);
      if (!room) return ack({ error: 'Not in a room.' });
      if (room.hostId !== pid) return ack({ error: 'Only the host can start.' });
      const err = room.start();
      broadcastPresence();
      ack(err ? { error: err } : { ok: true });
    });

    on('match:answer', ({ challengeId, answer }) => {
      if (limited(socket, 'answer', 8, 5000)) return;
      const room = rooms.get(online.get(pid)?.room);
      room?.answer(pid, { challengeId: clean(challengeId, 20), answer: clean(answer, 200) });
    });

    on('chat:send', ({ text, scope }, ack) => {
      const msg = clean(text, 200);
      if (!msg) return ack({ error: 'Empty message.' });
      if (limited(socket, 'chat', 5, 5000)) return ack({ error: 'You are sending messages too fast.' });
      const o = online.get(pid);
      const payload = { from: { id: pid, nickname: o.nickname, avatar: o.avatar }, text: msg, ts: Date.now() };
      if (scope === 'room' && o.room) io.to('room:' + o.room).emit('chat:msg', { ...payload, scope: 'room' });
      else io.to('lobby').emit('chat:msg', { ...payload, scope: 'lobby' });
      ack({ ok: true });
    });

    on('mm:join', ({ mode }, ack) => {
      if (!MODES[mode]) return ack({ error: 'Unknown mode.' });
      leaveRoom(pid);
      leaveQueues(pid);
      queues[mode].push(pid);
      ack({ ok: true, waiting: queues[mode].length });
    });
    on('mm:leave', (_, ack) => { leaveQueues(pid); ack({ ok: true }); });

    on('challenge:send', ({ targetId, mode }, ack) => {
      const target = online.get(targetId);
      if (!target || targetId === pid) return ack({ error: 'Player is not online.' });
      if (!MODES[mode]) return ack({ error: 'Unknown mode.' });
      if (target.room && rooms.get(target.room)?.state !== 'lobby') return ack({ error: 'Player is in a match.' });
      if (limited(socket, 'invite', 5, 60_000)) return ack({ error: 'Slow down.' });
      invites.set(`${pid}>${targetId}`, { mode, expires: Date.now() + 30_000 });
      const me = online.get(pid);
      emitTo(targetId, 'challenge:incoming', { from: { id: pid, nickname: me.nickname, avatar: me.avatar, rating: me.rating }, mode, modeName: MODES[mode].name });
      ack({ ok: true });
    });

    on('challenge:respond', ({ fromId, accept }, ack) => {
      const key = `${fromId}>${pid}`;
      const inv = invites.get(key);
      invites.delete(key);
      if (!inv || inv.expires < Date.now()) return ack({ error: 'Challenge expired.' });
      const me = online.get(pid);
      if (!accept) { emitTo(fromId, 'challenge:declined', { by: me.nickname }); return ack({ ok: true }); }
      if (!online.has(fromId)) return ack({ error: 'Challenger went offline.' });
      const room = createRoom({ mode: inv.mode, isPublic: false, hostId: fromId, maxPlayers: inv.mode === 'rvb' ? 2 : 2 });
      joinRoom(fromId, room);
      joinRoom(pid, room);
      if (inv.mode === 'rvb') { const pl = [...room.players.values()]; pl[0].team = 'red'; if (pl[1]) pl[1].team = 'blue'; }
      emitTo(fromId, 'mm:matched', { code: room.code });
      emitTo(pid, 'mm:matched', { code: room.code });
      room.start();
      ack({ ok: true, code: room.code });
    });

    socket.on('disconnect', () => {
      limits.delete(socket.id);
      const o = online.get(pid);
      if (!o || o.socketId !== socket.id) return;
      leaveRoom(pid);
      leaveQueues(pid);
      online.delete(pid);
      broadcastPresence();
    });
  });
}
