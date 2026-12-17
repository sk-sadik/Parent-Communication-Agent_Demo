import { config as loadEnv } from "dotenv";
import { defineConfig } from "vitest/config";

// Tests never run against the demo database. They use the dedicated test
// branch (TEST_DATABASE_URL), which is a copy of the demo branch that the test
// suite is free to seed, mutate and inspect.
//
// `DATABASE_URL` is what the application reads at runtime, so for tests we
// point it at the test branch here (config + globalSetup) and through
// `test.env` (worker processes).
loadEnv({ path: ".env" });

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error(
    "TEST_DATABASE_URL is required to run the backend tests. " +
      "Point it at the dedicated Neon test branch; never at the demo branch.",
  );
}

const testHost = new URL(testUrl).host;
const appHost = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).host : null;
if (appHost && testHost === appHost) {
  throw new Error(
    `TEST_DATABASE_URL points at the application database (${testHost}). ` +
      "Use the dedicated test branch instead.",
  );
}

process.env.DATABASE_URL = testUrl;

export default defineConfig({
  test: {
    env: { DATABASE_URL: testUrl },
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup-ai.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // The tests read one shared database; avoid concurrent writers.
    fileParallelism: false,
  },
});
