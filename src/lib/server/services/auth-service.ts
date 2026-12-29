import "server-only";
import {
  RESEND_COOLDOWN_MS,
  RESET_TOKEN_TTL_MS,
  VERIFY_TOKEN_TTL_MS,
} from "@/lib/domain/constants";
import { getDb } from "@/lib/server/db";
import { ApiError, badRequest, conflict, serviceUnavailable,
  unauthenticated,
} from "@/lib/server/errors";
import { hashPassword, verifyPassword, burnPasswordTime } from "@/lib/server/auth/password";
import {
  clearRateLimit,
  consumeRateLimit,
  enforceRateLimit,
  RATE_WINDOWS,
} from "@/lib/server/auth/rate-limit";
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
  emailTransportReady,
  resolveEmailTransport,
  sendEmail,
} from "@/lib/server/auth/email";
import {
  createSession,
  getPrefsRow,
  getSessionUserById,
  getUserRowByEmail,
  getUserRowById,
  mapPreferences,
  revokeAllSessions,
  revokeOtherSessions,
  sessionUserFromRows,
  type PrefsRow,
  type UserRow,
} from "@/lib/server/auth/session";
import {
  consumeToken,
  issueAuthToken,
  newId,
  verifyCode,
  verifyLinkToken,
  type AuthTokenPurpose,
} from "@/lib/server/auth/tokens";
import type { SessionUser, ThemePreference, UserPreferences } from "@/lib/types";
import type { z } from "zod";
import type {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from "@/lib/validation/schemas";

export interface RequestMeta {
  ip: string;
  userAgent: string | null;
}

export interface SessionBundle {
  token: string;
  expiresAt: number;
}

export interface DevDelivery {
  code: string;
  link: string;
}

function devInfo(code: string, link: string): DevDelivery | undefined {
  return resolveEmailTransport() === "console" ? { code, link } : undefined;
}

function requireEmailReady(): void {
  if (!emailTransportReady()) {
    throw serviceUnavailable(
      "Email delivery isn't configured on this server, so account verification is unavailable right now. Ask the administrator to configure EMAIL_TRANSPORT.",
      "email_not_configured",
    );
  }
}

// ── Registration ─────────────────────────────────────────────────────────────

export async function registerUser(
  input: z.infer<typeof registerSchema>,
  meta: RequestMeta,
): Promise<{ user: SessionUser; session: SessionBundle; dev?: DevDelivery; emailSent: boolean }> {
  requireEmailReady();
  enforceRateLimit(`register:ip:${meta.ip}`, 5, RATE_WINDOWS.hour, "Too many sign-up attempts from this network. Try again later.");
  enforceRateLimit(`register:email:${input.email}`, 3, RATE_WINDOWS.hour, "Too many sign-up attempts for this email. Try again later.");

  const existing = getUserRowByEmail(input.email);
  if (existing) {
    throw conflict("An account with this email already exists. Sign in instead.", "email_taken");
  }

  const passwordHash = await hashPassword(input.password);
  const now = Date.now();
  const userId = newId();
  const db = getDb();

  // Re-check after the async hash in case of a race, then insert atomically.
  const create = db.transaction(() => {
    if (getUserRowByEmail(input.email)) {
      throw conflict("An account with this email already exists. Sign in instead.", "email_taken");
    }
    db.prepare(
      `INSERT INTO users (id, email, email_verified_at, password_hash, display_name, avatar, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, NULL, ?, ?)`,
    ).run(userId, input.email, passwordHash, input.displayName, now, now);
    db.prepare(
      `INSERT INTO user_preferences (user_id, theme, timezone, week_starts_on, time_format, date_format, updated_at)
       VALUES (?, 'dark', ?, 1, '24h', 'us', ?)`,
    ).run(userId, input.timezone ?? "UTC", now);
  });
  create.immediate();

  const issued = issueAuthToken(userId, "verify_email", VERIFY_TOKEN_TTL_MS, now);
  const link = `/auth/verify-email?token=${encodeURIComponent(issued.token)}`;
  const mail = buildVerificationEmail(input.displayName, issued.code, issued.token);
  const delivery = await sendEmail({ ...mail, to: input.email });

  const user = getSessionUserById(userId) as SessionUser;
  const session = createSession(userId, meta, now);
  return {
    user,
    session,
    dev: devInfo(issued.code, link),
    emailSent: delivery.delivered,
  };
}

// ── Sign in / out ────────────────────────────────────────────────────────────

export async function loginUser(
  input: z.infer<typeof loginSchema>,
  meta: RequestMeta,
): Promise<{ user: SessionUser; session: SessionBundle }> {
  enforceRateLimit(`login:ip:${meta.ip}`, 40, RATE_WINDOWS.fifteenMinutes, "Too many sign-in attempts from this network. Try again in a few minutes.");
  const emailBucket = `login:${input.email}:ip:${meta.ip}`;
  const bucket = consumeRateLimit(emailBucket, 8, RATE_WINDOWS.fifteenMinutes);
  if (!bucket.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      "Too many sign-in attempts. Wait a few minutes before trying again.",
      undefined,
      { "Retry-After": String(bucket.retryAfterSeconds) },
      bucket.retryAfterSeconds,
    );
  }

  const row = getUserRowByEmail(input.email);
  if (!row) {
    await burnPasswordTime(input.password);
    throw new ApiError(401, "invalid_credentials", "Email or password is incorrect.");
  }
  const ok = await verifyPassword(input.password, row.password_hash);
  if (!ok) {
    throw new ApiError(401, "invalid_credentials", "Email or password is incorrect.");
  }
  clearRateLimit(emailBucket);
  const session = createSession(row.id, meta);
  return { user: sessionUserFromRows(row, getPrefsRow(row.id)), session };
}

