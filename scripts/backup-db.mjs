import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

function resolveConfigured(value, fallback) {
  const configured = (value || fallback).trim();
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

const databasePath = resolveConfigured(process.env.DATABASE_PATH, "./data/gesto.db");
const backupDir = resolveConfigured(process.env.GESTO_BACKUP_DIR, "./backups");

if (!fs.existsSync(databasePath)) {
  throw new Error(`Database does not exist: ${databasePath}`);
}

fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = path.join(backupDir, `gesto-${stamp}.db`);

const db = new Database(databasePath, { readonly: true, fileMustExist: true });
try {
  db.pragma("query_only = ON");
  await db.backup(backupPath);
  const bytes = fs.statSync(backupPath).size;
  fs.chmodSync(backupPath, 0o600);
  console.log(`Backup created: ${backupPath} (${bytes} bytes)`);
} finally {
  db.close();
}
