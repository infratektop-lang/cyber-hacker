// Mission flow: briefing -> start session -> game module -> server validation -> result.
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { h, modal, toast, hackSequence, fmtTime, starStr, confirmDialog, TYPE_META } from '../core/ui.js';
import { navigate, setGuard } from '../core/router.js';
import { TIERS } from '/shared/levels.js';
import { sfx } from '../audio/sfx.js';
import { announceAchievements } from '../multiplayer/client.js';

const MODULES = {
  terminal: () => import('./terminalGame.js'),
  network: () => import('./network.js'),
  password: () => import('./password.js'),
  malware: () => import('./malware.js'),
  forensics: () => import('./forensics.js'),
  firewall: () => import('./firewall.js'),
  ctf: () => import('./ctf.js'),
};

function typewriter(el, text, speed) {
  let i = 0;
  const step = () => {
    if (!el.isConnected) return;
    el.textContent = text.slice(0, i) + (i < text.length ? '█' : '');
    i += speed === 'instant' ? text.length : speed === 'fast' ? 4 : 2;
    if (i <= text.length + 4) setTimeout(step, 16);
  };
  step();
}

export function missionView(root, { id }) {
  const m = store.mission(id);
  if (!m) { navigate('/missions'); return; }
  const tier = TIERS[m.tier - 1];
  const meta = TYPE_META[m.type];
  const prog = store.progress(m.id);

  if (!store.tierUnlocked(m.tier)) {
    root.append(h('div.panel.briefing', h('h2', '🔒 Tier locked'), h('p', `${tier.name} missions unlock after completing 5 missions of the previous tier.`), h('a.btn', { href: '#/missions' }, '‹ Mission Center')));
    return;
  }

  const text = h('div.briefing-text');
  const isDaily = store.me.daily.missionId === m.id && !store.me.daily.done;
  const monitor = store.has('security_monitor');
  root.append(h('div.briefing',
    h('div.page-head', h('div', h('div.sub', `MISSION ${m.id} // ${tier.name.toUpperCase()} // ${meta.name.toUpperCase()}`), h('h1.glitch', { 'data-text': m.title }, m.title)),
      h('a.btn.sm', { href: '#/missions' }, '‹ Back')),
    h('div.grid', { style: { gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }, class: 'brief-grid' },
      h('div.panel.window',
        h('div.window-bar', '[ ENCRYPTED BRIEFING ]', h('span.wb-dots', '_ □ ✕')),
        h('div.window-body', text, h('h3.mt', 'Objectives'), h('ul.objectives', m.objectives.map((o) => h('li', o))))),
      h('div.col',
        h('div.panel', h('h3', 'Mission Data'),
          h('dl.kv',
            h('dt', 'Type'), h('dd', `${meta.icon} ${meta.name}`),
            h('dt', 'Difficulty'), h('dd', { style: { color: tier.color } }, tier.name),
            h('dt', 'Time limit'), h('dd', fmtTime(m.timeLimit + (monitor ? 30 : 0)) + (monitor ? ' (+30s monitor)' : '')),
            h('dt', 'Reward'), h('dd', `up to ${isDaily ? m.reward.xp * 2 : m.reward.xp} XP · ◈ ${m.reward.coins}`),
            h('dt', 'Hints'), h('dd', `${m.hintCount} (each costs score)`),
            h('dt', 'Best'), h('dd', prog ? starStr(prog.stars) : 'not completed'))),
        isDaily ? h('div.hint-box', '📅 Today\'s DAILY MISSION: double XP + 50 coins on completion.') : null,
        h('div.panel', h('p.dim', { style: { fontSize: '.9rem' } }, 'Scoring: accuracy (70%), speed (20%), no hints (10%). Replays give 25% rewards.'),
          h('button.btn.primary.lg.block', { onclick: () => accept() }, '▶ Accept Mission'))))));
  typewriter(text, m.briefing, store.settings.reduceMotion ? 'instant' : store.settings.typingSpeed);

  let teardown = null;
  async function accept() {
    sfx.play('click');
    let start;
    try {
      await hackSequence(`DEPLOYING ${m.id}: ${m.title}`, ['Spawning isolated sandbox...', 'Generating fictional targets...', 'Routing through VPN chain (simulated)...', 'Mission clock armed.'], 1300);
      start = await api.post('/mission/start', { missionId: m.id });
    } catch (e) { toast(e.message, 'err'); return; }
    root.replaceChildren();
    teardown = await runMission(root, m, start);
  }
  return () => teardown?.();
}

