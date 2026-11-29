// Procedural neon "identicon" hacker avatars (5x5 mirrored grid + visor).
import { avatarById } from '/shared/avatars.js';
import { fnv1a, mulberry32 } from '/shared/rng.js';
import { svg, h } from '../core/ui.js';

const cache = new Map();

export function avatarSvg(id) {
  if (cache.has(id)) return cache.get(id);
  const a = avatarById(id);
  const r = mulberry32(fnv1a('avatar:' + a.id));
  const cells = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (r() > 0.48) {
        cells.push([x, y]);
        if (x < 2) cells.push([4 - x, y]);
      }
    }
  }
  const rects = cells.map(([x, y]) => `<rect x="${12 + x * 8}" y="${10 + y * 8}" width="7" height="7" rx="1.5" fill="${a.color}" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`).join('');
  const markup = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="g-${a.id}" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="${a.color}" stop-opacity=".25"/><stop offset="1" stop-color="#03060b" stop-opacity="0"/></radialGradient></defs><rect width="64" height="64" fill="#050b14"/><rect width="64" height="64" fill="url(#g-${a.id})"/>${rects}<rect x="14" y="27" width="36" height="6" rx="3" fill="#03060b" opacity=".85"/><rect x="16" y="28.5" width="32" height="3" rx="1.5" fill="${a.color}"/></svg>`;
  cache.set(id, markup);
  return markup;
}

export function avatarEl(id, size = 40) {
  const el = h('span.avatar', { style: { width: size + 'px', height: size + 'px' }, title: avatarById(id).name });
  el.appendChild(svg(avatarSvg(id)));
  return el;
}
