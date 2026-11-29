// Network Scanner mini-game: discover hosts, scan ports, inspect traffic, flag suspicious devices.
import { h, svg, toast, confirmDialog } from '../core/ui.js';
import { sfx } from '../audio/sfx.js';

const GLYPH = { internet: '🌐', firewall: '🧱', router: '📶', switch: '🔀', server: '🗄️', workstation: '🖥️', laptop: '💻', printer: '🖨️', camera: '📷', iot: '📟', unknown: '❓' };
const NS = 'http://www.w3.org/2000/svg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function layout(nodes, links) {
  const adj = new Map(nodes.map((n) => [n.ip, []]));
  for (const [a, b] of links) { adj.get(a)?.push(b); adj.get(b)?.push(a); }
  const root = nodes.find((n) => n.type === 'internet')?.ip || nodes[0].ip;
  const level = new Map([[root, 0]]);
  const q = [root];
  while (q.length) {
    const cur = q.shift();
    for (const nb of adj.get(cur) || []) if (!level.has(nb)) { level.set(nb, level.get(cur) + 1); q.push(nb); }
  }
  for (const n of nodes) if (!level.has(n.ip)) level.set(n.ip, 1);
  const rows = [];
  for (const n of nodes) { const l = level.get(n.ip); (rows[l] = rows[l] || []).push(n); }
  const W = 1000;
  const pos = new Map();
  let y = 70;
  rows.forEach((row) => {
    if (!row) return;
    const zig = row.length > 6;
    row.forEach((n, i) => {
      const x = (W / (row.length + 1)) * (i + 1);
      pos.set(n.ip, { x, y: y + (zig && i % 2 ? 80 : 0) });
    });
    y += zig ? 220 : 150;
  });
  return { pos, height: y - 20, W };
}

