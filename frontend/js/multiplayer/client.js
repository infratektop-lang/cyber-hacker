// Multiplayer client over HTTP.
// - Commands: POST /api/mp/cmd  → server applies them and returns the ack (+ the caller's new events).
// - Events:   POST /api/mp/poll → events since the last poll, plus the authoritative room/match state.
// - Push:     a "poke" from Supabase Realtime (online) or Server-Sent Events (local server) means "poll now".
//             Without push it still works, just by polling a little more often.
import { api, auth } from '../core/api.js';
import { store } from '../core/store.js';
import { toast, h } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';
import { avatarEl } from '../components/avatar.js';
import { SERVER_URL } from '../config.js';

const handlers = new Map();
const seen = new Set();
let started = false;
let since = 0;
let timer = null;
let soonTimer = null;
let inflight = null;
let pushOk = false;
let push = null;        // { kind, topics:string, close() }
let realtime = null;    // { url, key } from the server
let sseAllowed = false;
let last = { room: null, match: null, queue: null };

function dispatch(ev, data) {
  for (const fn of handlers.get(ev) || []) {
    try { fn(data); } catch (err) { console.error('mp handler', ev, err); }
  }
}
function deliver(events = []) {
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    dispatch(e.ev, e.data);
  }
  if (seen.size > 2000) { const keep = [...seen].slice(-1000); seen.clear(); keep.forEach((x) => seen.add(x)); }
}

function setOnline(v) {
  if (store.online !== v) { store.online = v; store.emit(); }
}

function nextDelay(r) {
  let ms;
  if (r.match) ms = pushOk ? 6000 : 2000;
  else if (r.room || r.queue) ms = pushOk ? 8000 : 3000;
  else ms = pushOk ? 15000 : 6000;
  if (r.room?.nextAt) ms = Math.min(ms, Math.max(150, r.room.nextAt - r.serverNow + 120));
  return ms;
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(poll, ms);
}

async function poll() {
  if (!started) return;
  if (inflight) return inflight;
  clearTimeout(timer);
  inflight = (async () => {
    try {
      const r = await api.post('/mp/poll', { since });
      since = r.serverNow;
      setOnline(true);
      deliver(r.events);
      last = { room: r.room, match: r.match, queue: r.queue };
      dispatch('mp:state', { room: r.room, match: r.match, lastResult: r.lastResult, queue: r.queue, serverNow: r.serverNow });
      syncPush(r.topics);
      schedule(nextDelay(r));
    } catch (err) {
      setOnline(false);
      schedule(err.status === 401 ? 30000 : 5000);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Ask for a poll shortly (coalesces bursts of pokes). */
function pollSoon(ms = 80) {
  clearTimeout(soonTimer);
  soonTimer = setTimeout(poll, ms);
}

// ---------- push channels ----------
let sbLoading = null;
function loadSupabase() {
  if (window.supabase) return Promise.resolve(window.supabase);
  if (!sbLoading) {
    sbLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/supabase.js';
      s.onload = () => resolve(window.supabase);
      s.onerror = () => { sbLoading = null; reject(new Error('realtime client failed to load')); };
      document.head.appendChild(s);
    });
  }
  return sbLoading;
}

let sbClient = null;
async function syncPush(topics) {
  if (!topics?.length) return;
  const key = topics.join(',');
  if (push?.topics === key) return;
  push?.close();
  push = null;
  pushOk = false;
  if (realtime) {
    try {
      const lib = await loadSupabase();
      sbClient ||= lib.createClient(realtime.url, realtime.key, { auth: { persistSession: false, autoRefreshToken: false } });
      let joined = 0;
      const channels = topics.map((t) => sbClient.channel(t, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'poke' }, () => pollSoon())
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') { joined++; pushOk = joined >= channels.length; }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') pushOk = false;
        }));
      push = { kind: 'supabase', topics: key, close: () => channels.forEach((c) => sbClient.removeChannel(c)) };
    } catch (err) {
      console.warn(err.message);
    }
  } else if (sseAllowed && typeof EventSource !== 'undefined') {
    const es = new EventSource(`${SERVER_URL}/api/mp/stream?t=${encodeURIComponent(key)}`);
    es.onopen = () => { pushOk = true; };
    es.onmessage = () => pollSoon();
    es.onerror = () => { pushOk = false; };
    push = { kind: 'sse', topics: key, close: () => es.close() };
  }
}

function sayBye() {
  const a = auth.get();
  if (!a || !started) return;
  try { navigator.sendBeacon(`${SERVER_URL}/api/mp/bye`, JSON.stringify({ id: a.id, token: a.token })); } catch { /* ignore */ }
}

export const mp = {
  get connected() { return started && store.online; },
  get state() { return last; },
  async connect() {
    if (started || !auth.get()) return;
    started = true;
    try {
      const hello = await api.post('/mp/hello');
      realtime = hello.realtime;
      sseAllowed = !!hello.sse;
      since = hello.serverNow;
      setOnline(true);
    } catch {
      setOnline(false);
    }
    window.addEventListener('pagehide', sayBye);
    poll();
  },
  disconnect() {
    sayBye();
    started = false;
    clearTimeout(timer);
    clearTimeout(soonTimer);
    push?.close();
    push = null;
    pushOk = false;
    setOnline(false);
  },
  /** Polls now (e.g. when a deadline passes). */
  refresh: () => poll(),
  on(ev, fn) {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev).add(fn);
    return () => handlers.get(ev).delete(fn);
  },
  /** Sends a command. Resolves with the server ack ({ error } on failure, never rejects). */
  async emit(ev, data = {}) {
    if (!started) await mp.connect();
    try {
      const r = await api.post('/mp/cmd', { ev, data });
      setOnline(true);
      const { _events, _topics, ...ack } = r;
      deliver(_events);
      syncPush(_topics);
      return ack;
    } catch (err) {
      if (err.offline) setOnline(false);
      return { error: err.offline ? 'Multiplayer server not reachable.' : err.message };
    }
  },
};

// ---------- global events ----------
mp.on('player:refresh', async ({ newAchievements } = {}) => {
  await store.refreshMe().catch(() => {});
  announceAchievements(newAchievements);
});
mp.on('challenge:incoming', showInvite);
mp.on('challenge:declined', ({ by }) => toast(`${by} declined your challenge.`, 'warn'));
mp.on('mm:matched', ({ code }) => {
  sfx.play('success');
  toast(`Match found! Room ${code}`, 'info');
  if (!location.hash.startsWith('#/arena')) location.hash = '/arena';
});

export function announceAchievements(list) {
  if (!list?.length) return;
  import('/shared/achievements.js').then(({ ACHIEVEMENTS }) => {
    for (const id of list) {
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (a) { toast(`${a.icon} Achievement unlocked: ${a.name}`, 'ach', 5000); sfx.play('levelup'); }
    }
  });
}

function showInvite({ from, modeName }) {
  sfx.play('alarm');
  const box = h('div.invite',
    avatarEl(from.avatar, 36),
    h('div', h('b', from.nickname), ' (', String(from.rating), ') challenges you to ', h('b.orange', modeName)),
    h('button.btn.sm.primary', { onclick: async () => { box.remove(); const r = await mp.emit('challenge:respond', { fromId: from.id, accept: true }); if (r.error) toast(r.error, 'err'); } }, 'Accept'),
    h('button.btn.sm.red', { onclick: () => { box.remove(); mp.emit('challenge:respond', { fromId: from.id, accept: false }); } }, 'Decline'));
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 30000);
}
