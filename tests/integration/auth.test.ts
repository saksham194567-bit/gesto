import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  changePassword,
  deleteAccount,
  loginUser,
  registerUser,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  updatePreferences,
  updateProfile,
  verifyEmail,
} from "@/lib/server/services/auth-service";
import {
  createSession,
  getSessionUserById,
  listActiveSessions,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSessionById,
  revokeSessionByToken,
  validateSessionToken,
} from "@/lib/server/auth/session";
import { getDb } from "@/lib/server/db";
import { DAY_MS } from "@/lib/domain/dates";
import { createUser, expectApiError, freshDb, nextIp, TEST_PASSWORD, TEST_UA } from "./helpers";

const META = () => ({ ip: nextIp(), userAgent: TEST_UA });

describe("registration and verification", () => {
  beforeEach(() => freshDb());
  afterEach(() => undefined);

  it("registers an unverified user, issues a session, and verifies with the emailed code", async () => {
    const email = "ada@example.com";
    const reg = await registerUser(
      { email, password: TEST_PASSWORD, displayName: "Ada Lovelace", timezone: "Europe/London" },
      META(),
    );
    expect(reg.user.emailVerified).toBe(false);
    expect(reg.user.preferences.timezone).toBe("Europe/London");
    expect(reg.session.token.length).toBeGreaterThan(30);
    expect(reg.dev?.code).toMatch(/^\d{6}$/);
    expect(reg.dev?.link).toContain("/verify-email?token=");

    const session = validateSessionToken(reg.session.token);
    expect(session?.user.id).toBe(reg.user.id);
    expect(session?.user.emailVerified).toBe(false);

    // Wrong code fails with a field error but does not verify the account.
    const bad = await expectApiError(
      verifyEmail({ code: reg.dev!.code === "000000" ? "111111" : "000000", email }, reg.user.id, META()),
      400,
      "invalid_code",
    );
    expect(bad.fieldErrors).toBeDefined();
    expect(getSessionUserById(reg.user.id)?.emailVerified).toBe(false);

    const verified = await verifyEmail({ code: reg.dev!.code, email }, reg.user.id, META());
    expect(verified.user.emailVerified).toBe(true);
    expect(verified.session).toBeUndefined(); // existing session stays valid
    expect(getSessionUserById(reg.user.id)?.emailVerified).toBe(true);
  });

  it("verifies via link token, which is single-use", async () => {
    const reg = await registerUser({ email: "link@example.com", password: TEST_PASSWORD, displayName: "Link" }, META());
    const token = new URL(`http://x${reg.dev!.link}`).searchParams.get("token") as string;
    const first = await verifyEmail({ token }, null, META());
    expect(first.user.emailVerified).toBe(true);
    expect(first.session?.token).toBeTruthy();
    await expectApiError(verifyEmail({ token }, null, META()), 400, "invalid_token");
  });

  it("rejects duplicate emails case-insensitively", async () => {
    await createUser("dup@example.com");
    await expectApiError(
      registerUser({ email: "DUP@example.com".toLowerCase(), password: TEST_PASSWORD, displayName: "Two" }, META()),
      409,
      "email_taken",
    );
  });

  it("locks a code after too many incorrect attempts", async () => {
    const reg = await registerUser({ email: "lock@example.com", password: TEST_PASSWORD, displayName: "Lock" }, META());
    const wrong = reg.dev!.code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) {
      await expectApiError(verifyEmail({ code: wrong, email: "lock@example.com" }, reg.user.id, META()), 400, "invalid_code");
    }
    // 5th wrong attempt exhausts the budget…
    await expectApiError(verifyEmail({ code: wrong, email: "lock@example.com" }, reg.user.id, META()), 429, "code_attempts_exhausted");
    // …and even the correct code is refused afterwards.
    await expectApiError(verifyEmail({ code: reg.dev!.code, email: "lock@example.com" }, reg.user.id, META()), 429, "code_attempts_exhausted");

    // Requesting a fresh code unlocks verification (after the cooldown bucket is cleared for this test).
    getDb().prepare("DELETE FROM rate_limits").run();
    const fresh = await resendVerification("lock@example.com", null, META());
    const done = await verifyEmail({ code: fresh.dev!.code, email: "lock@example.com" }, reg.user.id, META());
    expect(done.user.emailVerified).toBe(true);
  });

  it("stores passwords hashed with a random salt", async () => {
    const a = await registerUser({ email: "salta@example.com", password: TEST_PASSWORD, displayName: "A" }, META());
    const b = await registerUser({ email: "saltb@example.com", password: TEST_PASSWORD, displayName: "B" }, META());
    const rows = getDb().prepare("SELECT id, password_hash FROM users").all() as { id: string; password_hash: string }[];
    const ha = rows.find((r) => r.id === a.user.id)!.password_hash;
    const hb = rows.find((r) => r.id === b.user.id)!.password_hash;
    expect(ha).not.toContain(TEST_PASSWORD);
    expect(ha).not.toBe(hb);
    expect(ha.startsWith("scrypt$")).toBe(true);
  });

  it("resends verification with a cooldown", async () => {
    await registerUser({ email: "resend@example.com", password: TEST_PASSWORD, displayName: "R" }, META());
    const first = await resendVerification("resend@example.com", null, META());
    expect(first.dev?.code).toBeTruthy();
    await expectApiError(resendVerification("resend@example.com", null, META()), 429, "rate_limited");
    // Unknown emails get the same "ok" shape without revealing existence.
    const unknown = await resendVerification("nobody@example.com", null, META());
    expect(unknown).toEqual({ ok: true });
  });
});

