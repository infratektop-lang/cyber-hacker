// Builds the static frontend for Vercel into ./dist
//   SERVER_URL=https://your-backend.onrender.com node scripts/build-vercel.mjs
// - copies frontend/ and shared/ into dist/
// - bundles the Socket.IO browser client (dist/socket.io/socket.io.js)
// - writes SERVER_URL into dist/js/config.js
// - adds a Content-Security-Policy that only allows connections to that server
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const raw = (process.env.SERVER_URL || '').trim().replace(/\/+$/, '');
let server;
try {
  server = new URL(raw);
  if (!['https:', 'http:'].includes(server.protocol)) throw new Error();
} catch {
  console.error('\n✖ SERVER_URL is missing or invalid.');
  console.error('  Set it in Vercel → Project → Settings → Environment Variables,');
  console.error('  e.g. SERVER_URL = https://cyber-hacker-server.onrender.com\n');
  process.exit(1);
}
const origin = server.origin;
const wsOrigin = origin.replace(/^http/, 'ws');

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(path.join(root, 'frontend'), dist, { recursive: true });
fs.cpSync(path.join(root, 'shared'), path.join(dist, 'shared'), { recursive: true });
fs.mkdirSync(path.join(dist, 'socket.io'), { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules/socket.io/client-dist/socket.io.min.js'), path.join(dist, 'socket.io/socket.io.js'));

const cfgPath = path.join(dist, 'js/config.js');
const cfg = fs.readFileSync(cfgPath, 'utf8');
const replaced = cfg.replace(/export const SERVER_URL = '';/, `export const SERVER_URL = ${JSON.stringify(origin)};`);
if (replaced === cfg) { console.error('✖ Could not find SERVER_URL in frontend/js/config.js'); process.exit(1); }
fs.writeFileSync(cfgPath, replaced);

const csp = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:", `connect-src 'self' ${origin} ${wsOrigin}`,
].join('; ');
const htmlPath = path.join(dist, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8').replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
fs.writeFileSync(htmlPath, html);

console.log(`✔ Built dist/ for Vercel. Game server: ${origin}`);
