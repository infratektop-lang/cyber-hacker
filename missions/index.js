// Mission registry (SERVER ONLY). Answers and hints never leave the server unless earned.
import { TIERS } from '../shared/levels.js';
import tier1 from './tier1.js';
import tier2 from './tier2.js';
import tier3 from './tier3.js';
import tier4 from './tier4.js';
import tier5 from './tier5.js';

export const MISSIONS = [...tier1, ...tier2, ...tier3, ...tier4, ...tier5].map((m) => {
  const tier = TIERS[m.tier - 1];
  return { minTime: 5, ...m, reward: m.reward || { xp: tier.xp, coins: tier.coins } };
});

const byId = new Map(MISSIONS.map((m) => [m.id, m]));
export const getMission = (id) => byId.get(id);

/** Public metadata only (no payload, no answers, no hints). */
export function publicMission(m) {
  return {
    id: m.id, tier: m.tier, type: m.type, title: m.title, briefing: m.briefing, objectives: m.objectives,
    timeLimit: m.timeLimit, reward: m.reward, hintCount: m.hints.length,
    category: m.payload?.category || null,
  };
}

export const publicList = () => MISSIONS.map(publicMission);