// ── Email verification ───────────────────────────────────────────────────────

function mapCodeFailure(reason: "invalid" | "expired" | "too_many_attempts", purpose: AuthTokenPurpose): ApiError {
  if (reason === "too_many_attempts") {
    return new ApiError(
      429,
      "code_attempts_exhausted",
      "Too many incorrect codes. Request a new code to continue.",
      { code: "Too many incorrect attempts" },
    );
  }
  if (reason === "expired") {
    return badRequest("That code has expired. Request a new one.", { code: "This code has expired" }, "code_expired");
  }
  return badRequest(
    purpose === "verify_email" ? "That code isn't right. Check the 6 digits and try again." : "That reset code isn't right. Check the 6 digits and try again.",
    { code: "Incorrect code" },
    "invalid_code",
  );
}

const INVALID_LINK_MESSAGE = "This link is invalid or has expired. Request a new one.";

/**
 * Verifies an email via link token or 6-digit code.
 * Returns the verified user and (when no valid session existed) a new session.
 */
export async function verifyEmail(
  input: z.infer<typeof verifyEmailSchema>,
  sessionUserId: string | null,
  meta: RequestMeta,
): Promise<{ user: SessionUser; session?: SessionBundle }> {
  enforceRateLimit(`verify:ip:${meta.ip}`, 30, RATE_WINDOWS.fifteenMinutes);
  const db = getDb();
  const now = Date.now();
  let userId: string;

  if (input.token) {
    const check = verifyLinkToken(input.token, "verify_email", now);
    if (!check.ok) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
    if (!consumeToken(check.tokenId, now)) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
    userId = check.userId;
  } else {
    const code = input.code as string;
    let row: UserRow | undefined;
    if (input.email) row = getUserRowByEmail(input.email);
    else if (sessionUserId) row = getUserRowById(sessionUserId);
    if (!row) {
      return Promise.reject(badRequest("We couldn't find an account for that code.", { code: "No matching account" }, "invalid_code"));
    }
    const check = verifyCode(row.id, "verify_email", code, now);
    if (!check.ok) throw mapCodeFailure(check.reason, "verify_email");
    consumeToken(check.tokenId, now);
    userId = row.id;
  }

  db.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?").run(
    now,
    now,
    userId,
  );
  const row = getUserRowById(userId);
  if (!row) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
  const user = sessionUserFromRows(row, getPrefsRow(row.id));

  // A session that already belongs to this user stays valid; otherwise sign in.
  if (sessionUserId && sessionUserId === userId) {
    return { user };
  }
  return { user, session: createSession(userId, meta, now) };
}

export async function resendVerification(
  email: string | null,
  sessionUserId: string | null,
  meta: RequestMeta,
): Promise<{ ok: true; alreadyVerified?: boolean; emailSent?: boolean; dev?: DevDelivery }> {
  enforceRateLimit(`resend:ip:${meta.ip}`, 10, RATE_WINDOWS.fifteenMinutes);
  let row: UserRow | undefined;
  if (sessionUserId) row = getUserRowById(sessionUserId);
  else if (email) row = getUserRowByEmail(email);
  // Always answer the same way for unknown addresses.
  if (!row) return { ok: true };
  if (row.email_verified_at !== null) return { ok: true, alreadyVerified: true };

  const cooldown = consumeRateLimit(`resend:cooldown:${row.id}`, 1, RESEND_COOLDOWN_MS);
  if (!cooldown.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      `Please wait ${cooldown.retryAfterSeconds}s before requesting another code.`,
      undefined,
      { "Retry-After": String(cooldown.retryAfterSeconds) },
      cooldown.retryAfterSeconds,
    );
  }
  enforceRateLimit(`resend:user:${row.id}`, 6, RATE_WINDOWS.hour, "You've requested too many codes. Try again later.");
  requireEmailReady();

  const now = Date.now();
  const issued = issueAuthToken(row.id, "verify_email", VERIFY_TOKEN_TTL_MS, now);
  const link = `/auth/verify-email?token=${encodeURIComponent(issued.token)}`;
  const mail = buildVerificationEmail(row.display_name, issued.code, issued.token);
  const delivery = await sendEmail({ ...mail, to: row.email });
  return { ok: true, emailSent: delivery.delivered, dev: devInfo(issued.code, link) };
}

