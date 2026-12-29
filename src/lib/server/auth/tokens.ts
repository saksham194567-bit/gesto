import "server-only";
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { getDb } from "@/lib/server/db";

export function newId(): string {
  return randomUUID();
}

/** URL-safe random token (default 256 bits of entropy). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** 6-digit numeric one-time code, zero-padded. */
export function randomOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Constant-time string comparison (hashes first so lengths are equal). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export type AuthTokenPurpose = "verify_email" | "password_reset";

interface AuthTokenRow {
  id: string;
  user_id: string;
  purpose: AuthTokenPurpose;
  token_hash: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
  consumed_at: number | null;
  created_at: number;
}

export const MAX_CODE_ATTEMPTS = 5;

/**
 * Creates a fresh verification/reset token + 6-digit code, invalidating any
 * previous outstanding tokens of the same purpose for that user.
 * Only hashes are persisted. The code is bound to the token's hash.
 */
export function issueAuthToken(
  userId: string,
  purpose: AuthTokenPurpose,
  ttlMs: number,
  now: number = Date.now(),
): { token: string; code: string; expiresAt: number } {
  const db = getDb();
  const token = randomToken(32);
  const code = randomOtp();
  const tokenHash = sha256Hex(token);
  const codeHash = sha256Hex(`${tokenHash}:${code}`);
  const expiresAt = now + ttlMs;
  const run = db.transaction(() => {
    db.prepare(
      "UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL",
    ).run(now, userId, purpose);
    db.prepare(
      `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, code_hash, expires_at, attempts, consumed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
    ).run(newId(), userId, purpose, tokenHash, codeHash, expiresAt, now);
    // Opportunistic cleanup of stale rows.
    db.prepare("DELETE FROM auth_tokens WHERE expires_at < ?").run(now - 24 * 60 * 60 * 1000);
  });
  run();
  return { token, code, expiresAt };
}

export type TokenCheckResult =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; reason: "invalid" | "expired" | "too_many_attempts" };

function checkTokenRow(row: AuthTokenRow | undefined, now: number): TokenCheckResult {
  if (!row || row.consumed_at !== null) return { ok: false, reason: "invalid" };
  if (row.expires_at <= now) return { ok: false, reason: "expired" };
  return { ok: true, userId: row.user_id, tokenId: row.id };
}

/** Validates a link token. Does NOT consume it (call consumeToken afterwards). */
export function verifyLinkToken(
  token: string,
  purpose: AuthTokenPurpose,
  now: number = Date.now(),
): TokenCheckResult {
  const row = getDb()
    .prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = ?")
    .get(sha256Hex(token), purpose) as AuthTokenRow | undefined;
  return checkTokenRow(row, now);
}

/** Validates a 6-digit code for a user, counting failed attempts. */
export function verifyCode(
  userId: string,
  purpose: AuthTokenPurpose,
  code: string,
  now: number = Date.now(),
): TokenCheckResult {
  const db = getDb();
  // Look at the most recent token regardless of consumption so a locked-out
  // code reports "too many attempts" instead of a misleading "wrong code".
  const row = db
    .prepare(
      `SELECT * FROM auth_tokens WHERE user_id = ? AND purpose = ?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(userId, purpose) as AuthTokenRow | undefined;
  if (!row) return { ok: false, reason: "invalid" };
  if (row.attempts >= MAX_CODE_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };
  if (row.consumed_at !== null) return { ok: false, reason: "invalid" };
  if (row.expires_at <= now) return { ok: false, reason: "expired" };
  const candidate = sha256Hex(`${row.token_hash}:${code}`);
  const matches = timingSafeEqual(Buffer.from(candidate, "utf8"), Buffer.from(row.code_hash, "utf8"));
  if (!matches) {
    const attempts = row.attempts + 1;
    db.prepare("UPDATE auth_tokens SET attempts = ?, consumed_at = CASE WHEN ? >= ? THEN ? ELSE consumed_at END WHERE id = ?").run(
      attempts,
      attempts,
      MAX_CODE_ATTEMPTS,
      now,
      row.id,
    );
    return {
      ok: false,
      reason: attempts >= MAX_CODE_ATTEMPTS ? "too_many_attempts" : "invalid",
    };
  }
  return { ok: true, userId: row.user_id, tokenId: row.id };
}

/** Atomically marks a token as consumed (single use). */
export function consumeToken(tokenId: string, now: number = Date.now()): boolean {
  const res = getDb()
    .prepare("UPDATE auth_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL")
    .run(now, tokenId);
  return res.changes === 1;
}
