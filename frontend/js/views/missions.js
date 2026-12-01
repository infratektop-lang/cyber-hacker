// Mission Center, per-mode mission lists and the CTF board.
import { store } from '../core/store.js';
import { h, append, clear, starStr, fmtTime, TYPE_META, toast } from '../core/ui.js';
import { TIERS, TIER_UNLOCK_REQUIREMENT } from '/shared/levels.js';
import { navigate } from '../core/router.js';
import { sfx } from '../audio/sfx.js';

const MODE_INFO = {
  terminal: 'Use a simulated Linux shell: enumerate hosts with nmap, read files, pivot with ssh and capture flags.',
  network: 'Discover hosts with a ping sweep, port-scan them, inspect traffic and flag suspicious devices on an interactive topology map.',
  password: 'Crack fictional SIMHASH values using OSINT clues and a local-only dictionary attack, and learn what makes passwords strong.',
  malware: 'Inspect suspicious files with static analysis and a sandbox, classify the malware family, quarantine threats and clean the system.',
  forensics: 'Read system logs, find suspicious activity, correlate timestamps, identify accounts and rebuild the incident timeline.',
  firewall: 'Real-time defense: inspect incoming connections, block attacks, create firewall rules and keep the server alive.',
  ctf: 'Capture The Flag: cryptography, steganography, log and network analysis, password puzzles and a web-security quiz.',
};

export function missionCard(m) {
  const tierOk = store.tierUnlocked(m.tier);
  const prog = store.progress(m.id);
  const meta = TYPE_META[m.type];
  const tier = TIERS[m.tier - 1];
  const isDaily = store.me.daily.missionId === m.id && !store.me.daily.done;
  return h('div.mcard' + (tierOk ? '' : '.locked') + (prog ? '.done' : ''), {
    tabindex: tierOk ? 0 : -1,
    onclick: () => { if (!tierOk) { sfx.play('error'); toast(`Locked: complete ${TIER_UNLOCK_REQUIREMENT} ${TIERS[m.tier - 2].name} missions first.`, 'warn'); return; } navigate('/mission/' + m.id); },
    onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); },
  },
  isDaily ? h('div.daily-flag', 'DAILY x2') : null,
  h('div.mc-top', h('span.tag', { style: { color: tier.color } }, `${m.id} · ${tier.name}`), h('span.type-icon', { title: meta.name }, tierOk ? meta.icon : '🔒')),
  h('div.mc-title', m.title),
  h('div.mc-desc', m.briefing),
  h('div.mc-foot', h('span', `⏱ ${fmtTime(m.timeLimit)} · +${m.reward.xp} XP · ◈${m.reward.coins}`), prog ? starStr(prog.stars) : h('span.faint', 'new')));
}

function tierTabs(active, onPick) {
  return h('div.tabs', TIERS.map((t) => {
    const ok = store.tierUnlocked(t.id);
    const done = store.missions.filter((m) => m.tier === t.id && store.progress(m.id)).length;
    const total = store.missions.filter((m) => m.tier === t.id).length;
    return h('button.tab' + (t.id === active ? '.active' : '') + (ok ? '' : '.locked'), { onclick: () => onPick(t.id) },
      `${ok ? '' : '🔒 '}${t.name} ${done}/${total}`);
  }));
}

export function missionsView(root) {
  let tier = Math.max(...store.me.unlockedTiers);
  let type = 'all';
  const body = h('div');
  const render = () => {
    const list = store.missions.filter((m) => m.tier === tier && (type === 'all' || m.type === type));
    const t = TIERS[tier - 1];
    const locked = !store.tierUnlocked(tier);
    clear(body);
    append(body, [
      tierTabs(tier, (x) => { tier = x; render(); }),
      h('div.tabs', ['all', ...Object.keys(TYPE_META)].map((k) => h('button.tab' + (k === type ? '.active' : ''), { onclick: () => { type = k; render(); } },
        k === 'all' ? 'All types' : `${TYPE_META[k].icon} ${TYPE_META[k].name}`))),
      locked ? h('div.hint-box', `🔒 ${t.name} is locked. Complete ${TIER_UNLOCK_REQUIREMENT} ${TIERS[tier - 2].name} missions to unlock it.`) : null,
      list.length ? h('div.mission-grid.stagger', list.map(missionCard)) : h('p.dim', 'No missions of this type in this tier.')]);
  };
  render();
  root.append(h('div.page-head', h('div', h('h1', 'Mission Center'), h('div.sub', '5 difficulty tiers · briefings, objectives, timers and rewards')),
    h('div.row', h('span.tag.yellow', `★ ${store.me.stats.totalStars}`), h('span.tag.green', `${store.me.stats.missionsCompleted}/${store.me.stats.totalMissions} complete`))), body);
}

export function modeView(root, { type }) {
  const meta = TYPE_META[type];
  if (!meta) return navigate('/missions');
  const list = store.missions.filter((m) => m.type === type);
  root.append(
    h('div.page-head', h('div', h('h1', `${meta.icon} ${meta.name}`), h('div.sub', MODE_INFO[type])),
      h('span.tag.green', `${list.filter((m) => store.progress(m.id)).length}/${list.length} complete`)),
    ...TIERS.map((t) => {
      const ms = list.filter((m) => m.tier === t.id);
      if (!ms.length) return null;
      return h('div.mb', h('div.desk-label', `[ ${t.name.toUpperCase()} ]${store.tierUnlocked(t.id) ? '' : ' 🔒'}`), h('div.mission-grid', ms.map(missionCard)));
    }));
}

export function ctfView(root) {
  const list = store.missions.filter((m) => m.type === 'ctf');
  const solved = list.filter((m) => store.progress(m.id));
  const points = solved.reduce((s, m) => s + m.reward.xp, 0);
  const cats = [...new Set(list.map((m) => m.category))];
  root.append(
    h('div.page-head', h('div', h('h1', '🚩 Capture The Flag'), h('div.sub', MODE_INFO.ctf)),
      h('div.row', h('span.tag.green', `${solved.length}/${list.length} flags`), h('span.tag.orange', `${points} pts`), h('a.btn.sm.cyan', { href: '#/arena' }, 'Multiplayer CTF ›'))),
    h('div.grid.auto', cats.map((c) => h('div.panel',
      h('h3', c),
      h('div.ctf-board', list.filter((m) => m.category === c).map((m) => {
        const ok = store.tierUnlocked(m.tier);
        const done = store.progress(m.id);
        return h('div.ctf-cell' + (done ? '.solved' : ''), {
          onclick: () => ok ? navigate('/mission/' + m.id) : toast('Locked tier: ' + TIERS[m.tier - 1].name, 'warn'),
          style: ok ? null : { opacity: 0.45 },
        }, h('b', ok ? String(m.reward.xp) : '🔒'), h('div', m.title), h('small.dim', TIERS[m.tier - 1].name), done ? h('div', starStr(done.stars)) : null);
      }))))));
}
