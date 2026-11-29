// Dashboard: hero, desktop-style menu tiles and SOC panels.
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { h, svg, toast, timeAgo, fmtTime, TYPE_META } from '../core/ui.js';
import { avatarEl } from '../components/avatar.js';
import { cyberMap, barChart, donut, ringSvg } from '../components/charts.js';
import { startNewGame } from './start.js';
import { navigate } from '../core/router.js';
import { sfx } from '../audio/sfx.js';
import { announceAchievements } from '../multiplayer/client.js';
import { setHeat } from '../components/hud.js';
import { BRAND } from '../config.js';

const ICONS = {
  start: '<svg viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg>',
  missions: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12h18"/></svg>',
  terminal: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 9l3 3-3 3M11 15h6"/></svg>',
  network: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M12 7.5v4M12 11.5L5.5 15.8M12 11.5l6.5 4.3"/></svg>',
  password: '<svg viewBox="0 0 24 24"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/></svg>',
  malware: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="5"/><path d="M12 8V5M7.5 10.5L5 9M16.5 10.5L19 9M7 15H4M17 15h3M9 18l-2 2M15 18l2 2"/></svg>',
  forensics: '<svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21M7 10h6M10 7v6"/></svg>',
  firewall: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6z"/><path d="M8 12h8M8 15h8M8 9h8"/></svg>',
  ctf: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h12l-3 4 3 4H5"/></svg>',
  arena: '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M10 20c0-3 3-5 6-5s6 2 6 5"/></svg>',
  shop: '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.5 11h11L21 7H6.5"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/></svg>',
  leaderboard: '<svg viewBox="0 0 24 24"><path d="M4 20V12M10 20V6M16 20V10M22 20H2"/></svg>',
  profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
};

const MENU = [
  ['start', 'Start New Game', () => startNewGame()],
  ['missions', 'Mission Center', '/missions'],
  ['terminal', 'Hacker Terminal', '/terminal'],
  ['network', 'Network Scanner', '/mode/network'],
  ['password', 'Password Challenge', '/mode/password'],
  ['malware', 'Malware Analysis', '/mode/malware'],
  ['forensics', 'Digital Forensics', '/mode/forensics'],
  ['firewall', 'Firewall Defense', '/mode/firewall'],
  ['ctf', 'Capture The Flag', '/ctf'],
  ['arena', 'Multiplayer Arena', '/arena'],
  ['shop', 'Hacker Shop', '/shop'],
  ['leaderboard', 'Leaderboard', '/leaderboard'],
  ['profile', 'Player Profile', '/profile'],
  ['settings', 'Settings', '/settings'],
];

const ALERTS = [
  ['crit', 'Ransomware beacon blocked on FIN-WS{n}'], ['high', 'Brute-force on SSH from 203.0.113.{n}'],
  ['med', 'Port scan detected from 198.51.100.{n}'], ['low', 'User j.doe{n} logged in (MFA ok)'],
  ['high', 'SQLi pattern on /products.php from 192.0.2.{n}'], ['low', 'Signature DB updated (rev {n})'],
  ['med', 'Unusual DNS TXT volume from 10.40.3.{n}'], ['crit', 'C2 callback to 203.0.113.{n}:4444 dropped'],
  ['low', 'Backup job {n} completed'], ['med', 'Phishing e-mail quarantined ({n} recipients)'],
];

