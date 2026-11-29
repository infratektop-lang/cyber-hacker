// Firewall Defense: real-time traffic, manual blocking and firewall rules.
// Traffic comes from the shared deterministic generator; the server re-scores decisions.
import { h, toast, fmtTime } from '../core/ui.js';
import { generateTraffic, scoreFirewall } from '/shared/firewallGen.js';
import { sfx } from '../audio/sfx.js';

const LANES = 8;

function ruleMatches(rule, c) {
  if (rule.type === 'port') return c.port === rule.value;
  if (rule.type === 'subnet') return c.src.startsWith(rule.value);
  if (rule.type === 'rate') return c.rps > rule.value;
  if (rule.type === 'keyword') return c.payload.toLowerCase().includes(rule.value.toLowerCase());
  return false;
}
const ruleLabel = (r) => (r.type === 'port' ? `DROP dst-port ${r.value}` : r.type === 'subnet' ? `DROP src ${r.value}0/24` : r.type === 'rate' ? `DROP rate > ${r.value} rps` : `DROP payload ~ "${r.value}"`);

export function mount(root, ctx) {
  const P = ctx.payload;
  const conns = generateTraffic(P.seed, P);
  const decisions = {};
  const rules = [];
  const maxHp = P.hp;
  let hp = maxHp;
  let running = false;
  let ended = false;
  let raf = 0;
  let t0 = 0;
  let next = 0;
  const live = new Map(); // id -> {c, el, lane}
  let selected = null;
  const counters = { blocked: 0, missed: 0, falseBlocks: 0, passed: 0 };

  const stage = h('div.fw-stage');
  for (let i = 0; i < LANES; i++) stage.append(h('div.fw-lane', { style: { top: `${((i + 0.5) / LANES) * 100}%` } }));
  stage.append(h('div.fw-internet', h('span', '🌐'), 'INTERNET'), h('div.fw-wall'), h('div.fw-server', h('span', '🗄️'), 'WEB SRV'));
  const startOverlay = h('div.fw-start', h('div',
    h('h2', '🛡 Firewall Defense'),
    h('p', `Duration ${P.duration}s · Integrity ${maxHp} · Rule slots ${P.ruleSlots}`),
    h('p.dim', 'Tap a packet to inspect it, then BLOCK (or press B). Create rules to block automatically.'),
    h('p.orange.mono', 'Threat intel: ' + P.threatIntel.join(', ')),
    h('button.btn.primary.lg', { onclick: () => start() }, '▶ Start Defense')));
  stage.append(startOverlay);

  const hpBar = h('span');
  const hpText = h('b');
  const statEl = h('div.mono', { style: { fontSize: '.82rem' } });
  const timeEl = h('b.cyan');
  const detail = h('div.pkt-detail');
  const ruleList = h('div.rule-list');
  const blockBtn = h('button.btn.red.block', { disabled: true, onclick: () => selected != null && block(selected) }, '⛔ BLOCK (B)');

  // rule builder
  const rType = h('select', h('option', { value: 'subnet' }, 'Block subnet (/24)'), h('option', { value: 'port' }, 'Block destination port'), h('option', { value: 'rate' }, 'Block rate above (rps)'), h('option', { value: 'keyword' }, 'Block payload keyword'));
  const rVal = h('input', { type: 'text', placeholder: 'e.g. 198.51.100.0/24' });
  rType.addEventListener('change', () => { rVal.placeholder = { subnet: 'e.g. 198.51.100.0/24', port: 'e.g. 23', rate: 'e.g. 300', keyword: "e.g. UNION or <script" }[rType.value]; });
  const addRule = () => {
    if (rules.length >= P.ruleSlots) return toast(`All ${P.ruleSlots} rule slots used.`, 'warn');
    const v = rVal.value.trim();
    let rule;
    if (rType.value === 'subnet') {
      const m = v.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\.\d{1,3})?(\/\d+)?$/);
      if (!m) return toast('Enter a subnet like 198.51.100.0/24', 'warn');
      rule = { type: 'subnet', value: `${m[1]}.${m[2]}.${m[3]}.` };
    } else if (rType.value === 'port' || rType.value === 'rate') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 65535) return toast('Enter a number.', 'warn');
      rule = { type: rType.value, value: n };
    } else {
      if (v.length < 2 || v.length > 30) return toast('Keyword must be 2-30 characters.', 'warn');
      rule = { type: 'keyword', value: v };
    }
    rules.push(rule);
    rVal.value = '';
    sfx.play('beep');
    for (const { c } of live.values()) if (ruleMatches(rule, c)) block(c.id, true);
    renderRules();
  };
  rVal.addEventListener('keydown', (e) => { if (e.key === 'Enter') addRule(); });

  function renderRules() {
    ruleList.replaceChildren(...rules.map((r, i) => h('div.r', h('span', ruleLabel(r)), h('button.btn.sm', { onclick: () => { rules.splice(i, 1); renderRules(); } }, '✕'))));
    if (!rules.length) ruleList.append(h('div.dim', 'No rules yet.'));
    ruleList.append(h('div.faint', `${rules.length}/${P.ruleSlots} slots used`));
  }

  function renderStats() {
    hpBar.style.width = `${(hp / maxHp) * 100}%`;
    hpBar.parentElement.className = 'bar ' + (hp / maxHp < 0.3 ? 'red' : hp / maxHp < 0.6 ? 'orange' : '');
    hpText.textContent = `${hp}/${maxHp}`;
    statEl.replaceChildren(h('div', h('span.green', `⛔ blocked attacks: ${counters.blocked}`)), h('div', h('span.red', `💥 attacks through: ${counters.missed}`)), h('div', h('span.orange', `🙅 customers blocked: ${counters.falseBlocks}`)), h('div', h('span.cyan', `✔ customers served: ${counters.passed}`)));
  }

  function showDetail(c) {
    if (!c) { detail.replaceChildren(h('div.dim', 'Tap a packet to inspect it.')); blockBtn.disabled = true; return; }
    detail.replaceChildren(h('dl.kv',
      h('dt', 'Source'), h('dd', h('span.cyan', c.src), ` (${c.country})`),
      h('dt', 'Dst port'), h('dd', `${c.port}/${c.proto}`),
      h('dt', 'Flags'), h('dd', c.flags),
      h('dt', 'Rate'), h('dd', h('span' + (c.rps > 300 ? '.red' : c.rps > 40 ? '.orange' : ''), `${c.rps} req/s`)),
      h('dt', 'Payload'), h('dd', h('code', c.payload))));
    blockBtn.disabled = decisions[c.id] === 'block';
  }

  function block(id, auto = false) {
    const item = live.get(id);
    if (!item || decisions[id] === 'block') return;
    decisions[id] = 'block';
    item.el.classList.add('blocked');
    if (item.c.label === 'attack') counters.blocked++;
    else { counters.falseBlocks++; if (!auto) toast('That was a legitimate customer!', 'warn', 1800); }
    sfx.play('block');
    live.delete(id);
    setTimeout(() => item.el.remove(), 600);
    if (selected === id) { selected = null; showDetail(null); }
    renderStats();
  }

  function spawn(c) {
    const lane = c.id % LANES;
    const el = h('div.pkt', { style: { top: `${((lane + 0.5) / LANES) * 100}%`, left: '70px' } }, `${c.src}:${c.port}`);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (selected === c.id) { block(c.id); return; }
      stage.querySelectorAll('.pkt.sel').forEach((x) => x.classList.remove('sel'));
      el.classList.add('sel');
      selected = c.id;
      sfx.play('click');
      showDetail(c);
    });
    stage.append(el);
    live.set(c.id, { c, el });
    if (rules.some((r) => ruleMatches(r, c))) block(c.id, true);
  }

  function arrive(item) {
    const { c, el } = item;
    live.delete(c.id);
    el.classList.add('hit');
    setTimeout(() => el.remove(), 400);
    if (c.label === 'attack') {
      hp = Math.max(0, hp - c.damage);
      counters.missed++;
      stage.classList.remove('damage'); void stage.offsetWidth; stage.classList.add('damage');
      sfx.play('damage');
    } else counters.passed++;
    if (selected === c.id) { selected = null; showDetail(null); }
    renderStats();
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now() - t0;
    while (next < conns.length && conns[next].t <= now) spawn(conns[next++]);
    const w = stage.clientWidth;
    const startX = 70, endX = w - 76;
    for (const item of [...live.values()]) {
      const p = (now - item.c.t) / P.travel;
      if (p >= 1) { arrive(item); continue; }
      item.el.style.left = `${startX + (endX - startX) * p}px`;
    }
    timeEl.textContent = fmtTime(Math.max(0, P.duration - now / 1000));
    if (hp <= 0 || (next >= conns.length && live.size === 0 && now > P.duration * 1000 - P.travel)) finish();
  }

  function start() {
    startOverlay.remove();
    running = true;
    t0 = performance.now();
    sfx.play('alarm');
    loop();
  }

  async function finish() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    for (const item of live.values()) item.el.remove();
    const s = scoreFirewall(conns, decisions, maxHp);
    stage.append(h('div.fw-start', h('div', h('h2', hp > 0 ? 'Defense complete' : 'Server breached'), h('p.mono', `Accuracy ${(s.accuracy * 100).toFixed(0)}% · integrity ${s.hp}/${s.maxHp}`), h('p.dim', 'Sending decisions to the server for verification...'))));
    await ctx.submit({ decisions });
  }

  const onKey = (e) => { if ((e.key === 'b' || e.key === 'B') && selected != null && running && !e.target.closest('input')) block(selected); };
  window.addEventListener('keydown', onKey);

  root.append(h('div.game-layout',
    h('div', stage, h('div.faint.mono', { style: { fontSize: '.75rem', marginTop: '6px' } }, 'Tap a packet twice to block quickly. Unblocked packets that reach the server are allowed.')),
    h('div.side-stack',
      h('div.panel', h('div.panel-head', h('h3', 'Server integrity'), hpText), h('div.bar', hpBar), h('div.row.between.mt', h('span.dim', 'Time left'), timeEl), h('div.mt', statEl)),
      h('div.panel', h('h3', '🔎 Packet inspector'), detail, h('div.mt', blockBtn)),
      h('div.panel', h('h3', '📜 Firewall rules'), h('div.col', rType, rVal, h('button.btn.cyan', { onclick: addRule }, '+ Add rule')), h('div.mt', ruleList)))));
  renderRules(); renderStats(); showDetail(null);
  timeEl.textContent = fmtTime(P.duration);
  return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); ended = true; };
}
