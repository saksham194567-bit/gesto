import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType, type z } from "zod";
import { SESSION } from "@/lib/domain/constants";
import { getDb, isBusyError } from "@/lib/server/db";
import { ApiError, badRequest, emailUnverified, unauthenticated } from "@/lib/server/errors";
import { sessionCookieOptions, validateSessionToken } from "@/lib/server/auth/session";
import type { SessionUser } from "@/lib/types";

export interface HandlerArgs<P> {
  req: NextRequest;
  url: URL;
  params: P;
  user: SessionUser | null;
  sessionId: string | null;
  token: string | null;
  ip: string;
  userAgent: string | null;
}

export interface RouteOptions {
  /** "required" (default) → 401 without a valid session. */
  auth?: "required" | "optional" | "none";
  /** Require a verified email (defaults to true when auth is required). */
  verified?: boolean;
}

const CREATED = Symbol("created");

export interface CreatedResult<T> {
  [CREATED]: true;
  data: T;
}

/** Wrap a payload so the route responds with HTTP 201. */
export function created<T>(data: T): CreatedResult<T> {
  return { [CREATED]: true, data };
}

function isCreated(value: unknown): value is CreatedResult<unknown> {
  return typeof value === "object" && value !== null && CREATED in value;
}

// ── Request helpers ──────────────────────────────────────────────────────────

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim().slice(0, 64);
  return "local";
}

export function getUserAgent(req: NextRequest): string | null {
  const ua = req.headers.get("user-agent");
  return ua ? ua.slice(0, 300) : null;
}

/**
 * CSRF defence for mutating requests:
 *  - reject cross-site / cross-origin requests using Fetch Metadata + Origin
 *  - browsers always send Origin on cross-origin unsafe requests, so a
 *    mismatching Origin is always blocked. Non-browser clients without any
 *    of these headers are unaffected.
 * Combined with SameSite=Lax, HttpOnly session cookies this blocks CSRF.
 */
export function isSameOrigin(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  const host = (req.headers.get("host") ?? req.nextUrl.host ?? "").toLowerCase();
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const MAX_BODY_BYTES = 1_200_000;

/** Parses + validates a JSON body against a Zod schema. */
export async function parseJson<S extends ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "That request is too large.");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "That request is too large.");
  }
  let raw: unknown;
  try {
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    throw badRequest("Request body must be valid JSON.", undefined, "invalid_json");
  }
  return schema.parse(raw) as z.infer<S>;
}

/** Validates query-string parameters against a Zod schema (empty values dropped). */
export function parseQuery<S extends ZodType>(url: URL, schema: S): z.infer<S> {
  const obj: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (value !== "") obj[key] = value;
  });
  return schema.parse(obj) as z.infer<S>;
}

export function zodFieldErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

// ── Responses ────────────────────────────────────────────────────────────────

export function jsonError(err: ApiError | ZodError, req?: NextRequest): NextResponse {
  if (err instanceof ZodError) {
    const fieldErrors = zodFieldErrors(err);
    return NextResponse.json(
      {
        error: {
          code: "validation_error",
          message: "Please fix the highlighted fields and try again.",
          fieldErrors,
        },
      },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }
  const body: {
    error: {
      code: string;
      message: string;
      fieldErrors?: Record<string, string>;
      retryAfterSeconds?: number;
    };
  } = { error: { code: err.code, message: err.message } };
  if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) body.error.fieldErrors = err.fieldErrors;
  if (err.retryAfterSeconds !== undefined) body.error.retryAfterSeconds = err.retryAfterSeconds;
  return NextResponse.json(body, {
    status: err.status,
    headers: { "Cache-Control": "no-store", ...(err.headers ?? {}) },
  });
}

export function setSessionCookie(res: NextResponse, token: string, expiresAt: number): void {
  res.cookies.set(SESSION.cookieName, token, sessionCookieOptions(expiresAt));
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION.cookieName, "", {
    ...sessionCookieOptions(0),
    expires: new Date(0),
    maxAge: 0,
  });
}

interface Renewal {
  token: string;
  expiresAt: number;
}

function applyRenewal(res: NextResponse, renewal: Renewal | null): NextResponse {
  if (renewal) setSessionCookie(res, renewal.token, renewal.expiresAt);
  return res;
}

// ── Route factory ────────────────────────────────────────────────────────────

type RouteHandler<P> = (args: HandlerArgs<P>) => Promise<unknown>;

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const MUTATION_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