export function homeView(root) {
  const me = store.me;
  const p = me.player;
  const cleanups = [];

  // ---------- hero ----------
  const done = me.stats.missionsCompleted, total = me.stats.totalMissions;
  const ctfAll = store.missions.filter((m) => m.type === 'ctf');
  const ctfDone = ctfAll.filter((m) => me.progress[m.id]).length;
  const pct = total ? done / total : 0;
  const next = store.nextMission();

  const hero = h('div.dash-hero',
    h('div.panel',
      h('div.hero-title.glitch', { 'data-text': 'CYBER HACKER' }, 'CYBER HACKER'),
      h('div.hero-tag', '> Enter the Digital Underground._'),
      h('div.player-card',
        avatarEl(p.avatar, 72),
        h('div.grow',
          h('div', h('b', { style: { fontSize: '1.2rem', color: '#fff' } }, p.nickname), ' ', h('span.tag.green', `LV ${p.level}`), ' ', h('span.tag.orange', p.rank)),
          h('div.bar.mt', h('span', { style: { width: `${(p.levelXp / p.levelNext) * 100}%` } })),
          h('div.dim.mono', { style: { fontSize: '.8rem', marginTop: '4px' } }, `${p.levelXp}/${p.levelNext} XP to level ${p.level + 1} · ◈ ${p.coins} coins · Global rank #${p.globalRank}`))),
      h('div.row.mt',
        h('button.btn.primary.lg', { onclick: () => { sfx.play('click'); startNewGame(); } }, done ? '▶ Continue' : '▶ Start New Game'),
        next ? h('button.btn.cyan', { onclick: () => navigate('/mission/' + next.id) }, `Next: ${next.title}`) : null,
        h('button.btn', { onclick: () => navigate('/terminal') }, '⌨ Terminal'))),
    h('div.panel',
      h('h3', 'Your Progress'),
      h('div.ring-wrap',
        h('div.ring', svg(ringSvg(pct)), h('div.ring-txt', h('div', h('b', { style: { color: 'var(--orange)' } }, `${Math.round(pct * 100)}%`), h('span', 'Complete')))),
        h('div.col',
          h('div', h('div.stat-label', 'Missions completed:'), h('div.big-stat', `${done}/${total}`)),
          h('div', h('div.stat-label', 'Flags captured (CTF):'), h('div.big-stat', { style: { fontSize: '1.5rem' } }, `${ctfDone}/${ctfAll.length}`)),
          h('div.stat-label', 'Stars: ', h('b.yellow', `${me.stats.totalStars} ★`), ' · Rating ', h('b.cyan', String(p.rating)))))));

  // ---------- desktop tiles ----------
  const tiles = h('div.tiles.stagger', MENU.map(([key, label, target]) => {
    const isFn = typeof target === 'function';
    return h('button.tile', {
      type: 'button', onclick: () => { sfx.play('click'); isFn ? target() : navigate(target); },
    }, h('div.tile-icon.brackets', svg(ICONS[key])), h('div.tile-label', label));
  }));

  // ---------- SOC panels ----------
  const mapCanvas = h('canvas.map');
  const rankCanvas = h('canvas.chart');
  const donutCanvas = h('canvas.chart');
  const alerts = h('div.feed');
  const subLog = h('tbody');

  const dailyM = store.mission(me.daily.missionId);
  const weekly = me.weekly;
  const msToMidnight = () => { const d = new Date(); const n = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)); return (n - d) / 1000; };
  const hms = (s) => `${Math.floor(s / 3600)}h ${fmtTime(s % 3600)}`;
  const dailyTimer = h('span', hms(msToMidnight()));
  const weeklyBtn = h('button.btn.sm.yellow', {
    disabled: weekly.count < weekly.goal || weekly.claimed,
    onclick: async () => {
      try {
        const r = await api.post('/weekly/claim');
        store.setMe(r.me); sfx.play('coin');
        toast(`Weekly reward claimed: +${weekly.reward.xp} XP, +${weekly.reward.coins} coins`);
        announceAchievements(r.newAchievements);
        navigate('/');
      } catch (e) { toast(e.message, 'err'); }
    },
  }, weekly.claimed ? 'Claimed' : 'Claim');

  const soc = h('div.soc-grid',
    h('div.panel', h('div.panel-head', h('h3', 'Live Cyber Map'), h('span.tag.orange.pulse', 'LIVE')), mapCanvas,
      h('div.faint.mono', { style: { fontSize: '.7rem' } }, 'Simulated global threat activity')),
    h('div.panel', h('div.panel-head', h('h3', 'Top Player Rankings'), h('a', { href: '#/leaderboard' }, 'all ›')), rankCanvas),
    h('div.panel', h('h3', 'Upcoming Events'),
      h('div.events-list',
        h('div.ev', h('b', `Daily Mission: ${dailyM?.title || '-'}`), me.daily.done ? h('span', '✔ completed today') : h('span', 'x2 XP · resets in ', dailyTimer),
          dailyM && !me.daily.done ? h('div', h('button.btn.sm.mt', { onclick: () => navigate('/mission/' + dailyM.id) }, 'Play daily')) : null),
        h('div.ev', h('b', `Weekly Challenge: complete ${weekly.goal} missions`),
          h('div.bar.orange', { style: { margin: '6px 0' } }, h('span', { style: { width: `${Math.min(100, (weekly.count / weekly.goal) * 100)}%` } })),
          h('div.row.between', h('span', `${Math.min(weekly.count, weekly.goal)}/${weekly.goal} · +${weekly.reward.xp} XP +${weekly.reward.coins} ◈`), weeklyBtn)),
        h('div.ev', h('b', 'Live Arena: CTF Battle & Red vs Blue'), h('span', 'Matchmaking open 24/7'), h('div', h('button.btn.sm.mt.cyan', { onclick: () => navigate('/arena') }, 'Enter arena'))))),
    h('div.panel', h('h3', 'Challenge Categories'), donutCanvas),
    h('div.panel', h('div.panel-head', h('h3', 'Flag Submission Log'), h('span.faint.mono', { style: { fontSize: '.75rem' } }, 'global')),
      h('div.table-wrap', { style: { maxHeight: '230px' } }, h('table.table.log-table', h('thead', h('tr', h('th', 'Time'), h('th', 'User'), h('th', 'Challenge'), h('th', 'XP'))), subLog))),
    h('div.panel', h('div.panel-head', h('h3', 'SIEM Alerts'), h('span.tag.green', 'SOC')), alerts));

  // ---------- SOBAT IT INDONESIA banner ----------
  const brand = h('div.brand-banner',
    h('div.bb-logo', h('span.bb-ring'), h('span.bb-ring.r2'), h('img', { src: BRAND.logo, alt: 'Logo Sobat IT Indonesia', width: 120, height: 120 })),
    h('div.bb-text',
      h('div.bb-kicker', '// PRESENTED BY'),
      h('div.bb-name.glitch', { 'data-text': BRAND.name }, BRAND.name),
      h('div.bb-tag', BRAND.tagline),
      h('div.bb-meta', h('span.tag.cyan', 'CYBER SECURITY'), h('span.tag.green', 'NETWORKING'), h('span.tag.orange', 'ETHICAL HACKING'))),
    h('a.btn-subscribe', { href: BRAND.SUBSCRIBE_URL, target: '_blank', rel: 'noopener noreferrer', onclick: () => sfx.play('success') },
      h('span.yt', '▶'), h('span', 'SUBSCRIBE'), h('span.bell', '🔔')));

  root.append(hero, brand, h('div.desk-label', '[ CORE ]'), tiles, h('div.desk-label', '[ SECURITY OPERATIONS CENTER ]'), soc);

  // ---------- live behaviours ----------
  cleanups.push(cyberMap(mapCanvas));
  api.get('/leaderboard?type=xp').then(({ rows }) => {
    barChart(rankCanvas, rows.slice(0, 6).map((r) => ({ label: r.nickname, value: r.value })));
  }).catch(() => {});
  const types = Object.entries(TYPE_META).map(([t, meta]) => ({
    label: meta.name.split(' ')[0], color: getComputedStyle(document.body).getPropertyValue(meta.color.slice(4, -1)).trim() || '#00ff9c',
    value: store.missions.filter((m) => m.type === t && me.progress[m.id]).length,
  }));
  requestAnimationFrame(() => donut(donutCanvas, types));

  const loadFeed = () => api.get('/feed').then(({ feed }) => {
    subLog.replaceChildren(...(feed.length ? feed : []).slice(0, 8).map((f) => h('tr',
      h('td.faint', timeAgo(f.created_at)), h('td.green', f.nickname), h('td', f.type === 'match' ? '⚔ ' + (f.title || 'Arena') : f.title || f.ref), h('td.yellow', '+' + f.xp))));
    if (!feed.length) subLog.append(h('tr', h('td', { colspan: 4 }, h('span.dim', 'No submissions yet.'))));
  }).catch(() => {});
  loadFeed();

  let n = 0;
  const addAlert = () => {
    const [sev, tpl] = ALERTS[(Math.random() * ALERTS.length) | 0];
    const row = h('div.feed-row.' + sev, h('span.t', new Date().toTimeString().slice(0, 8)), h('span.m', `[${sev.toUpperCase()}] ` + tpl.replace('{n}', String(2 + ((Math.random() * 250) | 0)))));
    alerts.prepend(row);
    while (alerts.children.length > 9) alerts.lastChild.remove();
    if (++n % 4 === 0) setHeat(Math.floor(Math.random() * 8));
  };
  for (let i = 0; i < 5; i++) addAlert();
  const i1 = setInterval(addAlert, 2600);
  const i2 = setInterval(() => { dailyTimer.textContent = hms(msToMidnight()); }, 1000);
  const i3 = setInterval(loadFeed, 15000);
  return () => { cleanups.forEach((c) => c()); clearInterval(i1); clearInterval(i2); clearInterval(i3); };
}
