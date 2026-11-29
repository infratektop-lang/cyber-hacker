// CYBER HACKER - main server (Express + Socket.IO)
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import config from './config.js';
import { apiRouter } from './routes/api.js';
import { securityHeaders, cors } from './middleware/security.js';
import { initMultiplayer } from '../multiplayer/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(securityHeaders);
app.use('/api', cors(config.allowedOrigins));
app.use(express.json({ limit: '64kb' }));

app.use('/api', apiRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use(express.static(path.join(root, 'frontend'), { extensions: ['html'] }));

// JSON error handler (e.g. malformed JSON bodies)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 100_000,
  cors: { origin: config.allowedOrigins.length ? config.allowedOrigins : false },
  // Reject WebSocket handshakes from websites that are not ours (same origin or the allow-list).
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const ok = !origin || config.allowedOrigins.includes(origin) || origin === `http://${host}` || origin === `https://${host}`;
    cb(null, ok);
  },
});
initMultiplayer(io);

server.listen(config.port, config.host, () => {
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${config.port}`);
  console.log('\n  ██████ CYBER HACKER :: Enter the Digital Underground');
  console.log(`  Local:   http://localhost:${config.port}`);
  for (const u of lan) console.log(`  Network: ${u}   (open on your phone, same Wi-Fi)`);
  console.log('  All hosts, IPs and attacks in this game are simulated.\n');
});
