"use client";

/**
 * Typed, fetch-based API client used by all SWR hooks.
 *
 * - Sends the session cookie (same-origin) so no bearer token management is needed client-side.
 * - Reads `X-Client-Mutation-Id` from caller-supplied headers for idempotent mutations.
 * - Throws `ApiError` objects (status + code + message + fieldErrors) so UI layers can render
 *   inline validation, rate-limit retry hints, and generic failures consistently.
 * - Never shows "synced" when a mutation is pending: the caller owns optimistic/UI state.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    opts?: {
      fieldErrors?: Record<string, string>;
      retryAfterSeconds?: number;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = opts?.fieldErrors;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
  }
}

type RequestInitEx = Omit<RequestInit, "body"> & {
  /** Optional client-generated mutation id for idempotent writes. */
  mutationId?: string;
  /** Body is JSON-stringified automatically when it is an object. */
  body?: unknown;
};

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

function parseBody(res: Response): Promise<unknown> {
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return res.json();
  return res.text().then((t) => (t ? t : null));
}

export async function apiFetch<T = unknown>(
  input: string,
  init: RequestInitEx = {},
): Promise<T> {
  const { mutationId, headers, ...rest } = init;
  const url =
    input.startsWith("http") || input.startsWith("/")
      ? input
      : `${API_BASE}${input}`;

  const h = new Headers(headers ?? {});
  if (mutationId) h.set("x-client-mutation-id", mutationId);
  if (!h.has("accept")) h.set("accept", "application/json");

  let fetchBody: BodyInit | undefined;
  if (init.body !== undefined) {
    if (typeof init.body === "string") {
      fetchBody = init.body;
    } else {
      fetchBody = JSON.stringify(init.body);
      if (!h.has("content-type")) h.set("content-type", "application/json");
    }
  }

  const res = await fetch(url, {
    ...rest,
    body: fetchBody,
    headers: h,
    credentials: "include",
    cache: "no-store",
  });

  const body = await parseBody(res);

  if (!res.ok) {
    const errBody =
      body && typeof body === "object" && "error" in body
        ? (body as { error: unknown }).error
        : null;
    let code = "request_failed";
    if (errBody && typeof errBody === "object" && "code" in errBody) {
      code = String((errBody as { code: unknown }).code);
    } else if (res.status >= 500) {
      code = "internal_error";
    }
    let message = res.statusText;
    if (errBody && typeof errBody === "object" && "message" in errBody) {
      message = String((errBody as { message: unknown }).message);
    }
    let fieldErrors: Record<string, string> | undefined;
    if (
      errBody &&
      typeof errBody === "object" &&
      "fieldErrors" in errBody
    ) {
      fieldErrors = (errBody as { fieldErrors: unknown }).fieldErrors as
        | Record<string, string>
        | undefined;
    }
    let retryAfterSeconds: number | undefined;
    if (
      errBody &&
      typeof errBody === "object" &&
      "retryAfterSeconds" in errBody
    ) {
      retryAfterSeconds = (errBody as {
        retryAfterSeconds: unknown;
      }).retryAfterSeconds as number | undefined;
    }
    throw new ApiError(res.status, code, message, {
      fieldErrors,
      retryAfterSeconds,
    });
  }

  // API routes wrap payloads in a `{ data: ... }` envelope. Unwrap it so callers
  // receive the resource directly (export downloads return their raw document).
  if (
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    Object.keys(body).length === 1 &&
    "data" in body
  ) {
    return (body as { data: unknown }).data as T;
  }
  return body as T;
}

/** Convenience wrappers so call sites read naturally. */
export const api = {
  get: <T = unknown>(input: string, init?: RequestInitEx) =>
    apiFetch<T>(input, { ...init, method: "GET" }),
  post: <T = unknown>(input: string, body?: unknown, init?: RequestInitEx) =>
    apiFetch<T>(input, {
      ...init,
      method: "POST",
      body: body != null ? JSON.stringify(body) : undefined,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    }),
  put: <T = unknown>(input: string, body?: unknown, init?: RequestInitEx) =>
    apiFetch<T>(input, {
      ...init,
      method: "PUT",
      body: body != null ? JSON.stringify(body) : undefined,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    }),
  patch: <T = unknown>(input: string, body?: unknown, init?: RequestInitEx) =>
    apiFetch<T>(input, {
      ...init,
      method: "PATCH",
      body: body != null ? JSON.stringify(body) : undefined,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    }),
  del: <T = unknown>(input: string, body?: unknown, init?: RequestInitEx) =>
    apiFetch<T>(input, {
      ...init,
      method: "DELETE",
      body: body != null ? JSON.stringify(body) : undefined,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    }),
};
