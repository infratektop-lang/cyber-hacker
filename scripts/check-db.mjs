// Checks a DATABASE_URL from this PC, without printing the password.
//   $env:DATABASE_URL = "postgresql://..."; node scripts/check-db.mjs
// On success the game tables are created in the database (same as the first server start).
const url = process.env.DATABASE_URL;
if (!url) {
  console.log('Set DATABASE_URL first, e.g.:  $env:DATABASE_URL = "postgresql://..."');
  process.exit(1);
}

let shown = url;
try {
  const u = new URL(url);
  if (u.password) u.password = '***';
  shown = u.toString();
  console.log('Checking:', shown);
  const problems = [];
  if (!/^postgres(ql)?:$/.test(u.protocol)) problems.push('must start with postgresql://');
  if (!/^postgres\.[a-z0-9]+$/.test(decodeURIComponent(u.username))) problems.push('user should be postgres.<project-ref> (Transaction pooler)');
  if (!u.hostname.endsWith('.pooler.supabase.com')) problems.push('host should end with .pooler.supabase.com (Shared pooler)');
  if (u.port !== '6543') problems.push('port should be 6543 (Transaction pooler)');
  if (/[[\]\s]/.test(decodeURIComponent(u.password || ''))) problems.push('password still contains [ ] or spaces');
  for (const p of problems) console.log('  ! ' + p);
} catch {
  console.log('  ! Not a valid URL. Special characters in the password (@ : / # ?) must be URL-encoded (@ -> %40).');
  process.exit(1);
}

const { query, close } = await import('../database/db.js');
try {
  const r = await query('SELECT COUNT(*)::int AS n FROM players');
  console.log(`\n✔ Connected. Database OK (${r[0].n} players). Paste this exact DATABASE_URL into Vercel, then Redeploy.`);
} catch (err) {
  const tips = {
    '28P01': 'Wrong password. Reset it in Supabase (Project Settings → Database), wait 2-5 minutes, try again.',
    ENOTFOUND: 'Host not found. Copy the Transaction pooler URI again.',
    XX000: 'Wrong user/project. Copy the Transaction pooler URI again.',
  };
  console.log(`\n✖ Failed: ${err.code || err.name}. ${tips[err.code] || 'See the code above.'}`);
} finally {
  await close().catch(() => {});
}
