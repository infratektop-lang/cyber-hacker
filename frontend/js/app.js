// CYBER HACKER - client entry point
import { store } from './core/store.js';
import { api, auth } from './core/api.js';
import { route, startRouter } from './core/router.js';
import { h, toast } from './core/ui.js';
import { sfx } from './audio/sfx.js';
import { startMatrix } from './effects/matrix.js';
import { renderHud, startStatusBar } from './components/hud.js';
import { mp } from './multiplayer/client.js';
import { registerFlow } from './views/start.js';
import { homeView } from './views/home.js';
import { missionsView, modeView, ctfView } from './views/missions.js';
import { missionView } from './games/missionRunner.js';
import { terminalView } from './views/terminalView.js';
import { shopView } from './views/shop.js';
import { leaderboardView } from './views/leaderboard.js';
import { profileView } from './views/profile.js';
import { settingsView, applySettings } from './views/settings.js';
import { arenaView } from './views/arena.js';

const BOOT_LINES = [
  'Initializing CyberOS kernel (simulated)...',
  'Mounting /dev/underground ............ OK',
  'Loading mission database ............. OK',
  'Spinning up virtual network range .... OK',
  'Sandbox isolation verified ........... OK',
  'Establishing encrypted uplink ........ OK',
  'Welcome to the Digital Underground.',
];

async function boot() {
  applySettings();
  window.matrixFx = startMatrix(document.getElementById('matrix'), () => store.settings);
  const log = document.getElementById('boot-log');
  const bar = document.getElementById('boot-progress');
  const fast = store.settings.reduceMotion;

  const loadData = (async () => {
    const { missions } = await api.get('/missions');
    store.missions = missions;
    if (auth.get()) {
      try { await store.refreshMe(); } catch (e) { if (e.status === 401) auth.clear(); else throw e; }
    }
  })();

  for (let i = 0; i < BOOT_LINES.length; i++) {
    log.textContent += BOOT_LINES[i] + '\n';
    bar.style.width = `${((i + 1) / BOOT_LINES.length) * 100}%`;
    await new Promise((r) => setTimeout(r, fast ? 30 : 170));
  }

  const slow = setTimeout(() => {
    log.textContent += '\n[..] Waking up the game server (free hosting can take up to a minute)...\n';
  }, 2500);
  try {
    await loadData;
    clearTimeout(slow);
  } catch (e) {
    clearTimeout(slow);
    log.textContent += '\n[FATAL] ' + e.message + '\n';
    log.style.color = 'var(--red)';
    document.querySelector('.boot-inner').appendChild(h('button.btn.mt', { onclick: () => location.reload() }, 'Retry connection'));
    return;
  }

  document.getElementById('boot').classList.add('done');
  setTimeout(() => document.getElementById('boot').remove(), 700);
  document.getElementById('topbar').classList.remove('hidden');
  document.getElementById('statusbar').classList.remove('hidden');
  startStatusBar();
  store.subscribe(renderHud);

  // unlock audio on first interaction + keyboard click sounds
  window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  document.addEventListener('mouseover', (e) => { if (e.target.closest?.('.tile, .mcard')) sfx.play('hover'); }, { passive: true });

  if (!store.me) await registerFlow();
  renderHud();
  mp.connect();

  route('/', homeView);
  route('/missions', missionsView);
  route('/mode/:type', modeView);
  route('/ctf', ctfView);
  route('/mission/:id', missionView);
  route('/terminal', terminalView);
  route('/arena', arenaView);
  route('/shop', shopView);
  route('/leaderboard', leaderboardView);
  route('/profile', profileView);
  route('/settings', settingsView);
  startRouter();
}

window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  if (e.reason?.message) toast(e.reason.message, 'err');
});

boot();

// Installable app (PWA / Play Store TWA): register the service worker once the page has loaded.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
