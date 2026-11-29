// Password Challenge: OSINT + local-only dictionary attack against a FICTIONAL hash, or strength ranking.
import { h, toast, confirmDialog } from '../core/ui.js';
import { simHash } from '/shared/simhash.js';
import { estimate, crackTime, strengthColor } from '../components/strength.js';
import { sfx } from '../audio/sfx.js';

const LEET = { a: '4', e: '3', i: '1', o: '0' };
const leet = (s) => s.replace(/[aeio]/gi, (c) => LEET[c.toLowerCase()]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function analyzer() {
  const input = h('input', { type: 'text', placeholder: 'Type any password to analyse…', autocomplete: 'off' });
  const meter = h('span');
  const info = h('div.mono', { style: { fontSize: '.82rem' } });
  const update = () => {
    const r = estimate(input.value);
    meter.style.width = `${r.score * 100}%`;
    meter.style.background = strengthColor(r.score);
    info.replaceChildren(
      h('div', `Entropy ≈ ${r.bits} bits · `, h('b', { style: { color: strengthColor(r.score) } }, r.label)),
      h('div.dim', `Offline crack time ≈ ${crackTime(r.bits)}`),
      ...r.notes.map((n) => h('div.orange', '• ' + n)));
  };
  input.addEventListener('input', update);
  update();
  return h('div.panel', h('h3', '🔬 Strength Analyzer'), input, h('div.strength-meter.mt', meter), h('div.mt', info));
}

export function mount(root, ctx) {
  return ctx.payload.variant === 'strength' ? mountStrength(root, ctx) : mountCrack(root, ctx);
}

function mountStrength(root, ctx) {
  let order = [...ctx.payload.passwords];
  const list = h('div.rank-list');
  const render = () => {
    list.replaceChildren(...order.map((pw, i) => h('div.rank-item',
      h('span.pos', String(i + 1)), h('span.pw', pw),
      h('button.btn.sm', { disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; sfx.play('tick'); render(); }, 'aria-label': 'Move up' }, '▲'),
      h('button.btn.sm', { disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; sfx.play('tick'); render(); }, 'aria-label': 'Move down' }, '▼'))));
  };
  render();
  root.append(h('div.game-layout',
    h('div.panel', h('h3', 'Rank: WEAKEST (top) → STRONGEST (bottom)'), list,
      h('button.btn.primary.mt', { onclick: async () => { if (await confirmDialog('SUBMIT RANKING', 'Submit this order?', 'Submit', 'primary')) ctx.submit(order); } }, 'Submit Ranking')),
    h('div.side-stack', analyzer(),
      h('div.panel', h('h3', 'What makes a password strong?'), h('ul.facts',
        h('li', 'Length beats complexity: every extra character multiplies the work.'),
        h('li', 'Dictionary words and common passwords are tried first, even with @ or 0 substitutions.'),
        h('li', 'Years, names and keyboard patterns are predictable.'),
        h('li', 'Random passphrases and password managers win.'))))));
}

