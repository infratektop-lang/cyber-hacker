// PostgreSQL access.
// - DATABASE_URL set (Supabase / any Postgres): uses the `postgres` driver.
// - otherwise: embedded PGlite (real Postgres compiled to WebAssembly) stored in database/data/pgdata,
//   so `npm start` still works on a PC or VPS with no database server installed.
// All SQL lives in database/repo.js and multiplayer/store.js, always parameterised ($1, $2...).
import path from 'node:path';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { SCHEMA, LOCKDOWN } from './schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const txStore = new AsyncLocalStorage();
let driver = null;   // { query(text, params) -> rows, begin(fn(queryFn)) }
let ready = null;

async function connect() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import('postgres');
    const sql = postgres(url, {
      prepare: false,          // required by Supabase's transaction pooler (port 6543)
      max: Number(process.env.DB_POOL_MAX) || 3,
      max_pipeline: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      query_timeout: 20,
      onnotice: () => {},
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : 'require',
    });
    driver = {
      query: (text, params = []) => sql.unsafe(text, params),
      begin: (fn) => sql.begin((tx) => fn((text, params = []) => tx.unsafe(text, params))),
      exec: (text) => sql.unsafe(text),
      close: () => sql.end({ timeout: 2 }),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.DB_DIR || path.join(here, 'data');
    fs.mkdirSync(dir, { recursive: true });
    const pg = await PGlite.create(path.join(dir, 'pgdata'));
    driver = {
      query: async (text, params = []) => (await pg.query(text, params)).rows,
      begin: (fn) => pg.transaction((tx) => fn(async (text, params = []) => (await tx.query(text, params)).rows)),
      exec: (text) => pg.exec(text),
      close: () => pg.close(),
    };
  }
  // Create tables once per process. The advisory lock stops two cold starts racing on CREATE TABLE.
  await driver.begin(async (q) => {
    await q('SELECT pg_advisory_xact_lock(7311)');
    for (const stmt of splitSql(SCHEMA + LOCKDOWN)) await q(stmt);
  });
}

// Split on semicolons that end a line, keeping DO $$ ... $$ blocks whole.
function splitSql(text) {
  const out = [];
  let buf = '';
  let inDollar = false;
  for (const line of text.split('\n')) {
    if (/^\s*--/.test(line)) continue;
    buf += line + '\n';
    if ((line.match(/\$\$/g) || []).length % 2 === 1) inDollar = !inDollar;
    if (!inDollar && /;\s*$/.test(line)) { out.push(buf.trim()); buf = ''; }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export function init() {
  if (!ready) ready = connect().catch((err) => { ready = null; throw err; });
  return ready;
}

/** Runs a query on the current transaction if inside db.tx(), otherwise on the pool. Returns rows. */
export async function query(text, params) {
  const inTx = txStore.getStore();
  if (inTx) return inTx(text, params);
  await init();
  return driver.query(text, params);
}

export async function one(text, params) {
  return (await query(text, params))[0];
}

/** Runs fn inside a transaction. Nested calls reuse the outer transaction. */
export async function tx(fn) {
  if (txStore.getStore()) return fn();
  await init();
  return driver.begin((q) => txStore.run(q, fn));
}

export async function close() {
  if (driver) await driver.close();
  driver = null;
  ready = null;
}

export const usingPostgresUrl = () => !!process.env.DATABASE_URL;
