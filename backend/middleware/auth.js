// Lightweight device-token auth: the client stores {id, token}; the DB only stores sha256(token).
import crypto from 'node:crypto';
import { repo } from '../../database/repo.js';

export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

export async function verifyPlayer(id, token) {
  if (typeof id !== 'string' || typeof token !== 'string' || id.length > 64 || token.length > 128) return null;
  const p = await repo.getPlayer(id);
  if (!p) return null;
  const a = Buffer.from(p.token_hash, 'hex');
  const b = Buffer.from(hashToken(token), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? p : null;
}

export async function requirePlayer(req, res, next) {
  try {
    const p = await verifyPlayer(req.get('x-player-id'), req.get('x-player-token'));
    if (!p) return res.status(401).json({ error: 'Unknown operator. Please register again.' });
    req.player = p;
    // last_seen only needs minute precision: skip the write when it is fresh (saves a query per request)
    if (Date.now() - p.last_seen > 60_000) await repo.touchPlayer(p.id);
    next();
  } catch (err) { next(err); }
}
