import "server-only";
import { SESSION } from "@/lib/domain/constants";
import { DAY_MS, safeTimeZone } from "@/lib/domain/dates";
import { getDb } from "@/lib/server/db";
import type { SessionInfo, SessionUser, ThemePreference, UserPreferences } from "@/lib/types";
import { newId, randomToken, sha256Hex } from "./tokens";

export interface UserRow {
  id: string;
  email: string;
  email_verified_at: number | null;
  password_hash: string;
  display_name: string;
  avatar: string | null;
  created_at: number;
  updated_at: number;
}

export interface PrefsRow {
  user_id: string;
  theme: string;
  timezone: string;
  week_starts_on: number;
  time_format: string;
  date_format: string;
  updated_at: number;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip: string | null;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "dark",
  timezone: "UTC",
  weekStartsOn: 1,
  timeFormat: "24h",
  dateFormat: "us",
};

export function mapPreferences(row: PrefsRow | undefined): UserPreferences {
  if (!row) return { ...DEFAULT_PREFERENCES };
  return {
    theme: (["dark", "light", "system"].includes(row.theme) ? row.theme : "dark") as ThemePreference,
    timezone: safeTimeZone(row.timezone),
    weekStartsOn: row.week_starts_on === 0 ? 0 : 1,
    timeFormat: row.time_format === "12h" ? "12h" : "24h",
    dateFormat: row.date_format === "eu" || row.date_format === "iso" ? row.date_format : "us",
  };
}

export function sessionUserFromRows(user: UserRow, prefs: PrefsRow | undefined): SessionUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    avatar: user.avatar,
    emailVerified: user.email_verified_at !== null,
    createdAt: user.created_at,
    preferences: mapPreferences(prefs),
  };
}

export function getUserRowById(userId: string): UserRow | undefined {
  return getDb().prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
}

export function getUserRowByEmail(email: string): UserRow | undefined {
  return getDb().prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as
    | UserRow
    | undefined;
}

export function getPrefsRow(userId: string): PrefsRow | undefined {
  return getDb().prepare("SELECT * FROM user_preferences WHERE user_id = ?").get(userId) as
    | PrefsRow
    | undefined;
}

export function getPreferences(userId: string): UserPreferences {
  return mapPreferences(getPrefsRow(userId));
}

export function getSessionUserById(userId: string): SessionUser | null {
  const row = getUserRowById(userId);
  if (!row) return null;
  return sessionUserFromRows(row, getPrefsRow(userId));
}

// ── Cookie helpers ───────────────────────────────────────────────────────────

export function isCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === "0") return false;
  if (process.env.COOKIE_SECURE === "1") return true;
  return process.env.NODE_ENV === "production";
}

export function sessionCookieOptions(expiresAt: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isCookieSecure(),
    path: "/",
    expires: new Date(expiresAt),
  };
}

// ── Session lifecycle ────────────────────────────────────────────────────────

const MAX_ACTIVE_SESSIONS = 20;

export function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
  now: number = Date.now(),
): { token: string; sessionId: string; expiresAt: number } {
  const db = getDb();
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const sessionId = newId();
  const expiresAt = now + SESSION.rollingDays * DAY_MS;
  const run = db.transaction(() => {
    // Housekeeping: drop long-expired or long-revoked sessions.
    db.prepare("DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)").run(
      now - 7 * DAY_MS,
      now - 7 * DAY_MS,
    );
    // Cap active sessions per user: revoke the oldest beyond the cap.
    const active = db
      .prepare("SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC")
      .all(userId, now) as { id: string }[];
    if (active.length >= MAX_ACTIVE_SESSIONS) {
      const toRevoke = active.slice(MAX_ACTIVE_SESSIONS - 1);
      for (const s of toRevoke) {
        db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(now, s.id);
      }
    }
    db.prepare(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, created_at, last_seen_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(
      sessionId,
      userId,
      tokenHash,
      meta.userAgent ? meta.userAgent.slice(0, 200) : null,
      meta.ip ? meta.ip.slice(0, 64) : null,
      now,
      now,
      expiresAt,
    );
  });
  run.immediate();
  return { token, sessionId, expiresAt };
}

export interface ValidatedSession {
  user: SessionUser;
  sessionId: string;
  tokenHash: string;
  expiresAt: number;
  renewed: boolean;
}

/**
 * Validates a raw session token against the database.
 * Enforces: revocation, rolling expiry, and the absolute session lifetime.
 * Renews the rolling expiry when less than 15 days remain.
 */
export function validateSessionToken(token: string, now: number = Date.now()): ValidatedSession | null {
  if (!token || token.length < 20 || token.length > 200) return null;
  const db = getDb();
  const tokenHash = sha256Hex(token);
  const session = db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(tokenHash) as
    | SessionRow
    | undefined;
  if (!session) return null;
  if (session.revoked_at !== null) return null;

  const absoluteLimit = session.created_at + SESSION.absoluteDays * DAY_MS;
  const effectiveExpiry = Math.min(session.expires_at, absoluteLimit);
  if (effectiveExpiry <= now) return null;

  const user = getUserRowById(session.user_id);
  if (!user) return null;

  let expiresAt = session.expires_at;
  let renewed = false;
  if (session.expires_at - now < SESSION.renewWhenRemainingMs) {
    const next = Math.min(now + SESSION.rollingDays * DAY_MS, absoluteLimit);
    if (next > session.expires_at) {
      db.prepare("UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?").run(next, now, session.id);
      expiresAt = next;
      renewed = true;
    }
  }
  if (now - session.last_seen_at > 5 * 60 * 1000) {
    db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now, session.id);
  }

  return {
    user: sessionUserFromRows(user, getPrefsRow(user.id)),
    sessionId: session.id,
    tokenHash,
    expiresAt,
    renewed,
  };
}

export function revokeSessionByToken(token: string, now: number = Date.now()): void {
  getDb()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
    .run(now, sha256Hex(token));
}

export function revokeSessionById(userId: string, sessionId: string, now: number = Date.now()): boolean {
  const res = getDb()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .run(now, sessionId, userId);
  return res.changes > 0;
}

export function revokeOtherSessions(userId: string, keepSessionId: string, now: number = Date.now()): number {
  const res = getDb()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL")
    .run(now, userId, keepSessionId);
  return res.changes;
}

export function revokeAllSessions(userId: string, now: number = Date.now()): number {
  const res = getDb()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
    .run(now, userId);
  return res.changes;
}

export function listActiveSessions(userId: string, currentTokenHash: string, now: number = Date.now()): SessionInfo[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`,
    )
    .all(userId, now) as SessionRow[];
  return rows
    .filter((r) => r.created_at + SESSION.absoluteDays * DAY_MS > now)
    .map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at,
      expiresAt: Math.min(r.expires_at, r.created_at + SESSION.absoluteDays * DAY_MS),
      userAgent: r.user_agent,
      ip: r.ip,
      current: r.token_hash === currentTokenHash,
    }));
}
