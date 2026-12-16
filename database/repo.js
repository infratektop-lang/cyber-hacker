// Data-access layer. Every query is parameterised (no string concatenation of user input).
import { query, one, tx } from './db.js';

const now = () => Date.now();
const RESULT_COL = { win: 'wins', loss: 'losses', draw: 'draws' };

export const repo = {
  tx,

  // ---------- players ----------
  async createPlayer({ id, tokenHash, nickname, avatar }) {
    await query(`INSERT INTO players (id, token_hash, nickname, avatar, created_at, last_seen)
                 VALUES ($1, $2, $3, $4, $5, $5)`, [id, tokenHash, nickname, avatar, now()]);
  },
  getPlayer(id) {
    return one('SELECT * FROM players WHERE id = $1', [id]);
  },
  async touchPlayer(id) {
    await query('UPDATE players SET last_seen = $1 WHERE id = $2', [now(), id]);
  },
  async updateProfile(id, { nickname, avatar }) {
    if (nickname) await query('UPDATE players SET nickname = $1 WHERE id = $2', [nickname, id]);
    if (avatar) await query('UPDATE players SET avatar = $1 WHERE id = $2', [avatar, id]);
  },
  async addXpCoins(id, xp, coins) {
    await query('UPDATE players SET xp = xp + $1, coins = coins + $2 WHERE id = $3', [xp, coins, id]);
  },
  async spendCoins(id, amount) {
    const rows = await query('UPDATE players SET coins = coins - $1 WHERE id = $2 AND coins >= $1 RETURNING id', [amount, id]);
    return rows.length === 1;
  },
  async applyMatchResult(id, ratingDelta, result) {
    const col = RESULT_COL[result] || 'draws';
    await query(`UPDATE players SET rating = GREATEST(100, rating + $1), ${col} = ${col} + 1 WHERE id = $2`, [ratingDelta, id]);
  },
  resetPlayer(id) {
    return tx(async () => {
      await query('UPDATE players SET xp = 0, coins = 100 WHERE id = $1', [id]);
      for (const t of ['mission_progress', 'mission_sessions', 'inventory', 'achievements', 'claims']) {
        await query(`DELETE FROM ${t} WHERE player_id = $1`, [id]);
      }
      await query("DELETE FROM events WHERE player_id = $1 AND type <> 'match'", [id]);
    });
  },

  /** Permanently deletes a player and everything linked to their id (Google Play account-deletion requirement). */
  deletePlayer(id) {
    return tx(async () => {
      for (const t of ['mission_progress', 'mission_sessions', 'inventory', 'achievements', 'claims', 'events', 'mp_presence', 'mp_queue']) {
        await query(`DELETE FROM ${t} WHERE player_id = $1`, [id]);
      }
      await query('DELETE FROM mp_invites WHERE from_id = $1 OR to_id = $1', [id]);
      await query('DELETE FROM players WHERE id = $1', [id]);
    });
  },

  // ---------- missions ----------
  getProgress(playerId) {
    return query('SELECT * FROM mission_progress WHERE player_id = $1', [playerId]);
  },
  getMissionProgress(playerId, missionId) {
    return one('SELECT * FROM mission_progress WHERE player_id = $1 AND mission_id = $2', [playerId, missionId]);
  },
  /** Returns true when this is the first clear. */
  async upsertProgress(playerId, missionId, stars, score, noHint) {
    const rows = await query(`
      INSERT INTO mission_progress (player_id, mission_id, best_stars, best_score, completions, no_hint, first_at)
      VALUES ($1, $2, $3, $4, 1, $5, $6)
      ON CONFLICT (player_id, mission_id) DO UPDATE SET
        best_stars = GREATEST(mission_progress.best_stars, EXCLUDED.best_stars),
        best_score = GREATEST(mission_progress.best_score, EXCLUDED.best_score),
        completions = mission_progress.completions + 1,
        no_hint = GREATEST(mission_progress.no_hint, EXCLUDED.no_hint)
      RETURNING completions`, [playerId, missionId, stars, score, noHint ? 1 : 0, now()]);
    return rows[0].completions === 1;
  },
  async createSession(s) {
    await query('INSERT INTO mission_sessions (id, player_id, mission_id, started_at, seed) VALUES ($1, $2, $3, $4, $5)',
      [s.id, s.playerId, s.missionId, now(), s.seed]);
  },
  getSession(id) {
    if (typeof id !== 'string' || id.length > 64) return null;
    return one('SELECT * FROM mission_sessions WHERE id = $1', [id]);
  },
  async updateSession(id, fields) {
    const keys = Object.keys(fields).filter((k) => ['hints_used', 'attempts', 'done'].includes(k));
    for (const k of keys) await query(`UPDATE mission_sessions SET ${k} = $1 WHERE id = $2`, [fields[k], id]);
  },
  /** Atomically marks a session finished. Returns false if another request already closed it. */
  async closeSession(id, attempts) {
    const rows = await query('UPDATE mission_sessions SET done = 1, attempts = $1 WHERE id = $2 AND done = 0 RETURNING id', [attempts, id]);
    return rows.length === 1;
  },
  async cleanupSessions(olderThanMs) {
    await query('DELETE FROM mission_sessions WHERE started_at < $1', [now() - olderThanMs]);
  },

  // ---------- inventory / achievements ----------
  getInventory(playerId) {
    return query('SELECT item_id, qty FROM inventory WHERE player_id = $1', [playerId]);
  },
  async hasItem(playerId, itemId) {
    return !!(await one('SELECT 1 AS x FROM inventory WHERE player_id = $1 AND item_id = $2', [playerId, itemId]));
  },
  async addItem(playerId, itemId) {
    await query(`INSERT INTO inventory (player_id, item_id, qty) VALUES ($1, $2, 1)
                 ON CONFLICT (player_id, item_id) DO UPDATE SET qty = inventory.qty + 1`, [playerId, itemId]);
  },
  /** Inserts an item the player does not own yet. Returns false if it already exists. */
  async addItemOnce(playerId, itemId) {
    const rows = await query(`INSERT INTO inventory (player_id, item_id, qty) VALUES ($1, $2, 1)
                              ON CONFLICT DO NOTHING RETURNING item_id`, [playerId, itemId]);
    return rows.length === 1;
  },
  getAchievements(playerId) {
    return query('SELECT achievement_id, unlocked_at FROM achievements WHERE player_id = $1', [playerId]);
  },
  async addAchievement(playerId, achId) {
    const rows = await query(`INSERT INTO achievements (player_id, achievement_id, unlocked_at) VALUES ($1, $2, $3)
                              ON CONFLICT DO NOTHING RETURNING achievement_id`, [playerId, achId, now()]);
    return rows.length === 1;
  },

  // ---------- events / claims ----------
  async addEvent(playerId, type, ref, xp, coins) {
    await query('INSERT INTO events (player_id, type, ref, xp, coins, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [playerId, type, ref ?? null, xp, coins, now()]);
  },
  async countEvents(playerId, type, since) {
    return (await one('SELECT COUNT(*)::int AS n FROM events WHERE player_id = $1 AND type = $2 AND created_at >= $3',
      [playerId, type, since])).n;
  },
  async hasClaim(playerId, key) {
    return !!(await one('SELECT 1 AS x FROM claims WHERE player_id = $1 AND claim_key = $2', [playerId, key]));
  },
  async addClaim(playerId, key) {
    const rows = await query(`INSERT INTO claims (player_id, claim_key, created_at) VALUES ($1, $2, $3)
                              ON CONFLICT DO NOTHING RETURNING claim_key`, [playerId, key, now()]);
    return rows.length === 1;
  },
  async countClaimsLike(playerId, prefix) {
    return (await one('SELECT COUNT(*)::int AS n FROM claims WHERE player_id = $1 AND claim_key LIKE $2',
      [playerId, prefix + '%'])).n;
  },
  recentFeed(limit = 15) {
    return query(`SELECT e.type, e.ref, e.xp, e.created_at, p.nickname, p.avatar FROM events e
                  JOIN players p ON p.id = e.player_id
                  WHERE e.type IN ('mission', 'match') ORDER BY e.id DESC LIMIT $1`, [limit]);
  },

  // ---------- leaderboard ----------
  leaderboard(type, limit = 50, since = 0) {
    if (type === 'rating') {
      return query(`SELECT id, nickname, avatar, xp, rating AS value, wins, losses FROM players
                    WHERE wins + losses + draws > 0 ORDER BY rating DESC, wins DESC LIMIT $1`, [limit]);
    }
    if (type === 'weekly') {
      return query(`SELECT p.id, p.nickname, p.avatar, p.xp, SUM(e.xp)::int AS value, p.wins, p.losses FROM events e
                    JOIN players p ON p.id = e.player_id WHERE e.created_at >= $1
                    GROUP BY p.id HAVING SUM(e.xp) > 0 ORDER BY value DESC LIMIT $2`, [since, limit]);
    }
    return query(`SELECT id, nickname, avatar, xp, xp AS value, wins, losses FROM players
                  ORDER BY xp DESC, created_at ASC LIMIT $1`, [limit]);
  },
  async rankOf(playerId) {
    const r = await one('SELECT (SELECT COUNT(*)::int FROM players o WHERE o.xp > p.xp) + 1 AS n FROM players p WHERE p.id = $1', [playerId]);
    return r ? r.n : null;
  },
  async countPlayers() {
    return (await one('SELECT COUNT(*)::int AS n FROM players')).n;
  },

  // ---------- matches ----------
  async saveMatch(m) {
    await query('INSERT INTO matches (id, mode, rated, started_at, ended_at, result) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING',
      [m.id, m.mode, m.rated ? 1 : 0, m.startedAt, now(), JSON.stringify(m.result)]);
  },
};