async function runMission(root, m, start) {
  const tier = TIERS[m.tier - 1];
  let timeLeft = start.timeLimit;
  const deadline = Date.now() + start.timeLimit * 1000;
  let finished = false;
  let hints = [];
  let attemptsLeft = start.maxAttempts;
  let gameCleanup = null;

  const timerBox = h('div.m-box', h('small', 'TIMER'), h('b', fmtTime(timeLeft)));
  const hintBoxNum = h('b', `0/${start.hintCount}`);
  const attemptsEl = h('b', String(attemptsLeft));
  const hintArea = h('div.hint-box.hidden');
  const area = h('div');
  const hintBtn = h('button.btn.sm.yellow', { onclick: () => askHint() }, '💡 Hint');

  root.append(
    h('div.mhud',
      h('div.grow', h('div.m-title', `${m.id} · ${m.title}`), h('div.dim.mono', { style: { fontSize: '.75rem' } }, `${tier.name} · ${TYPE_META[m.type].name}`)),
      timerBox, h('div.m-box', h('small', 'HINTS'), hintBoxNum), h('div.m-box', h('small', 'TRIES'), attemptsEl),
      h('button.btn.sm.cyan', { onclick: () => showObjectives() }, '☰ Objectives'), hintBtn,
      h('button.btn.sm.red', { onclick: () => abort() }, '✕ Abort')),
    hintArea, area);

  function showObjectives() {
    modal({ title: 'OBJECTIVES', body: h('div', h('p.dim', m.briefing), h('ul.objectives', m.objectives.map((o) => h('li', o)))) });
  }

  async function askHint() {
    if (hints.length >= start.hintCount) return toast('No more hints available.', 'warn');
    const ok = await confirmDialog('REQUEST HINT', 'Hints reduce your score (and the "no hints" bonus). Use one?', 'Show hint', 'yellow');
    if (!ok) return;
    try {
      const r = await api.post('/mission/hint', { sessionId: start.sessionId });
      hints = r.hints;
      hintBoxNum.textContent = `${hints.length}/${start.hintCount}`;
      hintArea.classList.remove('hidden');
      hintArea.replaceChildren(...hints.map((x, i) => h('div', `💡 Hint ${i + 1}: ${x}`)));
      sfx.play('beep');
      return r;
    } catch (e) { toast(e.message, 'err'); }
  }

  const tick = setInterval(() => {
    timeLeft = (deadline - Date.now()) / 1000;
    timerBox.querySelector('b').textContent = fmtTime(timeLeft);
    timerBox.classList.toggle('warn', timeLeft < 60 && timeLeft >= 20);
    timerBox.classList.toggle('crit', timeLeft < 20);
    if (timeLeft <= 0 && !finished) timeUp();
  }, 250);

  function stop() {
    finished = true;
    clearInterval(tick);
    try { gameCleanup?.(); } catch (e) { console.error(e); }
    gameCleanup = null;
    setGuard(null);
  }

  function timeUp() {
    stop();
    api.post('/mission/abort', { sessionId: start.sessionId }).catch(() => {});
    showResult(m, { success: false, final: true, feedback: 'Time expired. The window of opportunity closed.' });
  }

  async function abort() {
    const ok = await confirmDialog('ABORT MISSION', 'Abandon this mission? No rewards will be given.', 'Abort');
    if (!ok) return;
    stop();
    api.post('/mission/abort', { sessionId: start.sessionId }).catch(() => {});
    navigate('/missions');
  }

  setGuard(async () => {
    if (finished) return true;
    const ok = await confirmDialog('LEAVE MISSION', 'Leaving now abandons the mission. Continue?', 'Leave');
    if (ok) { stop(); api.post('/mission/abort', { sessionId: start.sessionId }).catch(() => {}); }
    return ok;
  });

  const ctx = {
    mission: m,
    payload: start.payload,
    sessionId: start.sessionId,
    has: (item) => store.has(item),
    settings: store.settings,
    timeLeft: () => timeLeft,
    hint: askHint,
    get finished() { return finished; },
    async submit(answer) {
      if (finished) return { final: true };
      let res;
      try {
        res = await api.post('/mission/submit', { sessionId: start.sessionId, answer });
      } catch (e) { toast(e.message, 'err'); return { error: e.message }; }
      if (res.success || res.final) {
        stop();
        if (res.me) store.setMe(res.me);
        showResult(m, res);
      } else {
        attemptsLeft = res.attemptsLeft;
        attemptsEl.textContent = String(attemptsLeft);
        sfx.play('error');
        toast(`✗ ${res.feedback} (${res.attemptsLeft} tries left)`, 'err', 5000);
        area.classList.remove('shake'); void area.offsetWidth; area.classList.add('shake');
      }
      return res;
    },
  };

  try {
    const mod = await MODULES[m.type]();
    gameCleanup = mod.mount(area, ctx) || null;
  } catch (e) {
    console.error(e);
    area.append(h('div.panel.red', 'Failed to load the game module: ' + e.message));
  }
  return () => { if (!finished) { stop(); api.post('/mission/abort', { sessionId: start.sessionId }).catch(() => {}); } };
}

