import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

export type Db = Database.Database;

const globalForDb = globalThis as unknown as { __gestoDb?: Db };

export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || "./data/gesto.db";
  if (configured === ":memory:") return configured;
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

/** Opens a SQLite connection with the pragmas Gesto relies on. */
export function openDatabase(file: string): Db {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  if (file !== ":memory:") {
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
  }
  return db;
}

/** Returns the process-wide connection (created lazily). */
export function getDb(): Db {
  if (!globalForDb.__gestoDb) {
    const file = resolveDatabasePath();
    const db = openDatabase(file);
    if (file !== ":memory:") ensureMigrated(db);
    globalForDb.__gestoDb = db;
  }
  return globalForDb.__gestoDb;
}

/** Test helper: replace the process-wide connection. */
export function setDbForTests(db: Db | undefined): void {
  globalForDb.__gestoDb = db;
}

export function migrationsDir(): string {
  return path.resolve(process.cwd(), "migrations");
}

/**
 * Applies every not-yet-applied `migrations/*.sql` file in lexical order.
 * Returns the list of migration names that were applied by this call.
 */
export function applyMigrations(db: Db, dir: string = migrationsDir()): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL
  ) STRICT;`);
  const applied = new Set(
    (db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map(
      (r) => r.name,
    ),
  );
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const run = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
        file,
        Date.now(),
      );
    });
    run();
    newlyApplied.push(file);
  }
  return newlyApplied;
}

let migrationChecked = false;

function ensureMigrated(db: Db): void {
  if (migrationChecked) return;
  migrationChecked = true;
  const dir = migrationsDir();
  if (fs.existsSync(dir)) applyMigrations(db, dir);
}

/** True when the error is SQLite's busy/locked condition. */
export function isBusyError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? "";
  return code.startsWith("SQLITE_BUSY") || code.startsWith("SQLITE_LOCKED");
}
