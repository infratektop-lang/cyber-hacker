// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json).
// Static files (frontend/) are served by Vercel's CDN from dist/, built by scripts/build-vercel.mjs.
import { createApp } from '../backend/app.js';

export default createApp({ serveStatic: false });