function nextMissionAfter(m) {
  const idx = store.missions.findIndex((x) => x.id === m.id);
  return store.missions.slice(idx + 1).find((x) => store.tierUnlocked(x.tier)) || null;
}

function showResult(m, res) {
  const ok = !!res.success;
  sfx.play(ok ? 'success' : 'fail');
  if (ok) window.matrixFx?.burst();
  const next = ok ? nextMissionAfter(m) : null;
  const body = h('div.result',
    h('div.big' + (ok ? '.ok' : '.fail'), ok ? 'MISSION COMPLETE' : 'MISSION FAILED'),
    ok ? h('div.stars-big', [1, 2, 3].map((i) => h('span' + (i <= res.stars ? '' : '.off'), '★'))) : h('div.mt', '☠'),
    h('p.mono', res.feedback || ''),
    res.reveal ? h('div.hint-box', '🚩 Flag: ', h('b', res.reveal)) : null,
    ok ? h('div.reward-row',
      h('div.green', `+${res.xp}`, h('small', 'XP')),
      h('div.yellow', `+${res.coins}`, h('small', 'COINS')),
      h('div.cyan', String(res.score), h('small', 'SCORE')),
      h('div', fmtTime(res.elapsed), h('small', 'TIME'))) : null,
    ok && res.bonuses?.length ? h('div.dim.mono', { style: { fontSize: '.8rem' } }, res.bonuses.join(' · ')) : null,
    ok && res.levelUp ? h('div.hint-box.mt', `⬆ LEVEL UP! You are now level ${res.newLevel}.`) : null,
    ok && res.firstClear ? h('div.green.mono.mt', 'First clear recorded on the global leaderboard.') : null);
  if (ok && res.levelUp) setTimeout(() => sfx.play('levelup'), 700);
  if (ok) announceAchievements(res.newAchievements);
  modal({
    title: ok ? 'DEBRIEF // SUCCESS' : 'DEBRIEF // FAILURE', body, closable: false,
    actions: [
      { label: 'Mission Center', onClick: () => navigate('/missions') },
      { label: '↻ Retry', cls: 'cyan', onClick: () => { navigate('/mission/' + m.id); } },
      next ? { label: `Next: ${next.title} ▸`, cls: 'primary', onClick: () => navigate('/mission/' + next.id) } : null,
    ].filter(Boolean),
  });
}
