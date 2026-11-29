// Hash router with per-view cleanup (stops timers, game loops, sockets listeners).
const routes = [];
let cleanup = null;
let guard = null;

export function route(pattern, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ re, keys, handler });
}

/** A guard can veto navigation (e.g. "abandon running mission?"). Return false to cancel. */
export const setGuard = (fn) => { guard = fn; };

export function navigate(path) {
  if (location.hash === '#' + path) render();
  else location.hash = path;
}

let lastHash = location.hash;
let guardPending = false;
export async function render() {
  if (guardPending) return;
  if (guard && lastHash !== location.hash) {
    guardPending = true;
    const ok = await guard().finally(() => { guardPending = false; });
    if (!ok) { history.replaceState(null, '', lastHash || '#/'); return; }
    guard = null;
  }
  const path = location.hash.replace(/^#/, '') || '/';
  lastHash = location.hash;
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try { cleanup?.(); } catch (e) { console.error(e); }
    cleanup = null;
    const view = document.getElementById('view');
    view.replaceChildren();
    view.classList.remove('fade-in');
    void view.offsetWidth;
    view.classList.add('fade-in');
    window.scrollTo(0, 0);
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', path === '/' ? a.dataset.nav === 'home' : path.startsWith('/' + a.dataset.nav)));
    const out = await r.handler(view, params);
    if (typeof out === 'function') cleanup = out;
    return;
  }
  navigate('/');
}

export function startRouter() {
  window.addEventListener('hashchange', render);
  render();
}
