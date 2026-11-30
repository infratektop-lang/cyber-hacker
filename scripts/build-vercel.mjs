// Builds the static frontend for Vercel into ./dist (the API runs as the Vercel function api/index.js).
//   node scripts/build-vercel.mjs
// - copies frontend/ and shared/ into dist/
// - copies the Supabase Realtime browser client to dist/vendor/supabase.js
// - optional SERVER_URL: only when the API lives on another domain (e.g. a VPS). Leave it empty for
//   Vercel + Supabase, where the API is on the same domain.
// - adds a Content-Security-Policy meta tag
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const raw = (process.env.SERVER_URL || '').trim().replace(/\/+$/, '');
let origin = '';
if (raw) {
  try {
    const u = new URL(raw);
    if (!['https:', 'http:'].includes(u.protocol)) throw new Error();
    origin = u.origin;
  } catch {
    console.error('\n✖ SERVER_URL is invalid. Use a full URL like https://game.example.com, or remove it.\n');
    process.exit(1);
  }
}

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(path.join(root, 'frontend'), dist, { recursive: true });
fs.cpSync(path.join(root, 'shared'), path.join(dist, 'shared'), { recursive: true });
fs.mkdirSync(path.join(dist, 'vendor'), { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), path.join(dist, 'vendor/supabase.js'));

if (origin) {
  const cfgPath = path.join(dist, 'js/config.js');
  const cfg = fs.readFileSync(cfgPath, 'utf8');
  const replaced = cfg.replace(/export const SERVER_URL = '';/, `export const SERVER_URL = ${JSON.stringify(origin)};`);
  if (replaced === cfg) { console.error('✖ Could not find SERVER_URL in frontend/js/config.js'); process.exit(1); }
  fs.writeFileSync(cfgPath, replaced);
}

const connect = ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co'];
if (origin) connect.push(origin);
const csp = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:", `connect-src ${connect.join(' ')}`,
].join('; ');
const htmlPath = path.join(dist, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8').replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
fs.writeFileSync(htmlPath, html);

console.log(`✔ Built dist/ for Vercel. API: ${origin || 'same domain (/api → Vercel function)'}`);
