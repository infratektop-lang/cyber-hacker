// Capture The Flag challenges: crypto text, steganography (bit planes), hex dump carving,
// packet analysis and web-security quiz.
import { h, toast } from '../core/ui.js';
import { b64dec } from '/shared/codec.js';
import { mulberry32 } from '/shared/rng.js';
import { toolkit } from '../components/toolkit.js';
import { sfx } from '../audio/sfx.js';

export function mount(root, ctx) {
  const P = ctx.payload;
  const flagIn = h('input', { type: 'text', placeholder: 'FLAG{...}', autocomplete: 'off', spellcheck: 'false' });
  const submitFlag = () => { const v = flagIn.value.trim(); if (!v) return toast('Enter a flag.', 'warn'); ctx.submit(v); };
  flagIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitFlag(); });
  const flagPanel = h('div.panel', h('h3', '🚩 Submit flag'), h('div.flag-form', flagIn, h('button.btn.primary', { onclick: submitFlag }, 'Submit')));

  let main;
  let side = [toolkit({ advanced: ctx.has('encryption_decoder'), initial: P.kind === 'text' ? P.data : '' }), flagPanel];

  if (P.kind === 'text') {
    main = h('div.panel', h('h3', `🔐 ${P.category}`), h('p.dim', P.description), h('div.ctf-data', P.data),
      h('button.btn.sm.mt', { onclick: () => { navigator.clipboard?.writeText(P.data); toast('Copied to clipboard.', 'info', 1200); } }, 'Copy data'));
  } else if (P.kind === 'hexdump') {
    main = h('div.panel', h('h3', `🧩 ${P.category}`), h('p.dim', P.description), h('div.ctf-data.hexdump', P.data));
  } else if (P.kind === 'packets') {
    main = packetView(P);
  } else if (P.kind === 'stego') {
    main = stegoView(P);
  } else if (P.kind === 'quiz') {
    const q = quizView(P, ctx);
    main = q;
    side = [h('div.panel', h('h3', 'ℹ How it works'), h('p.dim', 'Answer every question. Score at least 80% and mission control will reveal the flag.'))];
  }
  root.append(h('div.game-layout.wide-side', main, h('div.side-stack', side)));
  return () => {};
}

function packetView(P) {
  let filter = '';
  let sortKey = 'no';
  const tbody = h('tbody');
  const render = () => {
    let rows = P.packets.filter((p) => !filter || Object.values(p).some((v) => String(v).toLowerCase().includes(filter.toLowerCase())));
    rows = [...rows].sort((a, b) => (typeof a[sortKey] === 'number' ? a[sortKey] - b[sortKey] : String(a[sortKey]).localeCompare(String(b[sortKey]))));
    tbody.replaceChildren(...rows.map((p) => h('tr', h('td', String(p.no)), h('td', p.time), h('td.cyan', p.src), h('td', p.dst), h('td', h('span.tag', p.proto)), h('td', String(p.len)), h('td', p.info))));
  };
  const fin = h('input', { type: 'search', placeholder: 'Filter (e.g. DNS, 10.40.3.77, badcdn)…' });
  fin.addEventListener('input', () => { filter = fin.value.trim(); render(); });
  const th = (k, label) => h('th', { style: { cursor: 'pointer' }, onclick: () => { sortKey = k; render(); } }, label + (k === sortKey ? ' ▾' : ''));
  render();
  return h('div.panel', h('h3', '📡 Network Analysis'), h('p.dim', P.description), fin,
    h('div.packet-table.mt', h('table.table', h('thead', h('tr', th('no', 'No.'), th('time', 'Time'), th('src', 'Source'), th('dst', 'Destination'), th('proto', 'Proto'), th('len', 'Len'), th('info', 'Info'))), tbody)));
}

