function parseTrustProxy(v) {
  if (!v) return process.env.VERCEL ? 1 : 'loopback'; // Vercel's edge adds exactly one X-Forwarded-For hop
  if (v === 'true') return true;
  if (v === 'false') return false;
  return /^\d+$/.test(v) ? Number(v) : v;
}

export default {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  // Frontend origins allowed to call the API / socket from another domain (e.g. your Vercel URL).
  // Comma separated. Example: https://cyber-hacker.vercel.app,https://cyber-hacker-git-main.vercel.app
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  // Set TRUST_PROXY=1 when running behind a hosting proxy (Render, Railway...) so rate limits see real client IPs.
  // Accepts a hop count (1, 2), true/false, or an Express trust-proxy string.
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  // Sites allowed to embed the game in an iframe (e.g. https://huggingface.co). Empty = nobody.
  frameAncestors: (process.env.FRAME_ANCESTORS || '').split(/[ ,]+/).filter((s) => /^https:\/\/[\w.-]+$/.test(s)),
  timeGraceSeconds: 10,
  sessionTtlMs: 1000 * 60 * 60 * 6,
  weeklyGoal: 10,
  weeklyReward: { xp: 500, coins: 250 },
  dailyBonusCoins: 50,
};
