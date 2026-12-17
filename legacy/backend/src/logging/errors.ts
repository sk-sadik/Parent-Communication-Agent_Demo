// One place that turns any error into safe log text.
//
// Rules:
//   * never expose a Postgres URL, bot token or API key,
//   * never log a raw SQL message; database errors are logged by code only,
//   * never include a stack trace,
//   * keep the line short.

import { isDbConnectionError } from "../db/errors.js";

const BOT_TOKEN_PATTERN = /bot\d+:[A-Za-z0-9_-]{10,}/g;
const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s"'<>]+/gi;
const GEMINI_KEY_PATTERN = /AIza[0-9A-Za-z_-]{20,}/g;
const SECRET_ASSIGNMENT_PATTERN =
  /\b(api[_-]?key|apikey|token|password|secret)\b\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi;

/** Removes secrets from a string so it can be logged or shown to an operator. */
export function redactSecrets(text: string): string {
  return text
    .replace(BOT_TOKEN_PATTERN, "bot<redacted>")
    .replace(POSTGRES_URL_PATTERN, "postgresql://<redacted>")
    .replace(GEMINI_KEY_PATTERN, "AIza<redacted>")
    .replace(SECRET_ASSIGNMENT_PATTERN, "$1=<redacted>");
}

/**
 * Redacted error text. Useful when the message itself is safe to show (our own
 * validation messages); secrets are always removed.
 */
export function describeError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "unknown error";
  return redactSecrets(message);
}

function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Log-safe text. Database errors are reduced to their code, so no SQL text or
 * connection details can appear in a log line.
 */
export function safeErrorForLog(error: unknown): string {
  if (isDbConnectionError(error)) return "database connection error";

  const code = errorCode(error);
  // Prisma codes (P1001...) and Postgres SQLSTATEs (23505, 42P01...).
  if (code && (/^P\d{4}$/.test(code) || /^[0-9A-Z]{5}$/.test(code))) {
    return `database error code=${code}`;
  }

  return describeError(error).slice(0, 200);
}
