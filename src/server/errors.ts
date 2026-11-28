export type ErrorCode =
  | "not_found"
  | "forbidden"
  | "unauthenticated"
  | "module_disabled"
  | "conflict"
  | "validation"
  | "rate_limited"
  | "demo_mode"
  | "integration";

/** Typed errors thrown by services; mapped to HTTP/UI by the presentation layer. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what = "That page") => new AppError("not_found", `${what} doesn't exist.`);
export const forbidden = (msg = "You don't have access to that.") => new AppError("forbidden", msg);
export const conflict = (msg: string) => new AppError("conflict", msg);
export const invalid = (msg: string, details?: Record<string, string>) =>
  new AppError("validation", msg, details);

export function httpStatus(err: AppError): number {
  switch (err.code) {
    case "not_found":
      return 404;
    case "forbidden":
    case "demo_mode":
      return 403;
    case "unauthenticated":
      return 401;
    case "module_disabled":
      return 404;
    case "conflict":
      return 409;
    case "validation":
      return 400;
    case "rate_limited":
      return 429;
    case "integration":
      return 502;
  }
}
