import "server-only";
import { getDb } from "@/lib/server/db";
import { ApiError } from "@/lib/server/errors";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Fixed-window rate limiter persisted in SQLite so limits survive restarts
 * and are shared between processes using the same database.
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  const db = getDb();
  const run = db.transaction((): RateLimitResult => {
    const row = db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").get(key) as
      | { count: number; reset_at: number }
      | undefined;
    if (!row || row.reset_at <= now) {
      db.prepare(
        "INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at",
      ).run(key, now + windowMs);
      return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
    }
    if (row.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((row.reset_at - now) / 1000)),
      };
    }
    db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(key);
    return { allowed: true, remaining: limit - row.count - 1, retryAfterSeconds: 0 };
  });
  const result = run.immediate();

  // Occasional cleanup of expired buckets.
  if (Math.random() < 0.01) {
    try {
      db.prepare("DELETE FROM rate_limits WHERE reset_at < ?").run(now - 24 * 60 * 60 * 1000);
    } catch {
      /* non-critical */
    }
  }
  return result;
}

/** Throws a 429 ApiError when the bucket is exhausted. */
export function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  message = "Too many attempts. Please wait a moment and try again.",
): void {
  const result = consumeRateLimit(key, limit, windowMs);
  if (!result.allowed) {
    throw new ApiError(429, "rate_limited", message, undefined, {
      "Retry-After": String(result.retryAfterSeconds),
    }, result.retryAfterSeconds);
  }
}

/** Clears a bucket (e.g. after a successful login). */
export function clearRateLimit(key: string): void {
  try {
    getDb().prepare("DELETE FROM rate_limits WHERE key = ?").run(key);
  } catch {
    /* non-critical */
  }
}

export const RATE_WINDOWS = {
  fifteenMinutes: 15 * 60 * 1000,
  hour: 60 * 60 * 1000,
} as const;