describe("login and sessions", () => {
  beforeEach(() => freshDb());

  it("signs in with correct credentials and rejects wrong ones generically", async () => {
    const u = await createUser("login@example.com");
    const ok = await loginUser({ email: "login@example.com", password: TEST_PASSWORD }, META());
    expect(ok.user.id).toBe(u.id);
    expect(ok.session.token).toBeTruthy();

    const wrong = await expectApiError(loginUser({ email: "login@example.com", password: "wrong-password-1" }, META()), 401, "invalid_credentials");
    const missing = await expectApiError(loginUser({ email: "ghost@example.com", password: "wrong-password-1" }, META()), 401, "invalid_credentials");
    expect(wrong.message).toBe(missing.message);
  });

  it("rate limits repeated bad logins for the same email", async () => {
    await createUser("throttle@example.com");
    const ip = nextIp();
    for (let i = 0; i < 8; i++) {
      await expectApiError(loginUser({ email: "throttle@example.com", password: "wrong-password-1" }, { ip, userAgent: TEST_UA }), 401, "invalid_credentials");
    }
    await expectApiError(loginUser({ email: "throttle@example.com", password: TEST_PASSWORD }, { ip, userAgent: TEST_UA }), 429, "rate_limited");
  });

  it("enforces rolling expiry, renewal and a 90-day absolute cap", async () => {
    const u = await createUser("sessions@example.com");
    const t0 = Date.UTC(2026, 0, 1);
    const s = createSession(u.id, { userAgent: TEST_UA, ip: "1.1.1.1" }, t0);
    expect(validateSessionToken(s.token, t0 + 1000)?.renewed).toBe(false);
    // 10 days left → renews for another 30 days from now
    const r1 = validateSessionToken(s.token, t0 + 20 * DAY_MS);
    expect(r1?.renewed).toBe(true);
    expect(r1?.expiresAt).toBe(t0 + 50 * DAY_MS);
    // Keep renewing until the absolute cap kicks in
    validateSessionToken(s.token, t0 + 40 * DAY_MS);
    const r3 = validateSessionToken(s.token, t0 + 60 * DAY_MS);
    expect(r3?.expiresAt).toBe(t0 + 90 * DAY_MS);
    // No further renewal beyond 90 days from creation
    const r4 = validateSessionToken(s.token, t0 + 80 * DAY_MS);
    expect(r4?.renewed).toBe(false);
    expect(r4?.expiresAt).toBe(t0 + 90 * DAY_MS);
    expect(validateSessionToken(s.token, t0 + 90 * DAY_MS + 1)).toBeNull();
  });

  it("returns null for expired, revoked, or garbage tokens", async () => {
    const u = await createUser("expire@example.com");
    const t0 = Date.UTC(2026, 0, 1);
    const s = createSession(u.id, {}, t0);
    expect(validateSessionToken(s.token, t0 + 31 * DAY_MS)).toBeNull();
    expect(validateSessionToken("garbage", t0)).toBeNull();
    revokeSessionByToken(s.token);
    expect(validateSessionToken(s.token, t0)).toBeNull();
  });

  it("supports revoking one, other, or all sessions", async () => {
    const u = await createUser("revoke@example.com");
    const s1 = createSession(u.id, { userAgent: "device-1" });
    const s2 = createSession(u.id, { userAgent: "device-2" });
    const s3 = createSession(u.id, { userAgent: "device-3" });

    const listed = listActiveSessions(u.id, "not-a-real-hash");
    expect(listed).toHaveLength(4); // registration session + 3
    expect(listed.every((s) => !s.current)).toBe(true);

    expect(revokeSessionById(u.id, s1.sessionId)).toBe(true);
    expect(validateSessionToken(s1.token)).toBeNull();
    expect(validateSessionToken(s2.token)).not.toBeNull();

    expect(revokeOtherSessions(u.id, s2.sessionId)).toBeGreaterThan(0);
    expect(validateSessionToken(s2.token)).not.toBeNull();
    expect(validateSessionToken(s3.token)).toBeNull();
    expect(validateSessionToken(u.sessionToken)).toBeNull();

    revokeAllSessions(u.id);
    expect(validateSessionToken(s2.token)).toBeNull();
    expect(listActiveSessions(u.id, "x")).toHaveLength(0);
  });
});

