// CYBER HACKER - long-running server for a PC or VPS (`npm start`).
// On Vercel the same app runs as a serverless function instead (api/index.js).
import http from 'node:http';
import os from 'node:os';
import config from './config.js';
import { createApp } from './app.js';
import { init, usingPostgresUrl } from '../database/db.js';

await init();
const server = http.createServer(createApp());

server.listen(config.port, config.host, () => {
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${config.port}`);
  console.log('\n  ██████ CYBER HACKER :: Enter the Digital Underground');
  console.log(`  Database: ${usingPostgresUrl() ? 'PostgreSQL (DATABASE_URL)' : 'embedded PGlite (database/data/pgdata)'}`);
  console.log(`  Local:   http://localhost:${config.port}`);
  for (const u of lan) console.log(`  Network: ${u}   (open on your phone, same Wi-Fi)`);
  console.log('  All hosts, IPs and attacks in this game are simulated.\n');
});
