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

const NICK_RE = /^[A-Za-z0-9_\-]{3,16}$/;
const ownsAvatar = (playerId, avatarId) => {
  const a = AVATARS.find((x) => x.id === avatarId);
  if (!a) return false;
  return a.price === 0 || repo.hasItem(playerId, 'avatar:' + a.id);
};

apiRouter.get('/health', (req, res) => res.json({ ok: true, players: repo.countPlayers(), time: Date.now() }));
apiRouter.get('/missions', (req, res) => res.json({ missions: publicList() }));
apiRouter.get('/shop', (req, res) => res.json({ items: ITEMS, avatars: AVATARS }));

apiRouter.get('/feed', (req, res) => {
  res.json({ feed: repo.recentFeed(15).map((e) => ({ ...e, title: e.type === 'mission' ? getMission(e.ref)?.title : e.ref })) });
});

// ---------- player ----------
apiRouter.post('/player/register', rateLimit({ windowMs: 3_600_000, max: 20, key: ':reg' }), (req, res) => {
  const { nickname, avatar } = req.body || {};
  if (typeof nickname !== 'string' || !NICK_RE.test(nickname)) {
    return res.status(400).json({ error: 'Nickname must be 3-16 characters: letters, numbers, _ or -.' });
  }
  const av = AVATARS.find((a) => a.id === avatar && a.price === 0) ? avatar : 'ghost';
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('hex');
  repo.createPlayer({ id, tokenHash: hashToken(token), nickname, avatar: av });
  res.json({ id, token, me: buildMe(id) });
});

apiRouter.get('/player/me', requirePlayer, (req, res) => res.json(buildMe(req.player.id)));

apiRouter.post('/player/update', requirePlayer, (req, res) => {
  const { nickname, avatar } = req.body || {};
  if (nickname !== undefined && (typeof nickname !== 'string' || !NICK_RE.test(nickname))) {
    return res.status(400).json({ error: 'Invalid nickname.' });
  }
  if (avatar !== undefined && !ownsAvatar(req.player.id, avatar)) return res.status(400).json({ error: 'Avatar not owned.' });
  repo.updateProfile(req.player.id, { nickname, avatar });
  res.json(buildMe(req.player.id));
});

apiRouter.post('/player/reset', requirePlayer, (req, res) => {
  repo.resetPlayer(req.player.id);
  res.json(buildMe(req.player.id));
});

// ---------- missions ----------
apiRouter.post('/mission/start', requirePlayer, (req, res) => {
  const m = getMission(req.body?.missionId);
  if (!m) return res.status(404).json({ error: 'Mission not found.' });
  const tiers = unlockedTiers(progressMap(req.player.id));
  if (!tiers.includes(m.tier)) return res.status(403).json({ error: 'This tier is still locked.' });
  repo.cleanupSessions(config.sessionTtlMs);

  const id = crypto.randomUUID();
  const seed = crypto.randomInt(1, 2 ** 31 - 1);
  repo.createSession({ id, playerId: req.player.id, missionId: m.id, seed });

  const has = (item) => repo.hasItem(req.player.id, item);
  const payload = structuredClone(m.payload);
  if (m.type === 'firewall') {
    payload.seed = seed;
    if (has('firewall_booster')) { payload.hp += 50; payload.ruleSlots += 2; }
  }
  const timeLimit = m.timeLimit + (has('security_monitor') ? 30 : 0);
  res.json({ sessionId: id, missionId: m.id, payload, timeLimit, hintCount: m.hints.length, maxAttempts: maxAttempts(m.validate.kind) });
});

function loadSession(req, res) {
  const s = repo.getSession(req.body?.sessionId);
  if (!s || s.player_id !== req.player.id) { res.status(404).json({ error: 'Mission session not found.' }); return null; }
  if (s.done) { res.status(409).json({ error: 'This mission session is already finished.' }); return null; }
  return s;
}

apiRouter.post('/mission/hint', requirePlayer, (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  const m = getMission(s.mission_id);
  if (s.hints_used >= m.hints.length) return res.json({ hints: m.hints, hintsUsed: s.hints_used, exhausted: true });
  const used = s.hints_used + 1;
  repo.updateSession(s.id, { hints_used: used });
  res.json({ hint: m.hints[used - 1], hints: m.hints.slice(0, used), hintsUsed: used });
});

apiRouter.post('/mission/abort', requirePlayer, (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  repo.updateSession(s.id, { done: 1 });
  res.json({ ok: true });
});

