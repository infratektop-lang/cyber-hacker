// Digital Forensics: read logs, mark evidence, answer questions and rebuild the timeline.
import { h, toast, confirmDialog } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';

const IP_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const BAD_RE = /(Failed password|invalid user|UNION SELECT|' OR '|shell\.php|useradd|TRUNCATE|truncate|severity=HIGH|crypt0r|schtask|DELIVERED \(macro|404 312|upload bytes|scp|-enc)/i;

export function mount(root, ctx) {
  const P = ctx.payload;
  const kit = ctx.has('forensic_kit');
  const sources = Object.keys(P.sources);
  let src = sources[0];
  let query = '';
  let regex = false;
  let failedOnly = false;
  const marked = new Set();
  const answers = {};
  let timeline = P.timeline.map((t) => t.id);
  const tlText = Object.fromEntries(P.timeline.map((t) => [t.id, t.text]));

  const logView = h('div.log-view');
  const evidence = h('div.mono', { style: { fontSize: '.78rem', maxHeight: '160px', overflow: 'auto' } });
  const topIps = h('div.top-ips');
  const srcTabs = h('div.mini-tabs');
  const tlWrap = h('div.col');

  function lineEl(text, key) {
    const el = h('div.log-line' + (marked.has(key) ? '.marked' : ''), { onclick: () => { marked.has(key) ? marked.delete(key) : marked.add(key); sfx.play('tick'); renderLogs(); renderEvidence(); } });
    let tokens = [text];
    if (kit) {
      // highlight IPs and known-bad patterns
      tokens = text.split(/(\b\d{1,3}(?:\.\d{1,3}){3}\b)/g).map((t, i) => (i % 2 ? h('span.ipm', t) : t));
      if (BAD_RE.test(text)) el.classList.add('bad');
    }
    if (query && !regex) {
      const out = [];
      for (const t of tokens) {
        if (typeof t !== 'string') { out.push(t); continue; }
        const parts = t.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i'));
        parts.forEach((p, i) => out.push(i % 2 ? h('span.q', p) : p));
      }
      tokens = out;
    }
    el.append(...tokens);
    if (kit && BAD_RE.test(text)) el.style.color = 'var(--orange)';
    return el;
  }

  function filtered() {
    let lines = P.sources[src].map((t, i) => ({ t, key: `${src}:${i}` }));
    if (query) {
      if (regex) { try { const re = new RegExp(query, 'i'); lines = lines.filter((l) => re.test(l.t)); } catch { /* invalid regex: ignore */ } }
      else lines = lines.filter((l) => l.t.toLowerCase().includes(query.toLowerCase()));
    }
    if (failedOnly) lines = lines.filter((l) => /fail|denied|invalid|404|HIGH|blocked/i.test(l.t));
    return lines;
  }

  function renderLogs() {
    srcTabs.replaceChildren(...sources.map((s) => h('button' + (s === src ? '.active' : ''), { onclick: () => { src = s; renderLogs(); renderTop(); } }, `${s} (${P.sources[s].length})`)));
    const lines = filtered();
    logView.replaceChildren(...lines.map((l) => lineEl(l.t, l.key)));
    if (!lines.length) logView.append(h('div.log-line.dim', '(no matching lines)'));
  }
  function renderEvidence() {
    evidence.replaceChildren(...[...marked].map((k) => { const [s, i] = k.split(':'); return h('div', h('span.yellow', `[${s}] `), P.sources[s][Number(i)]); }));
    if (!marked.size) evidence.append(h('div.dim', 'Click log lines to bookmark them as evidence.'));
  }
  function renderTop() {
    if (!kit) { topIps.replaceChildren(h('div.faint', 'Requires the Digital Forensic Kit (Hacker Shop).')); return; }
    const counts = {};
    for (const l of P.sources[src]) for (const ip of l.match(IP_RE) || []) counts[ip] = (counts[ip] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    topIps.replaceChildren(...top.map(([ip, n]) => h('div.row.between', h('span.cyan', ip), h('span', `${n}×`), h('button.btn.sm', { onclick: () => { query = ip; searchIn.value = ip; renderLogs(); } }, 'filter'))));
  }
  function renderTimeline() {
    tlWrap.replaceChildren(...timeline.map((id, i) => h('div.tl-item',
      h('span.n', String(i + 1)), h('span.grow', tlText[id]),
      h('button.btn.sm', { disabled: i === 0, onclick: () => { [timeline[i - 1], timeline[i]] = [timeline[i], timeline[i - 1]]; sfx.play('tick'); renderTimeline(); } }, '▲'),
      h('button.btn.sm', { disabled: i === timeline.length - 1, onclick: () => { [timeline[i + 1], timeline[i]] = [timeline[i], timeline[i + 1]]; sfx.play('tick'); renderTimeline(); } }, '▼'))));
  }

  const searchIn = h('input', { type: 'search', placeholder: kit ? 'Search (or regex)…' : 'Search…' });
  searchIn.addEventListener('input', () => { query = searchIn.value.trim(); renderLogs(); });
  const tools = h('div.row', searchIn,
    kit ? h('label.row', { style: { gap: '4px' } }, h('input', { type: 'checkbox', onchange: (e) => { regex = e.target.checked; renderLogs(); } }), 'regex') : null,
    kit ? h('label.row', { style: { gap: '4px' } }, h('input', { type: 'checkbox', onchange: (e) => { failedOnly = e.target.checked; renderLogs(); } }), 'failures only') : null);

  const questions = P.questions.map((q) => {
    let input;
    if (q.type === 'choice') {
      input = h('select', { onchange: (e) => { answers[q.id] = e.target.value; } }, h('option', { value: '' }, '— choose —'), q.choices.map((c) => h('option', { value: c }, c)));
    } else {
      input = h('input', { type: 'text', placeholder: 'your answer', oninput: (e) => { answers[q.id] = e.target.value.trim(); } });
    }
    return h('div.question', h('p', q.text), input);
  });

  async function submit() {
    const missing = P.questions.filter((q) => !answers[q.id]);
    if (missing.length) return toast(`Answer all questions (${missing.length} left).`, 'warn');
    const ok = await confirmDialog('SUBMIT REPORT', 'Submit your incident report and timeline?', 'Submit', 'primary');
    if (ok) ctx.submit({ answers, timeline });
  }

  root.append(
    h('div.hint-box', '🗒 Case context: ', P.context),
    h('div.game-layout.wide-side',
      h('div.side-stack',
        h('div.panel', h('div.panel-head', h('h3', '📜 Evidence logs'), kit ? h('span.tag.green', 'Forensic Kit active') : null), srcTabs, tools, h('div.mt', logView)),
        h('div.panel', h('h3', '📌 Bookmarked evidence'), evidence)),
      h('div.side-stack',
        h('div.panel', h('h3', '❓ Investigation questions'), questions),
        h('div.panel', h('h3', '🕒 Incident timeline (earliest first)'), tlWrap, h('button.btn.primary.block.mt', { onclick: submit }, 'Submit Incident Report')),
        h('div.panel', h('h3', '📊 Top IPs'), topIps))));
  renderLogs(); renderEvidence(); renderTop(); renderTimeline();
  return () => {};
}