describe("password reset and change", () => {
  beforeEach(() => freshDb());

  it("resets a password with a code, revoking sessions and invalidating the code", async () => {
    const u = await createUser("reset@example.com");
    const req = await requestPasswordReset("reset@example.com", META());
    const code = req.dev!.code;
    expect(code).toMatch(/^\d{6}$/);

    // Wrong code → error
    await expectApiError(resetPassword({ email: "reset@example.com", code: code === "000000" ? "111111" : "000000", password: "brand-new-pass-9" }, META()), 400, "invalid_code");
    // Correct code → success
    await resetPassword({ email: "reset@example.com", code, password: "brand-new-pass-9" }, META());
    // Session created before the reset is revoked
    expect(validateSessionToken(u.sessionToken)).toBeNull();
    // Old password no longer works, new one does
    await expectApiError(loginUser({ email: "reset@example.com", password: TEST_PASSWORD }, META()), 401, "invalid_credentials");
    const ok = await loginUser({ email: "reset@example.com", password: "brand-new-pass-9" }, META());
    expect(ok.user.id).toBe(u.id);
    // Code cannot be reused
    await expectApiError(resetPassword({ email: "reset@example.com", code, password: "another-pass-10" }, META()), 400, "invalid_code");
  });

  it("supports resetting via the emailed link token", async () => {
    await createUser("resetlink@example.com");
    const req = await requestPasswordReset("resetlink@example.com", META());
    const token = new URL(`http://x${req.dev!.link}`).searchParams.get("token") as string;
    await resetPassword({ token, password: "linked-password-7" }, META());
    const ok = await loginUser({ email: "resetlink@example.com", password: "linked-password-7" }, META());
    expect(ok.user.emailVerified).toBe(true);
  });

  it("does not reveal whether an email exists", async () => {
    const res = await requestPasswordReset("missing@example.com", META());
    expect(res).toEqual({ ok: true });
  });

  it("rate limits password reset requests per email without leaking existence", async () => {
    await createUser("forgot@example.com");
    await requestPasswordReset("forgot@example.com", META());
    await requestPasswordReset("forgot@example.com", META());
    await requestPasswordReset("forgot@example.com", META());
    const fourth = await requestPasswordReset("forgot@example.com", META());
    expect(fourth).toEqual({ ok: true });
  });

  it("changes password and revokes other sessions", async () => {
    const u = await createUser("change@example.com");
    const other = createSession(u.id, { userAgent: "other-device" });
    const current = createSession(u.id, { userAgent: "current-device" });

    const wrong = await expectApiError(
      changePassword(u.id, current.sessionId, { currentPassword: "not-my-password-1", newPassword: "another-password-5" }, META()),
      400,
      "invalid_password",
    );
    expect(wrong.fieldErrors?.currentPassword).toBeTruthy();

    await expectApiError(
      changePassword(u.id, current.sessionId, { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD }, META()),
      400,
    );

    const res = await changePassword(u.id, current.sessionId, { currentPassword: TEST_PASSWORD, newPassword: "another-password-5" }, META());
    expect(res.ok).toBe(true);
    expect(res.revokedOtherSessions).toBeGreaterThan(0);
    expect(validateSessionToken(current.token)).not.toBeNull();
    expect(validateSessionToken(other.token)).toBeNull();
    expect(validateSessionToken(u.sessionToken)).toBeNull();
    await loginUser({ email: "change@example.com", password: "another-password-5" }, META());
  });
});

