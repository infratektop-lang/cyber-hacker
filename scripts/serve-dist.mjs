// Serves ./dist locally to preview the Vercel build: node scripts/serve-dist.mjs [port]
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 5300);
express().use(express.static(path.join(root, 'dist'))).listen(port, () => console.log(`dist preview on http://localhost:${port}`));