function mountCrack(root, ctx) {
  const P = ctx.payload;
  const selected = new Set();
  let useCommon = false;
  const custom = [];
  const mut = { capitalize: false, leet: false, years: false, digits: false, symbols: false, combine: false };
  let running = false;
  let cancel = false;

  const answer = h('input', { type: 'text', placeholder: 'Recovered password…', autocomplete: 'off', spellcheck: 'false' });
  const guess = h('input', { type: 'text', placeholder: 'Try a manual guess…', autocomplete: 'off', spellcheck: 'false' });
  const guessOut = h('div.mono', { style: { fontSize: '.85rem', minHeight: '1.3em' } });
  const meter = h('span');
  const stream = h('div.crack-stream');
  const stats = h('div.mono.dim', { style: { fontSize: '.82rem' } });
  const countEl = h('span.yellow');
  const runBtn = h('button.btn.orange', { onclick: () => (running ? (cancel = true) : runAttack()) }, '▶ Run Dictionary Attack');
  const chipsWrap = h('div.chips');

  const testGuess = () => {
    const g = guess.value;
    if (!g) return;
    const hsh = simHash(g);
    const hit = hsh === P.hash;
    guessOut.replaceChildren(h('span' + (hit ? '.green' : '.red'), `${hit ? '✔ MATCH' : '✖ mismatch'}  ${hsh}`));
    sfx.play(hit ? 'success' : 'error');
    if (hit) { answer.value = g; toast('Hash matched! Submit the password.', 'ok'); }
  };
  guess.addEventListener('input', () => { const r = estimate(guess.value); meter.style.width = r.score * 100 + '%'; meter.style.background = strengthColor(r.score); });
  guess.addEventListener('keydown', (e) => { if (e.key === 'Enter') testGuess(); });

  function words() { return [...new Set([...selected, ...custom, ...(useCommon ? P.wordlist : [])])].map((w) => w.toLowerCase()); }
  function suffixes() {
    const s = [''];
    if (mut.years) for (let y = 1950; y <= 2026; y++) s.push(String(y));
    if (mut.digits) for (let d = 0; d <= 99; d++) s.push(String(d));
    return s;
  }
  const symbols = () => (mut.symbols ? ['', '!', '@', '#', '$', '?'] : ['']);
  function bases() {
    const w = words();
    const b = w.map((x) => [x]);
    if (mut.combine) for (const a of w) for (const c of w) if (a !== c) b.push([a, c]);
    return b;
  }
  function variants(parts) {
    const v = new Set([parts.join('')]);
    if (mut.capitalize) { v.add(parts.map(cap).join('')); v.add(cap(parts.join(''))); }
    if (mut.leet) for (const x of [...v]) v.add(leet(x));
    return [...v];
  }
  function estimateCount() {
    const per = (1 + (mut.capitalize ? 2 : 0)) * (mut.leet ? 2 : 1);
    return bases().length * per * suffixes().length * symbols().length;
  }
  function* candidates() {
    const suf = suffixes(), sym = symbols();
    for (const b of bases()) for (const v of variants(b)) for (const s of suf) for (const y of sym) yield v + s + y;
  }

  function renderChips() {
    chipsWrap.replaceChildren(
      ...P.clueWords.map((w) => h('span.chip' + (selected.has(w) ? '.on' : ''), { onclick: () => { selected.has(w) ? selected.delete(w) : selected.add(w); sfx.play('tick'); renderChips(); } }, w)),
      ...custom.map((w) => h('span.chip.on', { onclick: () => { custom.splice(custom.indexOf(w), 1); renderChips(); } }, w + ' ✕')),
      h('span.chip' + (useCommon ? '.on' : ''), { onclick: () => { useCommon = !useCommon; renderChips(); } }, `common wordlist (${P.wordlist.length})`));
    countEl.textContent = estimateCount().toLocaleString();
  }
  const customIn = h('input', { type: 'text', placeholder: 'add custom word + Enter', maxlength: 24 });
  customIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && customIn.value.trim()) { custom.push(customIn.value.trim().toLowerCase().replace(/\s+/g, '')); customIn.value = ''; renderChips(); }
  });
  const mutBox = h('div.chips', Object.entries({ capitalize: 'Capitalize', leet: 'Leetspeak (a→4 e→3 i→1 o→0)', years: 'Append years 1950-2026', digits: 'Append 0-99', symbols: 'Suffix symbol (!@#$?)', combine: 'Combine two words' })
    .map(([k, label]) => {
      const c = h('span.chip', { onclick: () => { mut[k] = !mut[k]; c.classList.toggle('on', mut[k]); sfx.play('tick'); countEl.textContent = estimateCount().toLocaleString(); } }, label);
      return c;
    }));

  async function runAttack() {
    const total = estimateCount();
    if (!words().length) return toast('Select at least one word for the wordlist.', 'warn');
    if (total > 4_000_000) return toast(`Too many candidates (${total.toLocaleString()}). Narrow the wordlist or mutations.`, 'warn');
    running = true; cancel = false;
    runBtn.textContent = '■ Stop';
    stream.replaceChildren();
    const gen = candidates();
    let tried = 0;
    const t0 = performance.now();
    let found = null;
    sfx.play('boot');
    await new Promise((resolve) => {
      const step = () => {
        if (cancel || ctx.finished) return resolve();
        const chunkEnd = performance.now() + 12;
        const perFrame = Math.max(2, Math.ceil(total / 90)); // keeps the animation visible for small sets
        let last = '';
        let n0 = 0;
        while (performance.now() < chunkEnd && n0++ < perFrame) {
          const n = gen.next();
          if (n.done) return resolve();
          tried++;
          last = n.value;
          if (simHash(n.value) === P.hash) { found = n.value; return resolve(); }
        }
        stream.prepend(h('div', `[${tried.toString().padStart(7, '0')}] ${last.padEnd(20)} ${simHash(last)}`));
        while (stream.children.length > 9) stream.lastChild.remove();
        const secs = (performance.now() - t0) / 1000;
        stats.textContent = `${tried.toLocaleString()} / ${total.toLocaleString()} candidates · ${Math.round(tried / Math.max(secs, 0.001)).toLocaleString()} H/s (local dataset only)`;
        if (tried % 5 === 0) sfx.play('tick');
        requestAnimationFrame(step);
      };
      step();
    });
    running = false;
    runBtn.textContent = '▶ Run Dictionary Attack';
    const secs = ((performance.now() - t0) / 1000).toFixed(2);
    if (found) {
      stream.prepend(h('div.hit', `[MATCH] ${found}  ${P.hash}`));
      stats.textContent = `Cracked after ${tried.toLocaleString()} candidates in ${secs}s.`;
      answer.value = found;
      sfx.play('success');
      toast('Password recovered: ' + found, 'ok', 5000);
    } else if (!cancel) {
      stream.prepend(h('div.red', `[EXHAUSTED] ${tried.toLocaleString()} candidates, no match. Adjust the wordlist/mutations.`));
      sfx.play('fail');
    }
  }

  root.append(h('div.game-layout.wide-side',
    h('div.side-stack',
      h('div.panel',
        h('h3', '🎯 Target Hash (SIMHASH-64, fictional)'), h('div.hash-box', P.hash),
        h('p.dim.mt', { style: { fontSize: '.88rem' } }, 'Policy: ', P.policy),
        h('div.row', guess, h('button.btn.cyan', { onclick: testGuess }, 'Test')), h('div.strength-meter.mt', meter), guessOut),
      h('div.panel',
        h('div.panel-head', h('h3', '⚙ Attack Lab'), h('span.dim.mono', { style: { fontSize: '.8rem' } }, 'candidates: ', countEl)),
        h('label', 'Wordlist (click to toggle)'), chipsWrap, h('div.mt', customIn),
        h('label.mt', { style: { display: 'block' } }, 'Mutation rules'), mutBox,
        h('div.row.mt', runBtn), h('div.mt.mb', stats), stream),
      h('div.panel', h('h3', 'Submit'), h('div.flag-form', answer, h('button.btn.primary', { onclick: () => answer.value.trim() ? ctx.submit(answer.value.trim()) : toast('Enter the recovered password.', 'warn') }, 'Submit Password')))),
    h('div.side-stack',
      h('div.panel', h('h3', '🕵 OSINT Profile'),
        h('div.osint-card', h('div.pic', '👤'), h('div', h('b', { style: { color: '#fff' } }, P.profile.name), h('div.dim', P.profile.role))),
        h('ul.facts.mt', P.profile.facts.map((f) => h('li', f)))),
      h('div.panel', h('p.dim', { style: { fontSize: '.85rem', margin: 0 } }, '🔒 The attack runs only against the local candidate list in your browser and a fictional hash. It cannot target any real account.')))));
  renderChips();
  return () => { cancel = true; };
}