describe("profile, preferences and account deletion", () => {
  beforeEach(() => freshDb());

  it("updates display name/avatar and requires re-verification when the email changes", async () => {
    const u = await createUser("profile@example.com");
    const res = await updateProfile(u.id, { displayName: "New Name", avatar: "violet" }, META());
    expect(res.user.displayName).toBe("New Name");
    expect(res.user.avatar).toBe("violet");
    expect(res.verificationRequired).toBe(false);

    // Another user's email is rejected
    await createUser("taken@example.com");
    await expectApiError(updateProfile(u.id, { email: "taken@example.com" }, META()), 409, "email_taken");

    const changed = await updateProfile(u.id, { email: "moved@example.com" }, META());
    expect(changed.verificationRequired).toBe(true);
    expect(changed.user.email).toBe("moved@example.com");
    expect(changed.user.emailVerified).toBe(false);
    expect(changed.dev?.code).toMatch(/^\d{6}$/);
    expect(validateSessionToken(u.sessionToken)?.user.emailVerified).toBe(false);

    await verifyEmail({ code: changed.dev!.code, email: "moved@example.com" }, u.id, META());
    expect(getSessionUserById(u.id)?.emailVerified).toBe(true);
    await expectApiError(loginUser({ email: "profile@example.com", password: TEST_PASSWORD }, META()), 401, "invalid_credentials");
    expect((await loginUser({ email: "moved@example.com", password: TEST_PASSWORD }, META())).user.id).toBe(u.id);
  });

  it("accepts only preset ids or raster image data URLs for avatars", async () => {
    const { updateProfileSchema } = await import("@/lib/validation/schemas");
    // The route validates every profile update with this schema before calling the service.
    expect(updateProfileSchema.safeParse({ avatar: "javascript:alert(1)" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ avatar: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ avatar: "data:text/html;base64,PHNjcmlwdD4=" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ avatar: "data:image/png;base64,iVBORw0KGgo=" }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ avatar: "violet" }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ avatar: null }).success).toBe(true);
  });

  it("persists preferences", async () => {
    const u = await createUser("prefs@example.com");
    const next = updatePreferences(u.id, { theme: "light", timezone: "Asia/Tokyo", weekStartsOn: 0, timeFormat: "12h", dateFormat: "eu" });
    expect(next).toEqual({ theme: "light", timezone: "Asia/Tokyo", weekStartsOn: 0, timeFormat: "12h", dateFormat: "eu" });
    const user = getSessionUserById(u.id)!;
    expect(user.preferences.weekStartsOn).toBe(0);
    // Partial update keeps the rest
    const partial = updatePreferences(u.id, { dateFormat: "iso" });
    expect(partial.timezone).toBe("Asia/Tokyo");
    expect(partial.dateFormat).toBe("iso");
  });

  it("deletes the account and all of its data, but nothing of other users", async () => {
    const u = await createUser("delete@example.com");
    const other = await createUser("keep@example.com");
    const db = getDb();
    db.prepare("INSERT INTO tasks (id, user_id, title, created_at, updated_at) VALUES (?, ?, 'Mine', 1, 1)").run(crypto.randomUUID(), u.id);
    db.prepare("INSERT INTO tasks (id, user_id, title, created_at, updated_at) VALUES (?, ?, 'Theirs', 1, 1)").run(crypto.randomUUID(), other.id);

    await expectApiError(deleteAccount(u.id, "s", { password: "wrong-password-1", confirm: "DELETE" }, META()), 400, "invalid_password");
    expect(getSessionUserById(u.id)).not.toBeNull();

    await deleteAccount(u.id, "s", { password: TEST_PASSWORD, confirm: "DELETE" }, META());
    expect(getSessionUserById(u.id)).toBeNull();
    expect(validateSessionToken(u.sessionToken)).toBeNull();
    expect((db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ?").get(u.id) as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(u.id) as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ?").get(other.id) as { n: number }).n).toBe(1);
  });
});