function stegoView(P) {
  const W = 160, H = 100;
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bctx = base.getContext('2d');
  // 1) build a noisy gradient "photo"
  const img = bctx.createImageData(W, H);
  const r = mulberry32(1337);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = (x / W) * 180 + r() * 60;
      img.data[i + 1] = (y / H) * 160 + r() * 60;
      img.data[i + 2] = 120 + Math.sin(x / 9) * 60 + r() * 50;
      img.data[i + 3] = 255;
    }
  }
  // 2) render hidden text to a mask and embed it in the chosen bit plane
  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const mctx = mask.getContext('2d');
  mctx.fillStyle = '#000'; mctx.fillRect(0, 0, W, H);
  mctx.fillStyle = '#fff'; mctx.font = 'bold 13px monospace'; mctx.textBaseline = 'middle';
  const text = b64dec(P.hiddenB64);
  const half = Math.ceil(text.length / 2);
  mctx.fillText(text.slice(0, half), 6, H / 2 - 12);
  mctx.fillText(text.slice(half), 6, H / 2 + 12);
  const md = mctx.getImageData(0, 0, W, H).data;
  for (let p = 0; p < W * H; p++) {
    const i = p * 4 + P.channel;
    const bit = md[p * 4] > 127 ? 1 : 0;
    img.data[i] = (img.data[i] & ~(1 << P.bit)) | (bit << P.bit);
    // randomise the same bit in other channels so they look like noise
    for (const ch of [0, 1, 2]) if (ch !== P.channel) img.data[p * 4 + ch] = (img.data[p * 4 + ch] & ~(1 << P.bit)) | ((r() > 0.5 ? 1 : 0) << P.bit);
  }
  bctx.putImageData(img, 0, 0);

  const view = document.createElement('canvas');
  view.width = W; view.height = H;
  const vctx = view.getContext('2d');
  let channel = -1, bit = 0;
  const draw = () => {
    if (channel < 0) { vctx.drawImage(base, 0, 0); return; }
    const src = bctx.getImageData(0, 0, W, H);
    const out = vctx.createImageData(W, H);
    for (let p = 0; p < W * H; p++) {
      const v = (src.data[p * 4 + channel] >> bit) & 1 ? 255 : 0;
      out.data[p * 4] = channel === 0 ? v : 0;
      out.data[p * 4 + 1] = channel === 1 ? v : v * 0.6;
      out.data[p * 4 + 2] = channel === 2 ? v : 0;
      out.data[p * 4 + 3] = 255;
      if (channel !== 1) out.data[p * 4 + 1] = v * (channel === 0 ? 0.2 : 0.9);
    }
    vctx.putImageData(out, 0, 0);
  };
  const chBtns = h('div.op-grid');
  const bitBtns = h('div.op-grid');
  const renderBtns = () => {
    chBtns.replaceChildren(...[['Original', -1], ['Red', 0], ['Green', 1], ['Blue', 2]].map(([l, c]) => h('button.btn.sm' + (channel === c ? '.primary' : ''), { onclick: () => { channel = c; sfx.play('tick'); renderBtns(); draw(); } }, l)));
    bitBtns.replaceChildren(...Array.from({ length: 8 }, (_, b) => h('button.btn.sm' + (bit === b ? '.primary' : ''), { disabled: channel < 0, onclick: () => { bit = b; sfx.play('tick'); renderBtns(); draw(); } }, `bit ${b}`)));
  };
  renderBtns();
  draw();
  return h('div.panel', h('h3', '🖼 Steganography'), h('p.dim', P.description),
    h('div.stego-wrap', view, h('div.col', h('b', 'Channel'), chBtns, h('b', 'Bit plane'), bitBtns,
      h('p.dim', { style: { fontSize: '.85rem' } }, 'Bit 7 = most significant (visible image). Bit 0 = least significant (where data hides).'))));
}

function quizView(P, ctx) {
  const answers = new Array(P.questions.length).fill(null);
  const wrap = h('div');
  const render = () => {
    wrap.replaceChildren(...P.questions.map((q, qi) => h('div.quiz-q',
      h('p', `${qi + 1}. ${q.q}`),
      h('div.quiz-opts', q.choices.map((c, ci) => h('label' + (answers[qi] === ci ? '.sel' : ''), { onclick: () => { answers[qi] = ci; sfx.play('tick'); render(); } }, h('span.cyan', String.fromCharCode(65 + ci) + ')'), ' ', c))))));
  };
  render();
  return h('div.panel', h('h3', `🌐 ${P.category}`), h('p.dim', P.description), wrap,
    h('button.btn.primary', {
      onclick: () => {
        if (answers.some((a) => a === null)) return toast('Answer every question first.', 'warn');
        ctx.submit(answers);
      },
    }, 'Submit Answers'));
}
