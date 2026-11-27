import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedDefaultSettings } from './repos/settings';
import { seedDefaultAppRules } from './repos/appRules';

export type SqliteDb = DatabaseSync;

export function runInTransaction<T>(db: SqliteDb, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getDataDir(): string {
  return path.join(os.homedir(), 'Library', 'Application Support', 'typenflow');
}

export function openDatabase(dbPath?: string): SqliteDb {
  const targetPath = dbPath ?? path.join(getDataDir(), 'typenflow.db');
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  runMigrations(db);
  seedDefaultSettings(db);
  seedDefaultAppRules(db);

  return db;
}

function resolveMigrationsDir(): string {
  const candidates = [
    path.join(__dirname, 'db', 'migrations'),
    path.join(__dirname, 'migrations'),
    path.resolve(process.cwd(), 'src/main/db/migrations'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(`Migrations directory not found. Checked: ${candidates.join(', ')}`);
}

export function runMigrations(db: SqliteDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT name FROM migrations').all() as Array<{ name: string }>).map((r) => r.name)
  );

  const migDir = resolveMigrationsDir();
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const insertMig = db.prepare('INSERT INTO migrations (name, applied_at) VALUES (?, ?)');

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    runInTransaction(db, () => {
      db.exec(sql);
      insertMig.run(file, Date.now());
    });
  }
}
