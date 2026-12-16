// Settings: audio, visual effects, terminal, data management.
import { store } from '../core/store.js';
import { api, auth } from '../core/api.js';
import { h, toast, confirmDialog } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';
import { mp } from '../multiplayer/client.js';

export function applySettings() {
  const s = store.settings;
  document.body.classList.toggle('no-scanlines', !s.scanlines);
  document.body.classList.toggle('no-glitch', !s.glitch);
  document.body.classList.toggle('reduce-motion', s.reduceMotion);
  document.documentElement.style.setProperty('--term-size', s.termSize + 'px');
  sfx.configure({ enabled: s.sound, volume: s.volume });
  sfx.ambient(s.ambient);
}

export function settingsView(root) {
  const s = store.settings;
  const set = (patch) => { store.saveSettings(patch); applySettings(); };
  const toggle = (key, label, desc) => h('label.row.between.panel', { style: { padding: '10px 14px', cursor: 'pointer' } },
    h('div', h('b', { style: { color: '#fff' } }, label), desc ? h('div.dim', { style: { fontSize: '.85rem' } }, desc) : null),
    h('input', { type: 'checkbox', checked: s[key], onchange: (e) => { set({ [key]: e.target.checked }); sfx.play('click'); } }));
  const range = (key, label, min, max, step, fmt = (v) => v) => {
    const val = h('span.mono.green', String(fmt(s[key])));
    return h('div.panel', { style: { padding: '10px 14px' } }, h('div.row.between', h('b', { style: { color: '#fff' } }, label), val),
      h('input', { type: 'range', min, max, step, value: s[key], oninput: (e) => { const v = Number(e.target.value); val.textContent = String(fmt(v)); set({ [key]: v }); } }));
  };
  const speed = h('select', { onchange: (e) => set({ typingSpeed: e.target.value }) }, ['slow', 'fast', 'instant'].map((v) => h('option', { value: v, selected: s.typingSpeed === v }, v)));

  root.append(
    h('div.page-head', h('h1', '⚙ Settings'), h('span.dim.mono', 'Saved on this device')),
    h('div.grid.cols-2',
      h('div.col', h('div.desk-label', '[ AUDIO ]'),
        toggle('sound', 'Sound effects', 'Keyboard clicks, alerts, success jingles'),
        range('volume', 'Volume', 0, 1, 0.05, (v) => Math.round(v * 100) + '%'),
        toggle('ambient', 'Ambient server hum', 'Low background drone'),
        h('div.desk-label.mt', '[ TERMINAL ]'),
        range('termSize', 'Terminal font size', 11, 20, 1, (v) => v + 'px'),
        h('div.panel.row.between', { style: { padding: '10px 14px' } }, h('b', { style: { color: '#fff' } }, 'Briefing typing speed'), speed)),
      h('div.col', h('div.desk-label', '[ VISUAL ]'),
        toggle('matrix', 'Matrix digital rain', 'Animated background'),
        range('matrixDensity', 'Rain density', 0.3, 2, 0.1, (v) => v.toFixed(1) + 'x'),
        toggle('scanlines', 'CRT scanlines & vignette'),
        toggle('glitch', 'Glitch text effects'),
        toggle('reduceMotion', 'Reduce motion', 'Minimises animations (accessibility / low-end phones)'),
        h('div.desk-label.mt', '[ DATA ]'),
        h('div.panel.col',
          h('p.dim', { style: { fontSize: '.9rem' } }, 'Progress is stored on the game server and linked to this browser by a random device token. Clearing browser data will disconnect this device from your profile.'),
          h('div.row',
            h('button.btn.red', {
              onclick: async () => {
                if (!(await confirmDialog('RESET PROGRESS', 'Delete XP, coins, items, achievements and mission progress?', 'Reset'))) return;
                store.setMe(await api.post('/player/reset'));
                toast('Progress reset.');
              },
            }, 'Reset progress'),
            h('button.btn.orange', {
              onclick: async () => {
                if (!(await confirmDialog('FORGET DEVICE', 'Disconnect this browser from your profile? You will create a new operator next time. (The old profile stays on the server.)', 'Forget device'))) return;
                mp.disconnect();
                auth.clear();
                location.reload();
              },
            }, 'Forget this device')),
          h('button.btn.red.mt', {
            onclick: async () => {
              if (!(await confirmDialog('DELETE ACCOUNT', 'Permanently delete your operator account and all its data (nickname, progress, items, achievements, rating) from the server? This cannot be undone.', 'Delete account'))) return;
              try {
                await api.post('/player/delete', { confirm: 'DELETE' });
              } catch (e) { toast(e.message, 'err'); return; }
              mp.disconnect();
              auth.clear();
              toast('Account deleted.');
              setTimeout(() => location.reload(), 800);
            },
          }, '🗑 Delete account permanently'),
          h('a.dim', { href: '/privacy.html', target: '_blank', rel: 'noopener', style: { fontSize: '.85rem' } }, 'Privacy policy')))));
}
