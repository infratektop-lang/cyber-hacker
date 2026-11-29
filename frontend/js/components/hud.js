// Top HUD (level ring, coins, sound) and bottom status bar (system stats, heat, clock, ticker).
import { store } from '../core/store.js';
import { h, clear, svg } from '../core/ui.js';
import { avatarEl } from './avatar.js';
import { sfx } from '../audio/sfx.js';
import { navigate } from '../core/router.js';

const NEWS = [
  'NEO-AURORA NEWS ◆ Fictional megacorp NexaCorp announces a bug bounty program for its training range',
  'SOC BULLETIN ◆ Simulated botnet traffic detected in 203.0.113.0/24 (documentation range)',
  'TIP ◆ Long passphrases beat short "complex" passwords',
  'TIP ◆ Always get written permission before testing any real system',
  'ARENA ◆ Red Team vs Blue Team matches award double the bragging rights',
  'MARKET ◆ Hacker Shop restocked: Virtual Scanner, Firewall Booster, Encryption Decoder',
  'REMINDER ◆ Every host, IP and attack in CYBER HACKER is simulated',
];

export function renderHud() {
  const hud = document.getElementById('hud');
  clear(hud);
  const me = store.me;
  if (!me) return;
  const p = me.player;
  const pct = Math.min(1, p.levelXp / p.levelNext);
  const C = 2 * Math.PI * 18;
  const ring = h('div.lvl-ring');
  ring.appendChild(svg(`<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="3"/><circle cx="20" cy="20" r="18" fill="none" stroke="#00ff9c" stroke-width="3" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 20 20)"/></svg>`));
  ring.appendChild(avatarEl(p.avatar, 30));
  hud.append(
    h('span.net-dot' + (store.online ? '.on' : ''), { title: store.online ? 'Multiplayer link online' : 'Multiplayer offline' }),
    h('span.hud-coins', { title: 'Coins' }, '◈ ' + p.coins.toLocaleString()),
    h('div.hud-level', { onclick: () => navigate('/profile'), title: `${p.levelXp}/${p.levelNext} XP` },
      ring, h('div.hud-meta', h('b', `LV ${p.level} · ${p.nickname}`), h('span', p.rank))),
    h('button.icon-btn', {
      title: 'Sound on/off', 'aria-label': 'Toggle sound',
      onclick: () => { store.saveSettings({ sound: !store.settings.sound }); sfx.configure({ enabled: store.settings.sound }); renderHud(); sfx.play('click'); },
    }, store.settings.sound ? '🔊' : '🔇'),
    h('button.icon-btn.hud-settings', { title: 'Settings', 'aria-label': 'Settings', onclick: () => navigate('/settings') }, '⚙'),
  );
}

export function startStatusBar() {
  const clock = document.getElementById('sb-clock');
  const sys = document.getElementById('sb-sys');
  const heat = document.getElementById('sb-heat');
  document.getElementById('sb-ticker-text').textContent = NEWS.join('     ◆◆◆     ');
  let cpu = 9, ram = 56, net = 1, heatLv = 2;
  setInterval(() => {
    const d = new Date();
    clock.textContent = d.toTimeString().slice(0, 8);
  }, 1000);
  setInterval(() => {
    cpu = Math.max(3, Math.min(97, cpu + (Math.random() * 14 - 7)));
    ram = Math.max(30, Math.min(92, ram + (Math.random() * 4 - 2)));
    net = Math.max(0, net + (Math.random() * 30 - 14));
    sys.textContent = `● CPU: ${cpu.toFixed(0)}% RAM: ${ram.toFixed(0)}% NET: ${net.toFixed(0)} KB/s`;
    if (Math.random() > 0.8) heatLv = Math.max(0, Math.min(10, heatLv + (Math.random() > 0.5 ? 1 : -1)));
    heat.textContent = `HEAT: ${heatLv}/10`;
    heat.classList.toggle('hot', heatLv >= 6);
  }, 2000);
}

export function setHeat(n) {
  const heat = document.getElementById('sb-heat');
  heat.textContent = `HEAT: ${n}/10`;
  heat.classList.toggle('hot', n >= 6);
}
