import express from 'express';
import crypto from 'node:crypto';
import { repo } from '../../database/repo.js';
import { requirePlayer, hashToken } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { getMission, publicList } from '../../missions/index.js';
import { evaluate, maxAttempts } from '../services/validator.js';
import { buildMe, grant, checkAchievements, progressMap, unlockedTiers, todayKey, weekKey, weekStart } from '../services/progress.js';
import { ITEMS, itemById } from '../../shared/items.js';
import { AVATARS } from '../../shared/avatars.js';
import config from '../config.js';

export const apiRouter = express.Router();
apiRouter.use(rateLimit({ windowMs: 60_000, max: 240 }));

// Express 4 does not catch rejected promises: route every async handler's errors to the error middleware.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const get = (p, ...hs) => apiRouter.get(p, ...hs.map(wrap));
const post = (p, ...hs) => apiRouter.post(p, ...hs.map(wrap));

const NICK_RE = /^[A-Za-z0-9_\-]{3,16}$/;
const ownsAvatar = async (playerId, avatarId) => {
  const a = AVATARS.find((x) => x.id === avatarId);
  if (!a) return false;
  return a.price === 0 || repo.hasItem(playerId, 'avatar:' + a.id);
};

// Health check. On database failure it reports only an error code + a hint (never the message, which can
// contain the connection string) so a misconfigured DATABASE_URL can be diagnosed from the browser.
const DB_HINTS = [
  [(e) => e.code === 'ERR_INVALID_URL' || e instanceof TypeError, 'DATABASE_URL is not a valid URL. Special characters in the password (@ : / # ?) must be URL-encoded, e.g. @ -> %40.'],
  [(e) => e.code === '28P01', 'Wrong database password in DATABASE_URL.'],
  [(e) => e.code === 'XX000' || /tenant or user not found/i.test(e.message || ''), 'Wrong user name. With the pooler it must look like postgres.<project-ref>.'],
  [(e) => e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN', 'Database host not found. Copy the Transaction pooler URI again.'],
  [(e) => ['ECONNREFUSED', 'ETIMEDOUT', 'CONNECT_TIMEOUT', 'ENETUNREACH', 'EHOSTUNREACH'].includes(e.code), 'Cannot connect. Use the Transaction pooler URI (port 6543), not the Direct connection (port 5432).'],
  [(e) => e.code === '3D000', 'Database name not found. The URI should end with /postgres.'],
];
get('/health', async (req, res) => {
  try {
    res.json({ ok: true, players: await repo.countPlayers(), time: Date.now() });
  } catch (err) {
    console.error('health: database error', err.code, err.message);
    const hint = DB_HINTS.find(([test]) => test(err))?.[1] || 'Database error. See the server logs.';
    res.status(503).json({ ok: false, error: 'database', code: err.code || err.name, hint, databaseUrlSet: !!process.env.DATABASE_URL });
  }
});
get('/missions', (req, res) => res.json({ missions: publicList() }));
get('/shop', (req, res) => res.json({ items: ITEMS, avatars: AVATARS }));

get('/feed', async (req, res) => {
  const rows = await repo.recentFeed(15);
  res.json({ feed: rows.map((e) => ({ ...e, title: e.type === 'mission' ? getMission(e.ref)?.title : e.ref })) });
});

// ---------- player ----------
post('/player/register', rateLimit({ windowMs: 3_600_000, max: 20, key: ':reg' }), async (req, res) => {
  const { nickname, avatar } = req.body || {};
  if (typeof nickname !== 'string' || !NICK_RE.test(nickname)) {
    return res.status(400).json({ error: 'Nickname must be 3-16 characters: letters, numbers, _ or -.' });
  }
  const av = AVATARS.find((a) => a.id === avatar && a.price === 0) ? avatar : 'ghost';
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('hex');
  await repo.createPlayer({ id, tokenHash: hashToken(token), nickname, avatar: av });
  res.json({ id, token, me: await buildMe(id) });
});

get('/player/me', requirePlayer, async (req, res) => res.json(await buildMe(req.player.id)));

post('/player/update', requirePlayer, async (req, res) => {
  const { nickname, avatar } = req.body || {};
  if (nickname !== undefined && (typeof nickname !== 'string' || !NICK_RE.test(nickname))) {
    return res.status(400).json({ error: 'Invalid nickname.' });
  }
  if (avatar !== undefined && !(await ownsAvatar(req.player.id, avatar))) return res.status(400).json({ error: 'Avatar not owned.' });
  await repo.updateProfile(req.player.id, { nickname, avatar });
  res.json(await buildMe(req.player.id));
});

post('/player/reset', requirePlayer, async (req, res) => {
  await repo.resetPlayer(req.player.id);
  res.json(await buildMe(req.player.id));
});

post('/player/delete', requirePlayer, async (req, res) => {
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Confirmation missing.' });
  await repo.deletePlayer(req.player.id);
  res.json({ ok: true });
});

// ---------- missions ----------
post('/mission/start', requirePlayer, async (req, res) => {
  const m = getMission(req.body?.missionId);
  if (!m) return res.status(404).json({ error: 'Mission not found.' });
  const pid = req.player.id;
  const tiers = unlockedTiers(await progressMap(pid));
  if (!tiers.includes(m.tier)) return res.status(403).json({ error: 'This tier is still locked.' });
  if (Math.random() < 0.05) await repo.cleanupSessions(config.sessionTtlMs);

  const id = crypto.randomUUID();
  const seed = crypto.randomInt(1, 2 ** 31 - 1);
  await repo.createSession({ id, playerId: pid, missionId: m.id, seed });

  const [booster, monitor] = await Promise.all([repo.hasItem(pid, 'firewall_booster'), repo.hasItem(pid, 'security_monitor')]);
  const payload = structuredClone(m.payload);
  if (m.type === 'firewall') {
    payload.seed = seed;
    if (booster) { payload.hp += 50; payload.ruleSlots += 2; }
  }
  const timeLimit = m.timeLimit + (monitor ? 30 : 0);
  res.json({ sessionId: id, missionId: m.id, payload, timeLimit, hintCount: m.hints.length, maxAttempts: maxAttempts(m.validate.kind) });
});

async function loadSession(req, res) {
  const s = await repo.getSession(req.body?.sessionId);
  if (!s || s.player_id !== req.player.id) { res.status(404).json({ error: 'Mission session not found.' }); return null; }
  if (s.done) { res.status(409).json({ error: 'This mission session is already finished.' }); return null; }
  return s;
}

post('/mission/hint', requirePlayer, async (req, res) => {
  const s = await loadSession(req, res);
  if (!s) return;
  const m = getMission(s.mission_id);
  if (s.hints_used >= m.hints.length) return res.json({ hints: m.hints, hintsUsed: s.hints_used, exhausted: true });
  const used = s.hints_used + 1;
  await repo.updateSession(s.id, { hints_used: used });
  res.json({ hint: m.hints[used - 1], hints: m.hints.slice(0, used), hintsUsed: used });
});

post('/mission/abort', requirePlayer, async (req, res) => {
  const s = await loadSession(req, res);
  if (!s) return;
  await repo.updateSession(s.id, { done: 1 });
  res.json({ ok: true });
});

post('/mission/submit', requirePlayer, rateLimit({ windowMs: 10_000, max: 15, key: ':submit' }), async (req, res) => {
  const s = await loadSession(req, res);
  if (!s) return;
  const m = getMission(s.mission_id);
  const pid = req.player.id;
  const [booster, monitor] = await Promise.all([repo.hasItem(pid, 'firewall_booster'), repo.hasItem(pid, 'security_monitor')]);
  const elapsed = (Date.now() - s.started_at) / 1000;
  const limit = m.timeLimit + (monitor ? 30 : 0);

  if (elapsed > limit + config.timeGraceSeconds) {
    await repo.updateSession(s.id, { done: 1 });
    return res.json({ success: false, final: true, feedback: 'Time expired. The target closed the window of opportunity.' });
  }
  const result = evaluate(m, req.body?.answer, s, { booster });
  if (result.invalid) return res.status(400).json({ error: result.feedback });
  if (result.pass && elapsed < m.minTime) {
    return res.status(400).json({ error: 'Submission rejected: implausibly fast (anti-cheat).' });
  }

  const attempts = s.attempts + 1;
  const maxA = maxAttempts(m.validate.kind);
  if (!result.pass) {
    const final = attempts >= maxA;
    await repo.updateSession(s.id, { attempts, done: final ? 1 : 0 });
    return res.json({ success: false, final, attemptsLeft: Math.max(0, maxA - attempts), feedback: result.feedback, firewall: result.firewall });
  }

  // ----- success: compute score + rewards on the server -----
  // Mark the session done first and only continue if this request was the one that closed it,
  // so two parallel submits cannot both collect the reward.
  if (!(await repo.closeSession(s.id, attempts))) return res.status(409).json({ error: 'This mission session is already finished.' });

  const timeScore = 1 - Math.min(1, elapsed / limit);
  const hintBonus = s.hints_used === 0 ? 10 : s.hints_used === 1 ? 5 : 0;
  const attemptPenalty = m.validate.kind === 'flag' ? Math.min(20, (attempts - 1) * 3) : (attempts - 1) * 8;
  const score = Math.max(0, Math.min(100, Math.round(result.accuracy * 70 + timeScore * 20 + hintBonus - attemptPenalty)));
  const stars = score >= 85 ? 3 : score >= 65 ? 2 : 1;

  const prev = await repo.getMissionProgress(pid, m.id);
  let xp = m.reward.xp * (0.5 + score / 200);
  let coins = m.reward.coins * (0.5 + score / 200);
  const bonuses = [];
  if (prev) { xp *= 0.25; coins *= 0.25; bonuses.push('Replay reward (25%)'); }
  const daily = (await buildMe(pid)).daily;
  if (daily.missionId === m.id && !daily.done && await repo.addClaim(pid, 'daily:' + todayKey())) {
    xp *= 2; coins += config.dailyBonusCoins; bonuses.push('Daily mission x2 XP +' + config.dailyBonusCoins + ' coins');
  }
  if (monitor) { xp *= 1.1; bonuses.push('Security Monitor +10% XP'); }
  xp = Math.round(xp);
  coins = Math.round(coins);

  const firstClear = await repo.upsertProgress(pid, m.id, stars, score, s.hints_used === 0);
  const lvl = await grant(pid, xp, coins, 'mission', m.id);
  const newAchievements = await checkAchievements(pid, {
    speedDemon: elapsed < limit * 0.25,
    firewallHero: m.type === 'firewall' && result.firewall && result.firewall.hp === result.firewall.maxHp,
  });

  res.json({
    success: true, final: true, feedback: result.feedback, reveal: result.reveal, firewall: result.firewall,
    score, stars, xp, coins, bonuses, firstClear, elapsed: Math.round(elapsed), hintsUsed: s.hints_used,
    levelUp: lvl.levelUp, newLevel: lvl.newLevel, newAchievements, me: await buildMe(pid),
  });
});

// ---------- shop ----------
post('/shop/buy', requirePlayer, async (req, res) => {
  const { itemId } = req.body || {};
  const pid = req.player.id;
  let price, key;
  if (typeof itemId === 'string' && itemId.startsWith('avatar:')) {
    const a = AVATARS.find((x) => 'avatar:' + x.id === itemId);
    if (!a || a.price === 0) return res.status(400).json({ error: 'Unknown avatar.' });
    price = a.price; key = itemId;
  } else {
    const it = itemById(itemId);
    if (!it) return res.status(400).json({ error: 'Unknown item.' });
    price = it.price; key = it.id;
  }
  if (await repo.hasItem(pid, key)) return res.status(409).json({ error: 'You already own this.' });
  const NO_COINS = new Error('no coins');
  const outcome = await repo.tx(async () => {
    if (!(await repo.addItemOnce(pid, key))) return 'owned';
    if (!(await repo.spendCoins(pid, price))) throw NO_COINS; // rolls back the item
    await repo.addEvent(pid, 'purchase', key, 0, -price);
    return 'ok';
  }).catch((err) => { if (err === NO_COINS) return 'poor'; throw err; });
  if (outcome === 'owned') return res.status(409).json({ error: 'You already own this.' });
  if (outcome === 'poor') return res.status(400).json({ error: 'Not enough coins.' });
  const newAchievements = await checkAchievements(pid);
  res.json({ ok: true, newAchievements, me: await buildMe(pid) });
});

// ---------- challenges ----------
post('/weekly/claim', requirePlayer, async (req, res) => {
  const pid = req.player.id;
  const count = await repo.countEvents(pid, 'mission', weekStart().getTime());
  if (count < config.weeklyGoal) return res.status(400).json({ error: `Complete ${config.weeklyGoal} missions this week first.` });
  if (!(await repo.addClaim(pid, 'weekly:' + weekKey()))) return res.status(409).json({ error: 'Already claimed this week.' });
  const lvl = await grant(pid, config.weeklyReward.xp, config.weeklyReward.coins, 'weekly', weekKey());
  const newAchievements = await checkAchievements(pid);
  res.json({ ok: true, ...lvl, newAchievements, me: await buildMe(pid) });
});

// ---------- leaderboard ----------
get('/leaderboard', async (req, res) => {
  const type = ['xp', 'rating', 'weekly'].includes(req.query.type) ? req.query.type : 'xp';
  const rows = await repo.leaderboard(type, 50, weekStart().getTime());
  res.json({ type, rows });
});
