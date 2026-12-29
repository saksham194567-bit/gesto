#!/usr/bin/env node
// Applies pending SQL migrations to the configured SQLite database.
// Usage: node scripts/migrate.mjs
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import Database from "better-sqlite3";

for (const f of [".env.local", ".env"]) {
  const p = path.resolve(process.cwd(), f);
  if (fs.existsSync(p) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(p);
    } catch {
      /* ignore malformed env files here; Next.js reports them */
    }
  }
}

const configured = process.env.DATABASE_PATH?.trim() || "./data/gesto.db";
const file =
  configured === ":memory:" ? configured : path.resolve(process.cwd(), configured);

if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });

const db = new Database(file);
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
if (file !== ":memory:") db.pragma("journal_mode = WAL");

db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
) STRICT;`);

const dir = path.resolve(process.cwd(), "migrations");
const applied = new Set(
  db.prepare("SELECT name FROM schema_migrations").all().map((r) => r.name),
);
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

const pending = files.filter((f) => !applied.has(f));
if (pending.length === 0) {
  console.log(`Database is up to date (${files.length} migration(s) applied).`);
} else {
  for (const name of pending) {
    const sql = fs.readFileSync(path.join(dir, name), "utf8");
    const run = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
        name,
        Date.now(),
      );
    });
    run();
    console.log(`Applied migration ${name}`);
  }
}
db.close();
