// Database error classification and one safe retry.
//
// A hosted Postgres (for example a free-tier Neon database) can be asleep or
// briefly unreachable. Those errors are retried once after a short pause; any
// other error is rethrown immediately. The retry stays safe because every
// Phase 2-5 write is idempotent (conditional claim, unique key or transaction).

const CONNECTION_CODES = new Set([
  "P1001", // can't reach the database server
  "P1002", // database server timeout
  "P1008", // operation timed out
  "P1017", // server has closed the connection
  "P2024", // pool timeout
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

const CONNECTION_PATTERN =
  /can'?t reach database server|can not reach database server|connection (terminated|closed|reset|refused)|server has closed the connection|timed out fetching a new connection|connection pool|socket disconnected|too many connections|econnreset|etimedout|econnrefused|enotfound|eai_again/i;

function codeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

/**
 * True for connection/timeout failures (sleeping database, dropped socket,
 * pool timeout). Used both for the retry decision and for the user-facing
 * "please try again in a moment" reply.
 */
export function isDbConnectionError(error: unknown): boolean {
  const code = codeOf(error);
  if (code && CONNECTION_CODES.has(code.toUpperCase())) return true;
  return CONNECTION_PATTERN.test(messageOf(error));
}

export interface DbRetryOptions {
  /** Extra attempts after the first one. Default 1 (so two attempts total). */
  retries?: number;
  delayMs?: number;
}

/**
 * Runs a database operation and retries only connection-class failures, once by
 * default. Non-connection errors (validation, authorization, constraints) are
 * never retried: they would fail again and could hide a real bug.
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: DbRetryOptions = {},
): Promise<T> {
  const retries = options.retries ?? 1;
  const delayMs = options.delayMs ?? 750;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !isDbConnectionError(error)) throw error;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }

  throw lastError;
}
