import { applyMigrations, openDatabase, setDbForTests } from "@/lib/server/db";
import { registerUser, verifyEmail } from "@/lib/server/services/auth-service";
import { getSessionUserById } from "@/lib/server/auth/session";
import { registerSchema } from "@/lib/validation/schemas";
import type { SessionUser } from "@/lib/types";

let ipCounter = 0;

/** A unique "IP" per call so per-IP rate limits don't interfere between tests. */
export function nextIp(): string {
  ipCounter += 1;
  const a = Math.floor(ipCounter / 65025) % 250;
  const b = Math.floor(ipCounter / 255) % 255;
  const c = ipCounter % 255;
  return `10.${a}.${b}.${c + 1}`;
}

/** Fresh isolated in-memory database with the schema applied. */
export function freshDb() {
  const db = openDatabase(":memory:");
  applyMigrations(db);
  setDbForTests(db);
  return db;
}

export const TEST_PASSWORD = "emerald-forest-42";
export const TEST_UA = "vitest-agent";

export interface TestUser {
  id: string;
  email: string;
  password: string;
  sessionToken: string;
  user: SessionUser;
}

/** Registers (and by default verifies) a user. Returns the raw session token. */
export async function createUser(
  email: string,
  opts: { password?: string; displayName?: string; verify?: boolean } = {},
): Promise<TestUser> {
  const password = opts.password ?? TEST_PASSWORD;
  const input = registerSchema.parse({
    email,
    password,
    displayName: opts.displayName ?? "Test Person",
    timezone: "UTC",
  });
  const reg = await registerUser(input, { ip: nextIp(), userAgent: TEST_UA });
  if (opts.verify !== false) {
    await verifyEmail({ code: reg.dev!.code, email }, reg.user.id, { ip: nextIp(), userAgent: TEST_UA });
  }
  const user = getSessionUserById(reg.user.id) as SessionUser;
  return { id: reg.user.id, email: input.email, password, sessionToken: reg.session.token, user };
}

/** Expects an async call to reject with an ApiError-like object of the given status/code. */
export async function expectApiError(promise: Promise<unknown>, status: number, code?: string): Promise<{ message: string; code: string; fieldErrors?: Record<string, string>; status: number }> {
  try {
    await promise;
  } catch (err) {
    const e = err as { status?: number; code?: string; message?: string; fieldErrors?: Record<string, string> };
    if (e.status !== status) {
      throw new Error(`Expected status ${status} but got ${e.status} (${e.code}): ${e.message}`);
    }
    if (code && e.code !== code) {
      throw new Error(`Expected error code ${code} but got ${e.code}: ${e.message}`);
    }
    return { message: e.message ?? "", code: e.code ?? "", fieldErrors: e.fieldErrors, status: e.status ?? 0 };
  }
  throw new Error(`Expected the call to reject with status ${status}, but it resolved.`);
}