apiRouter.post('/mission/submit', requirePlayer, rateLimit({ windowMs: 10_000, max: 15, key: ':submit' }), (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  const m = getMission(s.mission_id);
  const pid = req.player.id;
  const has = (item) => repo.hasItem(pid, item);
  const elapsed = (Date.now() - s.started_at) / 1000;
  const limit = m.timeLimit + (has('security_monitor') ? 30 : 0);

  if (elapsed > limit + config.timeGraceSeconds) {
    repo.updateSession(s.id, { done: 1 });
    return res.json({ success: false, final: true, feedback: 'Time expired. The target closed the window of opportunity.' });
  }
  const result = evaluate(m, req.body?.answer, s, { booster: has('firewall_booster') });
  if (result.invalid) return res.status(400).json({ error: result.feedback });
  if (result.pass && elapsed < m.minTime) {
    return res.status(400).json({ error: 'Submission rejected: implausibly fast (anti-cheat).' });
  }

  const attempts = s.attempts + 1;
  const maxA = maxAttempts(m.validate.kind);
  if (!result.pass) {
    const final = attempts >= maxA;
    repo.updateSession(s.id, { attempts, done: final ? 1 : 0 });
    return res.json({ success: false, final, attemptsLeft: Math.max(0, maxA - attempts), feedback: result.feedback, firewall: result.firewall });
  }

  // ----- success: compute score + rewards on the server -----
  repo.updateSession(s.id, { attempts, done: 1 });
  const timeScore = 1 - Math.min(1, elapsed / limit);
  const hintBonus = s.hints_used === 0 ? 10 : s.hints_used === 1 ? 5 : 0;
  const attemptPenalty = m.validate.kind === 'flag' ? Math.min(20, (attempts - 1) * 3) : (attempts - 1) * 8;
  const score = Math.max(0, Math.min(100, Math.round(result.accuracy * 70 + timeScore * 20 + hintBonus - attemptPenalty)));
  const stars = score >= 85 ? 3 : score >= 65 ? 2 : 1;

  const prev = repo.getMissionProgress(pid, m.id);
  let xp = m.reward.xp * (0.5 + score / 200);
  let coins = m.reward.coins * (0.5 + score / 200);
  const bonuses = [];
  if (prev) { xp *= 0.25; coins *= 0.25; bonuses.push('Replay reward (25%)'); }
  const daily = buildMe(pid).daily;
  if (daily.missionId === m.id && !daily.done && repo.addClaim(pid, 'daily:' + todayKey())) {
    xp *= 2; coins += config.dailyBonusCoins; bonuses.push('Daily mission x2 XP +' + config.dailyBonusCoins + ' coins');
  }
  if (has('security_monitor')) { xp *= 1.1; bonuses.push('Security Monitor +10% XP'); }
  xp = Math.round(xp);
  coins = Math.round(coins);

  const firstClear = repo.upsertProgress(pid, m.id, stars, score, s.hints_used === 0);
  const lvl = grant(pid, xp, coins, 'mission', m.id);
  const newAchievements = checkAchievements(pid, {
    speedDemon: elapsed < limit * 0.25,
    firewallHero: m.type === 'firewall' && result.firewall && result.firewall.hp === result.firewall.maxHp,
  });

  res.json({
    success: true, final: true, feedback: result.feedback, reveal: result.reveal, firewall: result.firewall,
    score, stars, xp, coins, bonuses, firstClear, elapsed: Math.round(elapsed), hintsUsed: s.hints_used,
    levelUp: lvl.levelUp, newLevel: lvl.newLevel, newAchievements, me: buildMe(pid),
  });
});

// ---------- shop ----------
apiRouter.post('/shop/buy', requirePlayer, (req, res) => {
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
  if (repo.hasItem(pid, key)) return res.status(409).json({ error: 'You already own this.' });
  const ok = repo.tx(() => {
    if (!repo.spendCoins(pid, price)) return false;
    repo.addItem(pid, key);
    repo.addEvent(pid, 'purchase', key, 0, -price);
    return true;
  });
  if (!ok) return res.status(400).json({ error: 'Not enough coins.' });
  const newAchievements = checkAchievements(pid);
  res.json({ ok: true, newAchievements, me: buildMe(pid) });
});

// ---------- challenges ----------
apiRouter.post('/weekly/claim', requirePlayer, (req, res) => {
  const pid = req.player.id;
  const count = repo.countEvents(pid, 'mission', weekStart().getTime());
  if (count < config.weeklyGoal) return res.status(400).json({ error: `Complete ${config.weeklyGoal} missions this week first.` });
  if (!repo.addClaim(pid, 'weekly:' + weekKey())) return res.status(409).json({ error: 'Already claimed this week.' });
  const lvl = grant(pid, config.weeklyReward.xp, config.weeklyReward.coins, 'weekly', weekKey());
  const newAchievements = checkAchievements(pid);
  res.json({ ok: true, ...lvl, newAchievements, me: buildMe(pid) });
});

// ---------- leaderboard ----------
apiRouter.get('/leaderboard', (req, res) => {
  const type = ['xp', 'rating', 'weekly'].includes(req.query.type) ? req.query.type : 'xp';
  const rows = repo.leaderboard(type, 50, weekStart().getTime());
  res.json({ type, rows });
});
