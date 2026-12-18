import pino, { type Logger } from "pino";

/** Structured JSON logs. Secrets and personal data are redacted before they leave the process. */
export const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "secret",
  "*.secret",
  "*.clientSecret",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "headers.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
  "cookie",
  "*.cookie",
  "apiKey",
  "*.apiKey",
  "backupCodes",
  "*.backupCodes",
];

const cache = globalThis as unknown as { __murshidLogger?: Logger };

export function createLogger(name: string, level = process.env.LOG_LEVEL ?? "info"): Logger {
  return pino({
    name,
    level,
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
    base: { service: name },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export function logger(): Logger {
  cache.__murshidLogger ??= createLogger(process.env.MURSHID_SERVICE ?? "murshid");
  return cache.__murshidLogger;
}

export type { Logger };
