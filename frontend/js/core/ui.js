// Tiny DOM toolkit: hyperscript, toasts, modals, loaders. User text is always set via textContent.
import { sfx } from '../audio/sfx.js';

export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = (el.className + ' ' + v).trim();
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v; // only ever used with static, trusted markup
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const $ = (sel, root = document) => root.querySelector(sel);

export function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstChild;
}

export function toast(msg, type = 'ok', ms = 3500) {
  const t = h('div.toast.' + type, msg);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = '0.3s'; setTimeout(() => t.remove(), 300); }, ms);
  if (type === 'err') sfx.play('error');
}

export function modal({ title = '', body, actions = [], wide = false, closable = true, onClose } = {}) {
  const root = document.getElementById('modal-root');
  let closed = false;
  const close = (val) => {
    if (closed) return;
    closed = true;
    back.remove();
    onClose?.(val);
  };
  const foot = actions.length
    ? h('div.modal-foot', actions.map((a) => h('button.btn' + (a.cls ? '.' + a.cls : ''), {
      onclick: async () => { sfx.play('click'); const r = a.onClick ? await a.onClick(close) : undefined; if (r !== false && !a.keepOpen) close(a.value); },
    }, a.label)))
    : null;
  const box = h('div.modal' + (wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true' },
    h('div.modal-head', h('span', '> ' + title), closable ? h('button.icon-btn', { onclick: () => close(), 'aria-label': 'Close' }, '✕') : null),
    h('div.modal-body', body),
    foot);
  const back = h('div.modal-back', box);
  if (closable) back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  root.appendChild(back);
  return { close, el: box };
}

export function confirmDialog(title, message, okLabel = 'Confirm', cls = 'red') {
  return new Promise((resolve) => {
    modal({
      title, body: h('p', message), onClose: (v) => resolve(v === true),
      actions: [{ label: 'Cancel', value: false }, { label: okLabel, cls, value: true }],
    });
  });
}

/** Fake "hacking" loading sequence; resolves when finished. */
export function hackSequence(title, lines, totalMs = 1400) {
  return new Promise((resolve) => {
    const pre = h('pre');
    const bar = h('span');
    const ov = h('div.hack-overlay', h('div.hack-box', h('div.title', '> ' + title), pre, h('div.boot-bar', bar)));
    document.body.appendChild(ov);
    sfx.play('boot');
    const step = totalMs / (lines.length + 1);
    lines.forEach((l, i) => setTimeout(() => {
      pre.textContent += `[${String(i + 1).padStart(2, '0')}] ${l}\n`;
      bar.style.width = `${((i + 1) / lines.length) * 100}%`;
      sfx.play('tick');
    }, step * (i + 1)));
    setTimeout(() => { ov.remove(); resolve(); }, totalMs + 150);
  });
}

export const fmtTime = (s) => {
  s = Math.max(0, Math.ceil(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const starStr = (n, max = 3) => h('span.stars', Array.from({ length: max }, (_, i) => h('span' + (i < n ? '' : '.off'), '★')));
export const timeAgo = (ts) => {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
};
export const TYPE_META = {
  terminal: { icon: '⌨️', name: 'Terminal', color: 'var(--green)' },
  network: { icon: '🌐', name: 'Network Scanner', color: 'var(--cyan)' },
  password: { icon: '🔑', name: 'Password Challenge', color: 'var(--yellow)' },
  malware: { icon: '🦠', name: 'Malware Analysis', color: 'var(--red)' },
  forensics: { icon: '🔍', name: 'Digital Forensics', color: 'var(--blue)' },
  firewall: { icon: '🛡️', name: 'Firewall Defense', color: 'var(--orange)' },
  ctf: { icon: '🚩', name: 'Capture The Flag', color: 'var(--purple)' },
};