// ── Password reset ───────────────────────────────────────────────────────────

export async function requestPasswordReset(
  email: string,
  meta: RequestMeta,
): Promise<{ ok: true; dev?: DevDelivery }> {
  enforceRateLimit(`forgot:ip:${meta.ip}`, 6, RATE_WINDOWS.fifteenMinutes);
  const emailBucket = consumeRateLimit(`forgot:email:${email}`, 3, RATE_WINDOWS.fifteenMinutes);
  // Do not reveal whether the email exists. When throttled per-email we still
  // return ok, but skip sending.
  if (!emailBucket.allowed) return { ok: true };
  const row = getUserRowByEmail(email);
  if (!row) return { ok: true };
  if (!emailTransportReady()) {
    throw serviceUnavailable(
      "Password reset email isn't configured on this server. Ask the administrator to configure EMAIL_TRANSPORT.",
      "email_not_configured",
    );
  }
  const now = Date.now();
  const issued = issueAuthToken(row.id, "password_reset", RESET_TOKEN_TTL_MS, now);
  const link = `/auth/reset-password?token=${encodeURIComponent(issued.token)}`;
  const mail = buildPasswordResetEmail(row.display_name, issued.code, issued.token);
  await sendEmail({ ...mail, to: row.email });
  return { ok: true, dev: devInfo(issued.code, link) };
}

export async function resetPassword(
  input: z.infer<typeof resetPasswordSchema>,
  meta: RequestMeta,
): Promise<{ ok: true }> {
  enforceRateLimit(`reset:ip:${meta.ip}`, 15, RATE_WINDOWS.fifteenMinutes);
  const now = Date.now();
  let userId: string;
  if (input.token) {
    const check = verifyLinkToken(input.token, "password_reset", now);
    if (!check.ok) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
    if (!consumeToken(check.tokenId, now)) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
    userId = check.userId;
  } else {
    const email = input.email;
    if (!email) throw badRequest("Enter the email address for this reset code.", { email: "Email is required" });
    const row = getUserRowByEmail(email);
    if (!row) {
      throw badRequest("That reset code isn't right. Check the 6 digits and try again.", { code: "Incorrect code" }, "invalid_code");
    }
    const check = verifyCode(row.id, "password_reset", input.code as string, now);
    if (!check.ok) throw mapCodeFailure(check.reason, "password_reset");
    consumeToken(check.tokenId, now);
    userId = row.id;
  }

  const row = getUserRowById(userId);
  if (!row) throw badRequest(INVALID_LINK_MESSAGE, undefined, "invalid_token");
  if (await verifyPassword(input.password, row.password_hash)) {
    throw badRequest("Choose a password you haven't used here before.", { password: "Pick a different password" });
  }
  const hash = await hashPassword(input.password);
  const db = getDb();
  const finish = db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hash, now, userId);
    // Invalidate every other outstanding reset/verification code and all sessions.
    db.prepare("UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL").run(now, userId);
    revokeAllSessions(userId, now);
  });
  finish.immediate();
  return { ok: true };
}

// ── Account management ───────────────────────────────────────────────────────

export async function changePassword(
  userId: string,
  sessionId: string,
  input: z.infer<typeof changePasswordSchema>,
  meta: RequestMeta,
): Promise<{ ok: true; revokedOtherSessions: number }> {
  enforceRateLimit(`change-password:user:${userId}`, 6, RATE_WINDOWS.fifteenMinutes);
  enforceRateLimit(`change-password:ip:${meta.ip}`, 12, RATE_WINDOWS.fifteenMinutes);
  const row = getUserRowById(userId);
  if (!row) throw unauthenticated();
  const ok = await verifyPassword(input.currentPassword, row.password_hash);
  if (!ok) {
    throw badRequest("Your current password is incorrect.", { currentPassword: "Incorrect password" }, "invalid_password");
  }
  if (await verifyPassword(input.newPassword, row.password_hash)) {
    throw badRequest("Choose a password different from your current one.", {
      newPassword: "Pick a password you aren't already using",
    });
  }
  const now = Date.now();
  const hash = await hashPassword(input.newPassword);
  getDb().prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hash, now, userId);
  const revoked = revokeOtherSessions(userId, sessionId, now);
  return { ok: true, revokedOtherSessions: revoked };
}

