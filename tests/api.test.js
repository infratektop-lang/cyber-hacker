// End-to-end API + multiplayer test against a real server process with a temporary database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberhacker-test-'));
let server;

async function call(method, p, body, auth) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) { headers['X-Player-Id'] = auth.id; headers['X-Player-Token'] = auth.token; }
  const res = await fetch(BASE + '/api' + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}

before(async () => {
  server = spawn(process.execPath, ['backend/server.js'], { env: { ...process.env, PORT: String(PORT), DB_DIR: dbDir }, stdio: 'pipe' });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  server?.kill();
  try { fs.rmSync(dbDir, { recursive: true, force: true }); } catch { /* windows may hold the file briefly */ }
});

test('registration validates nicknames and returns a token', async () => {
  const bad = await call('POST', '/player/register', { nickname: '<script>', avatar: 'ghost' });
  assert.equal(bad.status, 400);
  const ok = await call('POST', '/player/register', { nickname: 'Tester_1', avatar: 'ghost' });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.token && ok.data.id);
  assert.equal(ok.data.me.player.coins, 100);
});

test('auth is required and tokens are checked', async () => {
  assert.equal((await call('GET', '/player/me')).status, 401);
  assert.equal((await call('GET', '/player/me', null, { id: 'x', token: 'y' })).status, 401);
});

test('mission flow: locked tiers, wrong answers, anti-cheat, hints', async () => {
  const { data } = await call('POST', '/player/register', { nickname: 'Tester_2', avatar: 'cipher' });
  const auth = { id: data.id, token: data.token };
  const locked = await call('POST', '/mission/start', { missionId: 'E1' }, auth);
  assert.equal(locked.status, 403);

  const start = await call('POST', '/mission/start', { missionId: 'B1' }, auth);
  assert.equal(start.status, 200);
  assert.ok(start.data.payload.hosts, 'payload delivered on start');
  assert.ok(!JSON.stringify(start.data).includes('"validate"'), 'answer not delivered');

  const wrong = await call('POST', '/mission/submit', { sessionId: start.data.sessionId, answer: 'FLAG{wrong}' }, auth);
  assert.equal(wrong.data.success, false);

  const tooFast = await call('POST', '/mission/submit', { sessionId: start.data.sessionId, answer: 'FLAG{w3lc0me_t0_th3_und3rgr0und}' }, auth);
  assert.equal(tooFast.status, 400, 'correct answer submitted too fast is rejected');

  const hint = await call('POST', '/mission/hint', { sessionId: start.data.sessionId }, auth);
  assert.equal(hint.data.hintsUsed, 1);

  const forged = await call('POST', '/mission/submit', { sessionId: start.data.sessionId, answer: { xp: 99999 } }, auth);
  assert.equal(forged.status, 400, 'malformed answers rejected');
});

test('shop refuses purchases without enough coins; leaderboard works', async () => {
  const { data } = await call('POST', '/player/register', { nickname: 'Tester_3', avatar: 'nova' });
  const auth = { id: data.id, token: data.token };
  const buy = await call('POST', '/shop/buy', { itemId: 'security_monitor' }, auth);
  assert.equal(buy.status, 400);
  const lb = await call('GET', '/leaderboard?type=xp');
  assert.ok(Array.isArray(lb.data.rows) && lb.data.rows.length >= 3);
});

test('multiplayer: two players join a room, start a match and receive a round', async () => {
  const a = (await call('POST', '/player/register', { nickname: 'MP_Alpha', avatar: 'ghost' })).data;
  const b = (await call('POST', '/player/register', { nickname: 'MP_Bravo', avatar: 'zero' })).data;
  const sa = io(BASE, { auth: { playerId: a.id, token: a.token }, transports: ['websocket'] });
  const sb = io(BASE, { auth: { playerId: b.id, token: b.token }, transports: ['websocket'] });
  const emit = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
  try {
    await Promise.all([new Promise((r) => sa.on('connect', r)), new Promise((r) => sb.on('connect', r))]);
    const created = await emit(sa, 'room:create', { mode: 'speed', isPublic: true });
    assert.ok(created.room?.code, JSON.stringify(created));
    const joined = await emit(sb, 'room:join', { code: created.room.code });
    assert.equal(joined.room.players.length, 2);

    const gotRound = new Promise((r) => sb.on('match:round', r));
    const started = await emit(sa, 'room:start', {});
    assert.ok(started.ok);
    const round = await gotRound;
    assert.equal(round.round, 1);
    assert.ok(round.challenge.prompt && !('answer' in round.challenge), 'answer never sent to clients');

    const wrongP = new Promise((r) => sb.on('match:wrong', r));
    sb.emit('match:answer', { challengeId: round.challenge.id, answer: 'definitely wrong' });
    await wrongP;

    const chatP = new Promise((r) => sa.on('chat:msg', (m) => { if (!m.system) r(m); }));
    await emit(sb, 'chat:send', { text: '<b>gg</b>', scope: 'room' });
    const msg = await chatP;
    assert.equal(msg.text, '<b>gg</b>'); // stored as text; client renders with textContent
  } finally {
    sa.close(); sb.close();
  }
});
