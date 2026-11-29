// SQLite connection using Node's built-in node:sqlite (no native build step on Windows).
// All SQL lives in database/repo.js so the storage engine can be swapped for PostgreSQL later.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DB_DIR || path.join(here, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const file = process.env.DB_FILE || path.join(dataDir, 'cyberhacker.db');
export const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL;');
db.exec(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
