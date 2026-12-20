import { ForbiddenError, SodViolationError, type LocalizedText } from "@murshid/shared";
import { ZodError } from "zod";
import { ARABIC_GENERIC, arabicErrorMessage } from "./arabic";

export { ARABIC_GENERIC, arabicErrorMessage } from "./arabic";

/** Errors that services throw and route handlers map to HTTP responses. */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly localized?: LocalizedText;
  constructor(
    code: string,
    status: number,
    message: string,
    options: { details?: unknown; localized?: LocalizedText } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = options.details;
    this.localized = options.localized;
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string) {
    super("not_found", 404, `${entity} not found`);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super("validation_failed", 422, message, { details });
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super("conflict", 409, message, { details });
  }
}

export class UnauthenticatedError extends AppError {
  constructor() {
    super("unauthenticated", 401, "Sign-in required");
  }
}

export class RateLimitedError extends AppError {
  constructor(readonly retryAfterSeconds: number) {
    super("rate_limited", 429, "Too many requests; wait a moment and try again", { details: { retryAfter: retryAfterSeconds } });
  }
}

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown; localized?: LocalizedText };
}

/** The message with its Arabic from the catalogue, when the catalogue has it. */
function withArabic(message: string): LocalizedText | undefined {
  const ar = arabicErrorMessage(message);
  return ar ? { ar, en: message } : undefined;
}

/** Maps any thrown value to a status and a body that is safe to return to the client. */
export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          localized: error.localized ?? withArabic(error.message),
        },
      },
    };
  }
  if (error instanceof ZodError) {
    return {
      status: 422,
      body: {
        error: {
          code: "validation_failed",
          message: "The input is not valid",
          details: { issues: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
          localized: { ar: ARABIC_GENERIC.validation, en: "The input is not valid" },
        },
      },
    };
  }
  if (error instanceof ForbiddenError) {
    return {
      status: 403,
      body: {
        error: {
          code: "forbidden",
          message: error.message,
          details: { permission: error.permission },
          localized: { ar: ARABIC_GENERIC.forbidden, en: "You don't have permission to do that." },
        },
      },
    };
  }
  if (error instanceof SodViolationError) {
    return {
      status: 403,
      body: {
        error: {
          code: `sod_${error.code}`,
          message: error.message,
          details: { rule: error.rule },
          localized: error.localized,
        },
      },
    };
  }
  return { status: 500, body: { error: { code: "internal", message: "Internal error" } } };
}

export { ForbiddenError, SodViolationError };
