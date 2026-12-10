// Guarded helpers for the dedicated Neon TEST branch.
//
// The Vitest suite runs against TEST_DATABASE_URL (wired up in vitest.config.ts).
// These commands keep that branch in shape without ever touching the app
// database:
//
//   npm run db:test:migrate   apply every migration to the test branch
//   npm run db:test:reset     drop the test schema, reapply migrations, re-seed
//
// `reset` is destructive by design (it drops the test schema). Prisma Migrate
// refuses it for AI agents unless the user consents, so run it yourself or
// invite the agent to run it with
//   PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION="<your exact consent message>".
// `migrate` is non-destructive and is the default for an agent.
//
// Safety: the test host must be set, must parse, and must differ from the app
// host in DATABASE_URL. Only hostnames are printed, never credentials.
//
// The Neon MCP also exposes `reset_from_parent` (branch br-curly-dawn-ben6syxq
// in project parent-agent-demo) for a true copy of the parent branch. Prefer
// that when you specifically want the production snapshot; `db:test:reset`
// gives the suite a clean, deterministic fixture instead.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env" });

type Command = "migrate" | "reset";

const command = process.argv[2] as Command | undefined;
if (command !== "migrate" && command !== "reset") {
  console.error("Usage: tsx scripts/test-branch.ts <migrate|reset>");
  process.exit(1);
}

const testUrl = process.env.TEST_DATABASE_URL;
const appUrl = process.env.DATABASE_URL;

if (!testUrl) {
  console.error("TEST_DATABASE_URL is not set. Add the test branch URL to backend/.env.");
  process.exit(1);
}

function hostOf(value: string, label: string): string {
  try {
    return new URL(value).host;
  } catch {
    console.error(`${label} is not a valid URL.`);
    process.exit(1);
  }
}

const testHost = hostOf(testUrl, "TEST_DATABASE_URL");
const appHost = appUrl ? hostOf(appUrl, "DATABASE_URL") : null;

if (appHost && testHost === appHost) {
  console.error(
    `Refusing to run: TEST_DATABASE_URL points at the application database (${testHost}).`,
  );
  process.exit(1);
}

// Prisma CLI uses DIRECT_URL; for the test branch that is the same host without
// the pooler suffix.
const testDirectUrl = testUrl.replace("-pooler", "");

const prismaCli = "node_modules/prisma/build/index.js";
if (!existsSync(prismaCli)) {
  console.error(`Prisma CLI not found at ${prismaCli}. Run npm install first.`);
  process.exit(1);
}

const args =
  command === "reset"
    ? ["migrate", "reset", "--force"]
    : ["migrate", "deploy"];

console.log(`[test-branch] ${command} on ${testHost} (app database: ${appHost ?? "unset"})`);

const result = spawnSync(process.execPath, [prismaCli, ...args], {
  stdio: "inherit",
  env: { ...process.env, DIRECT_URL: testDirectUrl },
});

if (result.status !== 0) {
  console.error(`[test-branch] ${command} failed.`);
  process.exit(result.status ?? 1);
}

console.log(
  command === "reset"
    ? "[test-branch] reset complete; the suite seeds itself on the next run."
    : "[test-branch] migrations applied.",
);