/**
 * Wraps an API route handler with:
 *  - same-origin enforcement for mutations
 *  - session validation (+ rolling cookie renewal) and email-verification gate
 *  - idempotent replay of queued mutations via `X-Client-Mutation-Id`
 *  - consistent JSON envelopes and error mapping
 */
export function route<P extends Record<string, string> = Record<string, never>>(
  handler: RouteHandler<P>,
  opts: RouteOptions = {},
): (req: NextRequest, ctx?: { params?: Promise<P> }) => Promise<NextResponse> {
  const authMode = opts.auth ?? "required";
  const requireVerified = opts.verified ?? authMode === "required";

  return async (req, ctx) => {
    let renewal: Renewal | null = null;
    try {
      if (!isSameOrigin(req)) {
        throw new ApiError(403, "cross_origin", "Cross-origin request blocked.");
      }

      const token = req.cookies.get(SESSION.cookieName)?.value ?? null;
      let user: SessionUser | null = null;
      let sessionId: string | null = null;
      if (token) {
        const validated = validateSessionToken(token);
        if (validated) {
          user = validated.user;
          sessionId = validated.sessionId;
          if (validated.renewed) renewal = { token, expiresAt: validated.expiresAt };
        }
      }
      if (authMode === "required" && !user) throw unauthenticated();
      if (requireVerified && user && !user.emailVerified) throw emailUnverified();

      const params = ((ctx?.params ? await ctx.params : {}) ?? {}) as P;
      const method = req.method.toUpperCase();
      const rawMutationId = MUTATING.has(method) ? req.headers.get("x-client-mutation-id") : null;
      const mutationId = rawMutationId && MUTATION_ID_RE.test(rawMutationId) ? rawMutationId : null;
      const idemUser = user && mutationId ? (user as SessionUser) : null;

      if (idemUser && mutationId) {
        const existing = getDb()
          .prepare("SELECT status_code, response_json FROM sync_operations WHERE user_id = ? AND client_mutation_id = ?")
          .get(idemUser.id, mutationId) as { status_code: number; response_json: string } | undefined;
        if (existing) {
          const res = NextResponse.json(JSON.parse(existing.response_json), {
            status: existing.status_code,
            headers: { "x-idempotent-replay": "1", "Cache-Control": "no-store" },
          });
          return applyRenewal(res, renewal);
        }
      }

      const result = await handler({
        req,
        url: new URL(req.url),
        params,
        user,
        sessionId,
        token,
        ip: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      let res: NextResponse;
      if (result instanceof Response) {
        res = result as NextResponse;
      } else if (isCreated(result)) {
        res = NextResponse.json({ data: result.data }, { status: 201 });
      } else if (result === undefined || result === null) {
        res = new NextResponse(null, { status: 204 });
      } else {
        res = NextResponse.json({ data: result }, { status: 200 });
      }

      if (idemUser && mutationId && !(result instanceof Response)) {
        try {
          const body = await res.clone().text();
          getDb()
            .prepare(
              "INSERT OR IGNORE INTO sync_operations (user_id, client_mutation_id, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
            )
            .run(idemUser.id, mutationId, res.status, body, Date.now());
        } catch (e) {
          console.error("[api] failed to persist idempotency record:", e instanceof Error ? e.message : e);
        }
      }

      if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", "no-store");
      return applyRenewal(res, renewal);
    } catch (err) {
      const res = toErrorResponse(err, req);
      return applyRenewal(res, renewal);
    }
  };
}

export function toErrorResponse(err: unknown, req?: NextRequest): NextResponse {
  if (err instanceof ApiError || err instanceof ZodError) return jsonError(err, req);

  const code = (err as { code?: string } | null)?.code ?? "";
  if (code.startsWith("SQLITE_CONSTRAINT")) {
    const method = req?.method ?? "";
    console.warn(`[api] constraint violation on ${method} ${safePath(req)}: ${code}`);
    return jsonError(new ApiError(409, "conflict", "That change conflicts with existing data. Refresh and try again."));
  }
  if (isBusyError(err)) {
    return jsonError(new ApiError(503, "busy", "Gesto is handling a lot right now. Please try again in a moment."));
  }
  // Unexpected error: log the stack server-side, return a generic message.
  console.error(`[api] ${req?.method ?? ""} ${safePath(req)} failed:`, err);
  return jsonError(new ApiError(500, "internal_error", "Something went wrong on our side. Please try again."));
}

function safePath(req?: NextRequest): string {
  if (!req) return "";
  try {
    return new URL(req.url).pathname;
  } catch {
    return "";
  }
}
