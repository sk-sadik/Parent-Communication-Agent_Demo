// Kept for existing imports. The implementation lives in src/logging/errors.ts
// so the database scripts and the HTTP health route can share it.
export {
  describeError,
  redactSecrets,
  safeErrorForLog,
} from "../logging/errors.js";
