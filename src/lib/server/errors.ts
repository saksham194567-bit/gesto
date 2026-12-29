/** Error types shared by the API layer (no Next.js imports, safe in tests). */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string>;
  readonly headers?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string>,
    headers?: Record<string, string>,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.headers = headers;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const unauthenticated = (message = "Your session has expired. Sign in to continue.") =>
  new ApiError(401, "unauthenticated", message);

export const forbidden = (message = "You don't have permission to do that.") =>
  new ApiError(403, "forbidden", message);

export const emailUnverified = () =>
  new ApiError(403, "email_unverified", "Verify your email address to continue.");

export const notFound = (resource = "Resource") =>
  new ApiError(404, "not_found", `${resource} not found.`);

export const badRequest = (message: string, fieldErrors?: Record<string, string>, code = "validation_error") =>
  new ApiError(400, code, message, fieldErrors);

export const conflict = (message: string, code = "conflict") =>
  new ApiError(409, code, message);

export const serviceUnavailable = (message: string, code = "service_unavailable") =>
  new ApiError(503, code, message);
