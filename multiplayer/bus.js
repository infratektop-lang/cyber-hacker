// "Poke" bus: tells clients that new multiplayer events are waiting, so they fetch them from /api/mp/poll.
// A poke carries no game data, so a forged or replayed poke can only trigger an extra (authenticated) poll.
// - Supabase Realtime broadcast when SUPABASE_URL + key are set (works on Vercel / serverless).
// - Server-Sent Events from this process otherwise (local `npm start`, VPS).
// Topic names are HMACs of the internal channel names, so nobody can guess another player's or room's topic.
import crypto from 'node:crypto';

const SECRET = process.env.MP_CHANNEL_SECRET
  || crypto.createHash('sha256').update('cyberhacker:' + (process.env.DATABASE_URL || process.env.DB_DIR || 'local')).digest('hex');

export const topicFor = (channel) => 'ch_' + crypto.createHmac('sha256', SECRET).update(channel).digest('hex').slice(0, 32);

const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const publicKey = (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const serverKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || publicKey).trim();
const useSupabase = /^https:\/\/[\w.-]+$/.test(supabaseUrl) && !!publicKey;

/** What the browser needs to subscribe (the anon/publishable key is public by design). */
export const realtimeConfig = () => (useSupabase ? { url: supabaseUrl, key: publicKey } : null);

// ---------- local SSE ----------
const subscribers = new Set(); // { topics:Set<string>, res }
export const sseEnabled = () => !useSupabase && !process.env.VERCEL;

export function sseHandler(req, res) {
  if (!sseEnabled()) return res.status(404).json({ error: 'Not found' });
  const topics = new Set(String(req.query.t || '').split(',').filter((t) => /^ch_[0-9a-f]{32}$/.test(t)).slice(0, 5));
  if (!topics.size) return res.status(400).json({ error: 'No topics.' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const sub = { topics, res };
  subscribers.add(sub);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { clearInterval(ping); subscribers.delete(sub); });
}

/** Pokes every subscriber of these internal channels. Never throws. */
export async function poke(channels) {
  const topics = [...new Set(channels)].map(topicFor);
  if (!topics.length) return;
  if (!useSupabase) {
    for (const s of subscribers) if (topics.some((t) => s.topics.has(t))) s.res.write('data: poke\n\n');
    return;
  }
  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: serverKey, Authorization: `Bearer ${serverKey}` },
      body: JSON.stringify({ messages: topics.map((topic) => ({ topic, event: 'poke', payload: {} })) }),
      signal: AbortSignal.timeout(2500),
    });
  } catch (err) {
    console.warn('realtime poke failed:', err.message);
  }
}
