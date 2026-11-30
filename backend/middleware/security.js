// Basic hardening: security headers + in-memory rate limiting.
import config from '../config.js';

const frameAncestors = config.frameAncestors.length ? `'self' ${config.frameAncestors.join(' ')}` : "'none'";

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!config.frameAncestors.length) res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      `font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss: https://*.supabase.co wss://*.supabase.co; frame-ancestors ${frameAncestors}`,
  );
  next();
}

/** CORS for an explicit allow-list of frontend origins (no wildcard). */
export function cors(allowed) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && allowed.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Player-Id, X-Player-Token');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(origin && allowed.includes(origin) ? 204 : 403);
    next();
  };
}

/** Fixed-window limiter keyed by IP (+ optional suffix). */
export function rateLimit({ windowMs = 60_000, max = 120, key = '' } = {}) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const k = (req.ip || 'unknown') + key;
    const n = (hits.get(k) || 0) + 1;
    hits.set(k, n);
    if (n > max) return res.status(429).json({ error: 'Too many requests. Slow down, operator.' });
    next();
  };
}
