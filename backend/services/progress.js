// XP, coins, levels, tiers, daily/weekly challenges and achievements.
import { repo } from '../../database/repo.js';
import { MISSIONS } from '../../missions/index.js';
import { levelInfo, TIERS, TIER_UNLOCK_REQUIREMENT } from '../../shared/levels.js';
import { fnv1a } from '../../shared/rng.js';
import { ITEMS } from '../../shared/items.js';
import config from '../config.js';

export const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);

export function weekStart(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (x.getUTCDay() + 6) % 7; // Monday = 0
  x.setUTCDate(x.getUTCDate() - day);
  return x;
}
export const weekKey = () => todayKey(weekStart());

export function progressMap(playerId) {
  const map = {};
  for (const r of repo.getProgress(playerId)) {
    map[r.mission_id] = { stars: r.best_stars, bestScore: r.best_score, completions: r.completions, noHint: !!r.no_hint };
  }
  return map;
}

export function unlockedTiers(progress) {
  const tiers = [1];
  for (let t = 2; t <= TIERS.length; t++) {
    const done = MISSIONS.filter((m) => m.tier === t - 1 && progress[m.id]).length;
    if (done >= TIER_UNLOCK_REQUIREMENT && tiers.includes(t - 1)) tiers.push(t);
  }
  return tiers;
}

export function dailyMission(playerId, progress) {
  const tiers = unlockedTiers(progress);
  const pool = MISSIONS.filter((m) => tiers.includes(m.tier));
  const m = pool[fnv1a(todayKey() + ':' + playerId) % pool.length];
  return m.id;
}

export function inventoryMap(playerId) {
  const inv = {};
  for (const r of repo.getInventory(playerId)) inv[r.item_id] = r.qty;
  return inv;
}

export function buildMe(playerId) {
  const p = repo.getPlayer(playerId);
  const progress = progressMap(playerId);
  const lvl = levelInfo(p.xp);
  const daily = dailyMission(playerId, progress);
  const weeklyCount = repo.countEvents(playerId, 'mission', weekStart().getTime());
  return {
    player: {
      id: p.id, nickname: p.nickname, avatar: p.avatar, xp: p.xp, coins: p.coins, rating: p.rating,
      wins: p.wins, losses: p.losses, draws: p.draws, createdAt: p.created_at,
      level: lvl.level, levelXp: lvl.current, levelNext: lvl.next, rank: lvl.rank,
      globalRank: repo.rankOf(playerId),
    },
    progress,
    inventory: inventoryMap(playerId),
    achievements: repo.getAchievements(playerId).map((a) => a.achievement_id),
    unlockedTiers: unlockedTiers(progress),
    daily: { missionId: daily, done: repo.hasClaim(playerId, 'daily:' + todayKey()) },
    weekly: {
      count: weeklyCount, goal: config.weeklyGoal, claimed: repo.hasClaim(playerId, 'weekly:' + weekKey()),
      reward: config.weeklyReward,
    },
    stats: {
      missionsCompleted: Object.keys(progress).length,
      totalMissions: MISSIONS.length,
      totalStars: Object.values(progress).reduce((s, x) => s + x.stars, 0),
    },
  };
}

/** Adds rewards, returns { levelUp, newLevel } */
export function grant(playerId, xp, coins, type, ref) {
  const before = levelInfo(repo.getPlayer(playerId).xp).level;
  repo.addXpCoins(playerId, xp, coins);
  repo.addEvent(playerId, type, ref, xp, coins);
  const after = levelInfo(repo.getPlayer(playerId).xp).level;
  return { levelUp: after > before, newLevel: after };
}

/** Evaluates all achievement conditions; returns newly unlocked ids. */
export function checkAchievements(playerId, extra = {}) {
  const p = repo.getPlayer(playerId);
  const progress = progressMap(playerId);
  const done = (id) => !!progress[id];
  const cond = {
    first_blood: Object.keys(progress).length >= 1,
    perfectionist: Object.values(progress).filter((x) => x.stars >= 3).length >= 10,
    no_hints: Object.values(progress).filter((x) => x.noHint).length >= 10,
    shopaholic: Object.keys(inventoryMap(playerId)).filter((k) => ITEMS.some((i) => i.id === k)).length >= 3,
    rich: p.coins >= 1000,
    networker: p.wins + p.losses + p.draws >= 1,
    champion: p.wins >= 5,
    ctf_master: MISSIONS.filter((m) => m.type === 'ctf').every((m) => done(m.id)),
    level_10: levelInfo(p.xp).level >= 10,
    daily_grind: repo.countClaimsLike(playerId, 'daily:') >= 3,
    speed_demon: !!extra.speedDemon,
    firewall_hero: !!extra.firewallHero,
  };
  for (const t of TIERS) cond[`tier${t.id}_clear`] = MISSIONS.filter((m) => m.tier === t.id).every((m) => done(m.id));
  const unlocked = [];
  for (const [id, ok] of Object.entries(cond)) if (ok && repo.addAchievement(playerId, id)) unlocked.push(id);
  return unlocked;
}
