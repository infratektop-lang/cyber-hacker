// Lightweight device-token auth: the client stores {id, token}; the DB only stores sha256(token).
import crypto from 'node:crypto';
import { repo } from '../../database/repo.js';

export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

export function verifyPlayer(id, token) {
  if (typeof id !== 'string' || typeof token !== 'string' || id.length > 64 || token.length > 128) return null;
  const p = repo.getPlayer(id);
  if (!p) return null;
  const a = Buffer.from(p.token_hash, 'hex');
  const b = Buffer.from(hashToken(token), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? p : null;
}

export function requirePlayer(req, res, next) {
  const p = verifyPlayer(req.get('x-player-id'), req.get('x-player-token'));
  if (!p) return res.status(401).json({ error: 'Unknown operator. Please register again.' });
  req.player = p;
  repo.touchPlayer(p.id);
  next();
}