export function mount(root, ctx) {
  const P = ctx.payload;
  const nodes = P.nodes;
  const byIp = new Map(nodes.map((n) => [n.ip, n]));
  const { pos, height, W } = layout(nodes, P.links);
  const inventory = new Set(P.inventory.map((x) => x.ip));
  const fast = ctx.has('virtual_scanner');

  const state = {
    discovered: new Set(['internet', P.gateway]),
    scanned: new Set(),
    inspected: new Set(),
    flagged: new Set(),
    selected: P.gateway,
    busy: false,
  };

  // ---------- SVG ----------
  const svgEl = svg(`<svg viewBox="0 0 ${W} ${height}" xmlns="${NS}" role="img" aria-label="Network topology"></svg>`);
  const gLinks = document.createElementNS(NS, 'g');
  const gNodes = document.createElementNS(NS, 'g');
  svgEl.append(gLinks, gNodes);
  const linkEls = P.links.map(([a, b]) => {
    const l = document.createElementNS(NS, 'path');
    const pa = pos.get(a), pb = pos.get(b);
    const midY = (pa.y + pb.y) / 2;
    l.setAttribute('d', `M${pa.x},${pa.y} V${midY} H${pb.x} V${pb.y}`);
    l.setAttribute('fill', 'none');
    l.setAttribute('class', 'net-link' + (byIp.get(a)?.external || byIp.get(b)?.external ? ' ext' : ''));
    gLinks.appendChild(l);
    return { a, b, el: l };
  });
  const nodeEls = new Map();
  for (const n of nodes) {
    const p = pos.get(n.ip);
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'net-node');
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    g.innerHTML = `<circle class="halo" r="30"/><line class="cross" x1="-36" y1="0" x2="-24" y2="0"/><line class="cross" x1="24" y1="0" x2="36" y2="0"/><line class="cross" x1="0" y1="-36" x2="0" y2="-24"/><line class="cross" x1="0" y1="24" x2="0" y2="36"/><circle class="core" r="21"/><text class="glyph">${GLYPH[n.type] || '❓'}</text><text class="lbl" y="52"></text><text class="ip" y="70"></text>`;
    g.querySelector('.lbl').textContent = (n.hostname || '').toUpperCase();
    g.querySelector('.ip').textContent = n.external ? (n.type === 'internet' ? '' : n.ip) : n.ip;
    g.addEventListener('click', () => { state.selected = n.ip; sfx.play('click'); render(); });
    gNodes.appendChild(g);
    nodeEls.set(n.ip, g);
  }

  const sweepFx = h('div.scan-sweep.hidden');
  const stage = h('div.net-stage', svgEl, sweepFx);
  const detail = h('div');
  const sideTabs = h('div.mini-tabs');
  const sidePanel = h('div');
  let tab = 'details';

  const btnSweep = h('button.btn.cyan', { onclick: () => pingSweep() }, '📡 Ping Sweep');
  const btnScan = h('button.btn', { onclick: () => portScan(state.selected) }, '🔎 Port Scan');
  const btnAll = h('button.btn', { onclick: () => scanAll(), title: fast ? '' : 'Requires the Virtual Scanner (Hacker Shop)', disabled: !fast }, '⚡ Scan All');
  const btnTraffic = h('button.btn.blue', { onclick: () => inspect(state.selected) }, '📈 Inspect Traffic');
  const btnFlag = h('button.btn.red', { onclick: () => toggleFlag(state.selected) }, '🚩 Flag');
  const btnSubmit = h('button.btn.primary', { onclick: () => submit() }, 'Submit Findings');
  const flagCount = h('span.tag.red', '0 flagged');

  root.append(
    h('div.hint-box', '🎯 Objective: ', P.objective),
    h('div.game-layout',
      h('div', h('div.net-toolbar', btnSweep, btnScan, btnAll, btnTraffic, btnFlag, h('span.grow'), flagCount, btnSubmit), stage,
        h('div.faint.mono', { style: { fontSize: '.75rem', marginTop: '6px' } }, 'Tap a device to select it. Dashed orange links leave the organisation.')),
      h('div.side-stack', h('div.panel', sideTabs, sidePanel))));

  function render() {
    for (const n of nodes) {
      const g = nodeEls.get(n.ip);
      const vis = state.discovered.has(n.ip);
      g.classList.toggle('hidden-node', !vis);
      g.classList.toggle('sel', state.selected === n.ip);
      g.classList.toggle('flag', state.flagged.has(n.ip));
    }
    for (const l of linkEls) l.el.style.display = state.discovered.has(l.a) && state.discovered.has(l.b) ? '' : 'none';
    flagCount.textContent = `${state.flagged.size} flagged`;
    const n = byIp.get(state.selected);
    const internal = n && !n.external;
    btnScan.disabled = state.busy || !internal || state.scanned.has(n.ip);
    btnTraffic.disabled = state.busy || !internal || state.inspected.has(n.ip);
    btnFlag.disabled = !internal;
    btnFlag.textContent = state.flagged.has(n?.ip) ? '✓ Unflag' : '🚩 Flag';
    btnSweep.disabled = state.busy || state.swept;

    sideTabs.replaceChildren(...['details', 'inventory', 'flagged'].map((t) => h('button' + (tab === t ? '.active' : ''), { onclick: () => { tab = t; render(); } }, t[0].toUpperCase() + t.slice(1))));
    if (tab === 'details') sidePanel.replaceChildren(renderDetail(n));
    else if (tab === 'inventory') {
      sidePanel.replaceChildren(h('p.dim', { style: { fontSize: '.85rem' } }, 'Official asset inventory provided by the client:'),
        h('table.table', h('tbody', P.inventory.map((x) => h('tr', h('td.green', x.hostname), h('td.cyan', x.ip))))));
    } else {
      sidePanel.replaceChildren(state.flagged.size
        ? h('div.col', [...state.flagged].map((ip) => h('div.row.between', h('span.red.mono', ip), h('span', byIp.get(ip).hostname), h('button.btn.sm', { onclick: () => toggleFlag(ip) }, '✕'))))
        : h('p.dim', 'No devices flagged yet.'));
    }
  }

  function renderDetail(n) {
    if (!n) return h('p.dim', 'Select a device.');
    const scanned = state.scanned.has(n.ip) || n.external;
    const insp = state.inspected.has(n.ip);
    return h('div.col',
      h('div.row', h('span', { style: { fontSize: '2rem' } }, GLYPH[n.type] || '❓'), h('div', h('b', { style: { color: '#fff' } }, n.hostname), h('div.cyan.mono', n.type === 'internet' ? 'external network' : n.ip))),
      n.type === 'internet' ? h('p.dim', 'The public internet (simulated). Out of scope.') : h('dl.kv',
        h('dt', 'Type'), h('dd', n.type),
        h('dt', 'MAC'), h('dd', scanned && n.mac ? n.mac : '??'),
        h('dt', 'Vendor'), h('dd', scanned ? n.vendor || '?' : '??'),
        h('dt', 'OS'), h('dd', scanned ? n.os || '?' : '??'),
        h('dt', 'Inventory'), h('dd', n.external ? h('span.orange', 'external') : scanned ? (inventory.has(n.ip) ? h('span.green', '✔ listed') : h('span.red', '✖ NOT in inventory')) : '??')),
      n.type !== 'internet' ? h('div', h('h3', 'Open ports'), scanned
        ? (n.ports?.length ? h('div.port-list', n.ports.map(([p, s, v]) => h('div.p', h('span.n', p + '/tcp'), h('span', s), h('span.dim', v || '')))) : h('p.dim', 'No open ports.'))
        : h('p.dim', 'Run a port scan.')) : null,
      !n.external ? h('div', h('h3', 'Traffic'), insp ? h('div.traffic-list', (n.traffic || []).map((t) => h('div', t))) : h('p.dim', 'Inspect traffic to see flows.')) : null);
  }

  async function pingSweep() {
    state.busy = true; render();
    sweepFx.classList.remove('hidden');
    sfx.play('scan');
    const internal = nodes.filter((n) => !n.external && !state.discovered.has(n.ip));
    for (const n of internal) {
      await sleep(fast ? 120 : 280);
      if (ctx.finished) return;
      state.discovered.add(n.ip);
      nodeEls.get(n.ip).classList.add('appear');
      sfx.play('tick');
      render();
    }
    sweepFx.classList.add('hidden');
    state.busy = false; state.swept = true;
    toast(`Ping sweep complete: ${internal.length + 1} internal hosts alive.`, 'info');
    render();
  }

  async function portScan(ip, quiet) {
    const n = byIp.get(ip);
    if (!n || n.external || state.scanned.has(ip)) return;
    state.busy = true; render();
    const g = nodeEls.get(ip);
    const ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('r', '30'); ring.setAttribute('class', 'ring-anim');
    g.appendChild(ring);
    if (!quiet) sfx.play('scan');
    await sleep(fast ? 450 : 1400);
    ring.remove();
    state.scanned.add(ip);
    state.busy = false;
    render();
  }

  async function scanAll() {
    for (const n of nodes) if (!n.external && state.discovered.has(n.ip)) await portScan(n.ip, true);
    sfx.play('beep');
  }

  async function inspect(ip) {
    const n = byIp.get(ip);
    if (!n || n.external) return;
    state.busy = true; render();
    sfx.play('scan');
    await sleep(fast ? 400 : 1000);
    state.inspected.add(ip);
    for (const ext of nodes.filter((x) => x.external && x.type !== 'internet')) {
      if ((n.traffic || []).some((t) => t.includes(ext.ip))) { state.discovered.add(ext.ip); nodeEls.get(ext.ip).classList.add('appear'); }
    }
    state.busy = false;
    render();
  }

  function toggleFlag(ip) {
    const n = byIp.get(ip);
    if (!n || n.external) return;
    if (state.flagged.has(ip)) state.flagged.delete(ip); else { state.flagged.add(ip); sfx.play('alarm'); }
    render();
  }

  async function submit() {
    if (!state.flagged.size) return toast('Flag at least one device first.', 'warn');
    const ok = await confirmDialog('SUBMIT FINDINGS', `Report ${state.flagged.size} device(s) as suspicious: ${[...state.flagged].join(', ')}?`, 'Submit', 'primary');
    if (ok) await ctx.submit([...state.flagged]);
  }

  render();
  return () => {};
}
