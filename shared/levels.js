// Player level curve, ranks and difficulty tiers (shared by client + server).

export const TIERS = [
  { id: 1, name: 'Beginner', color: '#00ff9c', xp: 60, coins: 30 },
  { id: 2, name: 'Novice', color: '#00e5ff', xp: 100, coins: 50 },
  { id: 3, name: 'Intermediate', color: '#3d8bff', xp: 160, coins: 80 },
  { id: 4, name: 'Advanced', color: '#b45cff', xp: 240, coins: 120 },
  { id: 5, name: 'Expert', color: '#ff3d6e', xp: 350, coins: 180 },
];

// Missions of the previous tier that must be completed to unlock the next tier.
export const TIER_UNLOCK_REQUIREMENT = 5;

export const xpForNext = (level) => 100 + (level - 1) * 80;

const RANKS = [
  [1, 'Script Kiddie'],
  [3, 'Packet Sniffer'],
  [5, 'Code Breaker'],
  [8, 'Exploit Analyst'],
  [12, 'Threat Hunter'],
  [16, 'Cyber Ninja'],
  [21, 'Elite Hacker'],
  [30, 'Ghost in the Wire'],
];

export function rankTitle(level) {
  let title = RANKS[0][1];
  for (const [min, name] of RANKS) if (level >= min) title = name;
  return title;
}

export function levelInfo(totalXp) {
  let level = 1;
  let rem = Math.max(0, totalXp | 0);
  while (rem >= xpForNext(level)) {
    rem -= xpForNext(level);
    level++;
  }
  return { level, current: rem, next: xpForNext(level), rank: rankTitle(level) };
}