export interface ProfileUpdateResult {
  user: SessionUser;
  verificationRequired: boolean;
  emailSent?: boolean;
  dev?: DevDelivery;
}

export async function updateProfile(
  userId: string,
  input: z.infer<typeof updateProfileSchema>,
  meta: RequestMeta,
): Promise<ProfileUpdateResult> {
  const db = getDb();
  const row = getUserRowById(userId);
  if (!row) throw unauthenticated();
  const now = Date.now();
  let verificationRequired = false;
  let emailSent: boolean | undefined;
  let dev: DevDelivery | undefined;

  const changes: string[] = [];
  const params: (string | number | null)[] = [];
  if (input.displayName !== undefined && input.displayName !== row.display_name) {
    changes.push("display_name = ?");
    params.push(input.displayName);
  }
  if (input.avatar !== undefined && input.avatar !== row.avatar) {
    changes.push("avatar = ?");
    params.push(input.avatar);
  }

  let newEmail: string | null = null;
  if (input.email !== undefined && input.email !== row.email) {
    requireEmailReady();
    enforceRateLimit(`email-change:user:${userId}`, 5, RATE_WINDOWS.hour);
    const taken = getUserRowByEmail(input.email);
    if (taken && taken.id !== userId) {
      throw conflict("That email address is already in use.", "email_taken");
    }
    newEmail = input.email;
    changes.push("email = ?", "email_verified_at = NULL");
    params.push(newEmail);
    verificationRequired = true;
  }

  if (changes.length > 0) {
    db.prepare(`UPDATE users SET ${changes.join(", ")}, updated_at = ? WHERE id = ?`).run(...params, now, userId);
  }

  if (newEmail) {
    const issued = issueAuthToken(userId, "verify_email", VERIFY_TOKEN_TTL_MS, now);
    const link = `/auth/verify-email?token=${encodeURIComponent(issued.token)}`;
    const mail = buildVerificationEmail(input.displayName ?? row.display_name, issued.code, issued.token);
    const delivery = await sendEmail({ ...mail, to: newEmail });
    emailSent = delivery.delivered;
    dev = devInfo(issued.code, link);
  }

  const updated = getUserRowById(userId) as UserRow;
  return {
    user: sessionUserFromRows(updated, getPrefsRow(userId)),
    verificationRequired,
    emailSent,
    dev,
  };
}

export function updatePreferences(
  userId: string,
  input: z.infer<typeof updatePreferencesSchema>,
): UserPreferences {
  const db = getDb();
  const current = mapPreferences(getPrefsRow(userId));
  const next: UserPreferences = {
    theme: (input.theme ?? current.theme) as ThemePreference,
    timezone: input.timezone ?? current.timezone,
    weekStartsOn: input.weekStartsOn ?? current.weekStartsOn,
    timeFormat: input.timeFormat ?? current.timeFormat,
    dateFormat: input.dateFormat ?? current.dateFormat,
  };
  db.prepare(
    `INSERT INTO user_preferences (user_id, theme, timezone, week_starts_on, time_format, date_format, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       theme = excluded.theme, timezone = excluded.timezone, week_starts_on = excluded.week_starts_on,
       time_format = excluded.time_format, date_format = excluded.date_format, updated_at = excluded.updated_at`,
  ).run(userId, next.theme, next.timezone, next.weekStartsOn, next.timeFormat, next.dateFormat, Date.now());
  return next;
}

export async function deleteAccount(
  userId: string,
  sessionId: string,
  input: z.infer<typeof deleteAccountSchema>,
  meta: RequestMeta,
): Promise<{ ok: true }> {
  enforceRateLimit(`delete-account:user:${userId}`, 5, RATE_WINDOWS.fifteenMinutes);
  enforceRateLimit(`delete-account:ip:${meta.ip}`, 10, RATE_WINDOWS.fifteenMinutes);
  const row = getUserRowById(userId);
  if (!row) throw unauthenticated();
  const ok = await verifyPassword(input.password, row.password_hash);
  if (!ok) {
    throw badRequest("Your password is incorrect.", { password: "Incorrect password" }, "invalid_password");
  }
  // Hard delete; every private table cascades from users(id).
  getDb().prepare("DELETE FROM users WHERE id = ?").run(userId);
  void sessionId;
  return { ok: true };
}

export type { PrefsRow };
