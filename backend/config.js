export default {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  // Frontend origins allowed to call the API / socket from another domain (e.g. your Vercel URL).
  // Comma separated. Example: https://cyber-hacker.vercel.app,https://cyber-hacker-git-main.vercel.app
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  // Set TRUST_PROXY=1 when running behind a hosting proxy (Render, Railway...) so rate limits see real client IPs.
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : 'loopback',
  timeGraceSeconds: 10,
  sessionTtlMs: 1000 * 60 * 60 * 6,
  weeklyGoal: 10,
  weeklyReward: { xp: 500, coins: 250 },
  dailyBonusCoins: 50,
};
