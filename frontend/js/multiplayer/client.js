// Socket.IO client wrapper (the socket.io script is loaded globally in index.html).
import { auth } from '../core/api.js';
import { store } from '../core/store.js';
import { toast, h } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';
import { avatarEl } from '../components/avatar.js';
import { SERVER_URL } from '../config.js';

let socket = null;
const handlers = new Map();

export const mp = {
  get socket() { return socket; },
  connect() {
    if (socket || typeof io === 'undefined') return;
    const a = auth.get();
    if (!a) return;
    // eslint-disable-next-line no-undef
    const opts = { auth: { playerId: a.id, token: a.token }, transports: ['websocket', 'polling'] };
    socket = SERVER_URL ? io(SERVER_URL, opts) : io(opts);
    socket.on('connect', () => { store.online = true; store.emit(); });
    socket.on('disconnect', () => { store.online = false; store.emit(); });
    socket.on('connect_error', () => { store.online = false; store.emit(); });
    socket.on('session:replaced', () => toast('Your account connected from another tab. This tab is offline.', 'warn', 6000));
    socket.on('player:refresh', async ({ newAchievements } = {}) => {
      await store.refreshMe().catch(() => {});
      announceAchievements(newAchievements);
    });
    socket.on('challenge:incoming', showInvite);
    socket.on('challenge:declined', ({ by }) => toast(`${by} declined your challenge.`, 'warn'));
    socket.on('mm:matched', ({ code }) => {
      sfx.play('success');
      toast(`Match found! Room ${code}`, 'info');
      if (!location.hash.startsWith('#/arena')) location.hash = '/arena';
    });
    socket.onAny((ev, ...args) => { for (const fn of handlers.get(ev) || []) fn(...args); });
  },
  disconnect() { socket?.disconnect(); socket = null; store.online = false; },
  on(ev, fn) {
    if (!handlers.has(ev)) handlers.set(ev, new Set());
    handlers.get(ev).add(fn);
    return () => handlers.get(ev).delete(fn);
  },
  emit(ev, data) {
    return new Promise((resolve) => {
      if (!socket?.connected) return resolve({ error: 'Multiplayer server not connected.' });
      socket.emit(ev, data, (res) => resolve(res || {}));
      setTimeout(() => resolve({ error: 'Timeout' }), 6000);
    });
  },
};

export function announceAchievements(list) {
  if (!list?.length) return;
  import('/shared/achievements.js').then(({ ACHIEVEMENTS }) => {
    for (const id of list) {
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (a) { toast(`${a.icon} Achievement unlocked: ${a.name}`, 'ach', 5000); sfx.play('levelup'); }
    }
  });
}

function showInvite({ from, mode, modeName }) {
  sfx.play('alarm');
  const box = h('div.invite',
    avatarEl(from.avatar, 36),
    h('div', h('b', from.nickname), ' (', String(from.rating), ') challenges you to ', h('b.orange', modeName)),
    h('button.btn.sm.primary', { onclick: async () => { box.remove(); const r = await mp.emit('challenge:respond', { fromId: from.id, accept: true }); if (r.error) toast(r.error, 'err'); } }, 'Accept'),
    h('button.btn.sm.red', { onclick: () => { box.remove(); mp.emit('challenge:respond', { fromId: from.id, accept: false }); } }, 'Decline'));
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 30000);
}
