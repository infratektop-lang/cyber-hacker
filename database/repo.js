// Data-access layer. Every query is parameterised (no string concatenation of user input).
import { db, tx } from './db.js';

const now = () => Date.now();

export const repo = {
  tx,

  // ---------- players ----------
  createPlayer({ id, tokenHash, nickname, avatar }) {
    db.prepare(`INSERT INTO players (id, token_hash, nickname, avatar, created_at, last_seen)
                VALUES (?, ?, ?, ?, ?, ?)`).run(id, tokenHash, nickname, avatar, now(), now());
  },
  getPlayer(id) {
    return db.prepare('SELECT * FROM players WHERE id = ?').get(id);
  },
  touchPlayer(id) {
    db.prepare('UPDATE players SET last_seen = ? WHERE id = ?').run(now(), id);
  },
  updateProfile(id, { nickname, avatar }) {
    if (nickname) db.prepare('UPDATE players SET nickname = ? WHERE id = ?').run(nickname, id);
    if (avatar) db.prepare('UPDATE players SET avatar = ? WHERE id = ?').run(avatar, id);
  },
  addXpCoins(id, xp, coins) {
    db.prepare('UPDATE players SET xp = xp + ?, coins = coins + ? WHERE id = ?').run(xp, coins, id);
  },
  spendCoins(id, amount) {
    const r = db.prepare('UPDATE players SET coins = coins - ? WHERE id = ? AND coins >= ?').run(amount, id, amount);
    return r.changes === 1;
  },
  applyMatchResult(id, ratingDelta, result) {
    const col = result === 'win' ? 'wins' : result === 'loss' ? 'losses' : 'draws';
    db.prepare(`UPDATE players SET rating = MAX(100, rating + ?), ${col} = ${col} + 1 WHERE id = ?`).run(ratingDelta, id);
  },
  resetPlayer(id) {
    tx(() => {
      db.prepare('UPDATE players SET xp = 0, coins = 100 WHERE id = ?').run(id);
      for (const t of ['mission_progress', 'mission_sessions', 'inventory', 'achievements', 'claims']) {
        db.prepare(`DELETE FROM ${t} WHERE player_id = ?`).run(id);
      }
      db.prepare("DELETE FROM events WHERE player_id = ? AND type <> 'match'").run(id);
    });
  },

  // ---------- missions ----------
  getProgress(playerId) {
    return db.prepare('SELECT * FROM mission_progress WHERE player_id = ?').all(playerId);
  },
  getMissionProgress(playerId, missionId) {
    return db.prepare('SELECT * FROM mission_progress WHERE player_id = ? AND mission_id = ?').get(playerId, missionId);
  },
  upsertProgress(playerId, missionId, stars, score, noHint) {
    const existing = this.getMissionProgress(playerId, missionId);
    if (!existing) {
      db.prepare(`INSERT INTO mission_progress (player_id, mission_id, best_stars, best_score, completions, no_hint, first_at)
                  VALUES (?, ?, ?, ?, 1, ?, ?)`).run(playerId, missionId, stars, score, noHint ? 1 : 0, now());
    } else {
      db.prepare(`UPDATE mission_progress SET best_stars = MAX(best_stars, ?), best_score = MAX(best_score, ?),
                  completions = completions + 1, no_hint = MAX(no_hint, ?) WHERE player_id = ? AND mission_id = ?`)
        .run(stars, score, noHint ? 1 : 0, playerId, missionId);
    }
    return !existing;
  },
  createSession(s) {
    db.prepare(`INSERT INTO mission_sessions (id, player_id, mission_id, started_at, seed) VALUES (?, ?, ?, ?, ?)`)
      .run(s.id, s.playerId, s.missionId, now(), s.seed);
  },
  getSession(id) {
    return db.prepare('SELECT * FROM mission_sessions WHERE id = ?').get(id);
  },
  updateSession(id, fields) {
    const keys = Object.keys(fields).filter((k) => ['hints_used', 'attempts', 'done'].includes(k));
    for (const k of keys) db.prepare(`UPDATE mission_sessions SET ${k} = ? WHERE id = ?`).run(fields[k], id);
  },
  cleanupSessions(olderThanMs) {
    db.prepare('DELETE FROM mission_sessions WHERE started_at < ?').run(now() - olderThanMs);
  },

  // ---------- inventory / achievements ----------
  getInventory(playerId) {
    return db.prepare('SELECT item_id, qty FROM inventory WHERE player_id = ?').all(playerId);
  },
  hasItem(playerId, itemId) {
    return !!db.prepare('SELECT 1 FROM inventory WHERE player_id = ? AND item_id = ?').get(playerId, itemId);
  },
  addItem(playerId, itemId) {
    db.prepare(`INSERT INTO inventory (player_id, item_id, qty) VALUES (?, ?, 1)
                ON CONFLICT(player_id, item_id) DO UPDATE SET qty = qty + 1`).run(playerId, itemId);
  },
  getAchievements(playerId) {
    return db.prepare('SELECT achievement_id, unlocked_at FROM achievements WHERE player_id = ?').all(playerId);
  },
  addAchievement(playerId, achId) {
    const r = db.prepare('INSERT OR IGNORE INTO achievements (player_id, achievement_id, unlocked_at) VALUES (?, ?, ?)')
      .run(playerId, achId, now());
    return r.changes === 1;
  },

  // ---------- events / claims ----------
  addEvent(playerId, type, ref, xp, coins) {
    db.prepare('INSERT INTO events (player_id, type, ref, xp, coins, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(playerId, type, ref ?? null, xp, coins, now());
  },
  countEvents(playerId, type, since) {
    return db.prepare('SELECT COUNT(*) AS n FROM events WHERE player_id = ? AND type = ? AND created_at >= ?')
      .get(playerId, type, since).n;
  },
  hasClaim(playerId, key) {
    return !!db.prepare('SELECT 1 FROM claims WHERE player_id = ? AND claim_key = ?').get(playerId, key);
  },
  addClaim(playerId, key) {
    const r = db.prepare('INSERT OR IGNORE INTO claims (player_id, claim_key, created_at) VALUES (?, ?, ?)').run(playerId, key, now());
    return r.changes === 1;
  },
  countClaimsLike(playerId, prefix) {
    return db.prepare('SELECT COUNT(*) AS n FROM claims WHERE player_id = ? AND claim_key LIKE ?').get(playerId, prefix + '%').n;
  },
  recentFeed(limit = 15) {
    return db.prepare(`SELECT e.type, e.ref, e.xp, e.created_at, p.nickname, p.avatar FROM events e
                       JOIN players p ON p.id = e.player_id
                       WHERE e.type IN ('mission', 'match') ORDER BY e.id DESC LIMIT ?`).all(limit);
  },

  // ---------- leaderboard ----------
  leaderboard(type, limit = 50, since = 0) {
    if (type === 'rating') {
      return db.prepare(`SELECT id, nickname, avatar, xp, rating AS value, wins, losses FROM players
                         WHERE wins + losses + draws > 0 ORDER BY rating DESC, wins DESC LIMIT ?`).all(limit);
    }
    if (type === 'weekly') {
      return db.prepare(`SELECT p.id, p.nickname, p.avatar, p.xp, SUM(e.xp) AS value, p.wins, p.losses FROM events e
                         JOIN players p ON p.id = e.player_id WHERE e.created_at >= ?
                         GROUP BY p.id HAVING value > 0 ORDER BY value DESC LIMIT ?`).all(since, limit);
    }
    return db.prepare(`SELECT id, nickname, avatar, xp, xp AS value, wins, losses FROM players
                       ORDER BY xp DESC, created_at ASC LIMIT ?`).all(limit);
  },
  rankOf(playerId) {
    const p = this.getPlayer(playerId);
    if (!p) return null;
    return db.prepare('SELECT COUNT(*) AS n FROM players WHERE xp > ?').get(p.xp).n + 1;
  },
  countPlayers() {
    return db.prepare('SELECT COUNT(*) AS n FROM players').get().n;
  },

  // ---------- matches ----------
  saveMatch(m) {
    db.prepare('INSERT INTO matches (id, mode, rated, started_at, ended_at, result) VALUES (?, ?, ?, ?, ?, ?)')
      .run(m.id, m.mode, m.rated ? 1 : 0, m.startedAt, now(), JSON.stringify(m.result));
  },
};
