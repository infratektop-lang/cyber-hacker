// Express app shared by the long-running server (backend/server.js) and the Vercel function (api/index.js).
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './config.js';
import { apiRouter } from './routes/api.js';
import { mpRouter } from '../multiplayer/service.js';
import { securityHeaders, cors } from './middleware/security.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp({ serveStatic = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders);
  app.use('/api', cors(config.allowedOrigins));
  app.use(express.json({ limit: '64kb' }));

  app.use('/api/mp', mpRouter);
  app.use('/api', apiRouter);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  if (serveStatic) {
    app.use('/shared', express.static(path.join(root, 'shared')));
    // Digital Asset Links for the Play Store app (express.static skips dot-folders by default)
    app.get('/.well-known/assetlinks.json', (req, res) => res.type('application/json').sendFile(path.join(root, 'frontend/.well-known/assetlinks.json')));
    app.get('/vendor/supabase.js', (req, res) => res.sendFile(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js')));
    app.use(express.static(path.join(root, 'frontend'), { extensions: ['html'] }));
  }

  // JSON error handler (e.g. malformed JSON bodies)
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
  });
  return app;
}
