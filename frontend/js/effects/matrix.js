// Matrix digital rain background (throttled, pauses when the tab is hidden).
const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF<>/{}[]$#@*';

export function startMatrix(canvas, getSettings) {
  const ctx = canvas.getContext('2d');
  let cols = [], w = 0, h = 0, size = 16, raf = 0, last = 0, boost = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = w < 600 ? 14 : 16;
    cols = Array.from({ length: Math.ceil(w / size) }, () => Math.random() * -h / size);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const s = getSettings();
    canvas.style.display = s.matrix ? 'block' : 'none';
    if (!s.matrix || document.hidden) return;
    const fps = s.reduceMotion ? 8 : 24;
    if (t - last < 1000 / fps) return;
    last = t;
    ctx.fillStyle = 'rgba(3, 6, 11, 0.14)';
    ctx.fillRect(0, 0, w, h);
    ctx.font = `${size}px "Share Tech Mono", monospace`;
    const density = (s.matrixDensity || 1) + (boost > 0 ? 1.5 : 0);
    if (boost > 0) boost--;
    for (let i = 0; i < cols.length; i++) {
      if (Math.random() > 0.55 * density && cols[i] < 0) continue;
      const y = cols[i] * size;
      ctx.fillStyle = Math.random() > 0.96 ? '#e6fff4' : i % 7 === 0 ? '#00e5ff' : '#00ff9c';
      ctx.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], i * size, y);
      cols[i] = y > h && Math.random() > 0.975 ? 0 : cols[i] + 1;
    }
  }

  resize();
  window.addEventListener('resize', resize);
  raf = requestAnimationFrame(frame);
  return {
    burst() { boost = 60; },
    stop() { cancelAnimationFrame(raf); },
  };
}
