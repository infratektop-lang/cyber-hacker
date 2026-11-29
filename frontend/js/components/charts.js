// Lightweight canvas visuals for the SOC dashboard: cyber map, bar chart, donut, sparkline.

function setup(canvas, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 300;
  canvas.style.height = height + 'px';
  canvas.width = w * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: height };
}

// Stylized low-resolution world mask (not geographically exact).
const WORLD = [
  '                                                                ',
  '       ####  #####               ##     ###                     ',
  '   ##################          ####  ##########################  ',
  '  ###################   ##    ###############################    ',
  '   ################    ###   ################################    ',
  '    #############            ############################  #     ',
  '     ###########            ###########################          ',
  '      #######              #######  #################            ',
  '       #####                #####    ##############  #           ',
  '        ####               #######    ###########                ',
  '         ###              ###########   #####   ##               ',
  '          #####           ############    ##     ##              ',
  '          #######          ##########             ###            ',
  '          ########          ########               #  ###        ',
  '           #######           ######                  #####       ',
  '            #####            #####                  #######      ',
  '            ####              ###                    #####       ',
  '            ###                                                  ',
  '            ##                                                   ',
];

export function cyberMap(canvas, { height = 230 } = {}) {
  let raf = 0;
  let arcs = [];
  let land = [];
  let geo;
  const build = () => {
    geo = setup(canvas, height);
    const cols = WORLD[0].length, rows = WORLD.length;
    const cw = geo.w / cols, ch = geo.h / rows;
    land = [];
    WORLD.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') land.push([x * cw + cw / 2, y * ch + ch / 2]); }));
    geo.cw = cw; geo.ch = ch;
  };
  build();
  const ro = new ResizeObserver(build);
  ro.observe(canvas.parentElement);
  const spawn = () => {
    const a = land[(Math.random() * land.length) | 0];
    const b = land[(Math.random() * land.length) | 0];
    if (a && b) arcs.push({ a, b, t: 0, speed: 0.006 + Math.random() * 0.01, color: Math.random() > 0.3 ? '#ff8a2a' : '#00e5ff' });
  };
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const { ctx, w, h, cw, ch } = geo;
    ctx.clearRect(0, 0, w, h);
    const r = Math.max(1.2, Math.min(cw, ch) * 0.36);
    ctx.fillStyle = 'rgba(0,255,156,0.55)';
    for (const [x, y] of land) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
    if (Math.random() < 0.06 && arcs.length < 14) spawn();
    arcs = arcs.filter((arc) => arc.t < 1.25);
    for (const arc of arcs) {
      arc.t += arc.speed;
      const { a, b } = arc;
      const mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - 40;
      ctx.strokeStyle = arc.color + '88';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const steps = 30, upto = Math.min(1, arc.t);
      for (let i = 0; i <= steps * upto; i++) {
        const t = i / steps;
        const x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * mx + t * t * b[0];
        const y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * my + t * t * b[1];
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
      for (const [p, rr] of [[a, 3], [b, 3 + 3 * Math.max(0, arc.t - 1) * 4]]) {
        ctx.fillStyle = arc.color;
        ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, 7); ctx.fill();
      }
    }
  };
  frame();
  return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}

export function barChart(canvas, rows, { height = 230 } = {}) {
  const { ctx, w, h } = setup(canvas, height);
  ctx.clearRect(0, 0, w, h);
  if (!rows.length) {
    ctx.fillStyle = '#7c9a94'; ctx.font = '14px "Share Tech Mono"'; ctx.fillText('No players yet. Be the first!', 10, h / 2);
    return;
  }
  const max = Math.max(...rows.map((r) => r.value), 10);
  const pad = 30, bw = Math.min(46, (w - pad) / rows.length - 14);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.fillStyle = '#4d6661';
  ctx.font = '10px "Share Tech Mono"';
  for (let i = 0; i <= 4; i++) {
    const y = 20 + ((h - 50) * i) / 4;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillText(String(Math.round(max * (1 - i / 4))), 0, y + 3);
  }
  rows.forEach((r, i) => {
    const x = pad + 10 + i * ((w - pad - 10) / rows.length);
    const bh = ((h - 50) * r.value) / max;
    const y = h - 30 - bh;
    const split = bh * 0.55;
    ctx.fillStyle = '#00ff9c';
    ctx.fillRect(x, h - 30 - split, bw, split);
    ctx.fillStyle = '#ff8a2a';
    ctx.fillRect(x, y, bw, bh - split);
    ctx.fillStyle = '#00ff9c';
    ctx.font = '11px "Share Tech Mono"';
    ctx.fillText(String(r.value), x, y - 5);
    ctx.fillStyle = '#cfe9e0';
    ctx.fillText(r.label.slice(0, 8), x, h - 12);
  });
}

export function donut(canvas, parts, { height = 200 } = {}) {
  const { ctx, w, h } = setup(canvas, height);
  ctx.clearRect(0, 0, w, h);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const cx = Math.min(w / 2, h / 2 + 10), cy = h / 2, R = h / 2 - 12;
  let a = -Math.PI / 2;
  if (!total) {
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.arc(cx, cy, R - 13, 0, 7); ctx.stroke();
  }
  for (const p of parts) {
    if (!p.value) continue;
    const da = (p.value / total) * Math.PI * 2;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a, a + da); ctx.closePath(); ctx.fill();
    a += da;
  }
  ctx.fillStyle = '#0a1422';
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.55, 0, 7); ctx.fill();
  ctx.fillStyle = '#00ff9c'; ctx.font = 'bold 20px Orbitron'; ctx.textAlign = 'center';
  ctx.fillText(String(total), cx, cy + 4);
  ctx.font = '10px "Share Tech Mono"'; ctx.fillStyle = '#7c9a94';
  ctx.fillText('solved', cx, cy + 18);
  ctx.textAlign = 'left';
  // legend
  let ly = 16;
  const lx = cx + R + 18;
  if (lx < w - 60) {
    for (const p of parts) {
      ctx.fillStyle = p.color; ctx.fillRect(lx, ly - 8, 10, 10);
      ctx.fillStyle = '#cfe9e0'; ctx.font = '12px Rajdhani';
      ctx.fillText(`${p.label} ${p.value}`, lx + 16, ly);
      ly += 20;
    }
  }
}

export function ringSvg(pct, color = '#ff8a2a', size = 140) {
  const r = size / 2 - 12;
  const C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="12"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" style="filter:drop-shadow(0 0 6px ${color})"/><circle cx="${size / 2}" cy="${size / 2}" r="${r - 14}" fill="none" stroke="${color}" stroke-opacity=".35" stroke-width="2"/></svg>`;
}
