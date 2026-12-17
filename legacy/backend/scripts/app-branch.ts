// Guarded migration helper for the application branches (dev-split).
//
//   npm run db:migrate   print the target host, refuse production, then
//                        `prisma migrate deploy` (never `migrate dev`)
//
// Why: migrations must only ever run on the dev-split branch (or the test
// branch, via scripts/test-branch.ts). The production branch is off limits
// until the release phase. Printing the host every time makes an accidental
// `DIRECT_URL` swap visible before any DDL runs.
//
// Only hostnames are printed, never credentials or full connection strings.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env" });

type Command = "migrate" | "status";

const command = process.argv[2] as Command | undefined;
if (command !== "migrate" && command !== "status") {
  console.error("Usage: tsx scripts/app-branch.ts <migrate|status>");
  process.exit(1);
}

// The production compute endpoint. Deliberately a host prefix, not a secret.
const PRODUCTION_HOST = process.env.PRODUCTION_DB_HOST ?? "ep-green-firefly-be2jjnfi";

const directUrl = process.env.DIRECT_URL;
if (!directUrl) {
  console.error("DIRECT_URL is not set. Add the dev-split direct URL to backend/.env.");
  process.exit(1);
}

function hostOf(value: string): string {
  try {
    return new URL(value).host;
  } catch {
    console.error("DIRECT_URL is not a valid URL.");
    process.exit(1);
  }
}

const directHost = hostOf(directUrl);
const appHost = process.env.DATABASE_URL ? hostOf(process.env.DATABASE_URL) : null;

console.log(`[app-branch] DIRECT_URL host: ${directHost}`);
console.log(`[app-branch] DATABASE_URL host: ${appHost ?? "unset"}`);

if (directHost.includes(PRODUCTION_HOST) || appHost?.includes(PRODUCTION_HOST)) {
  console.error(
    `[app-branch] Refusing to run: this points at the production branch (${PRODUCTION_HOST}).`,
  );
  process.exit(1);
}

if (!directHost.includes("ep-dawn-hat-beqarf4u") && directHost !== "localhost" && directHost !== "127.0.0.1") {
  console.error(
    "[app-branch] Refusing to run: DIRECT_URL is not the known dev-split or a local database.",
  );
  console.error("[app-branch] Update the allow-list if the dev-split branch was recreated.");
  process.exit(1);
}

const prismaCli = "node_modules/prisma/build/index.js";
if (!existsSync(prismaCli)) {
  console.error(`Prisma CLI not found at ${prismaCli}. Run npm install first.`);
  process.exit(1);
}

const args = command === "status" ? ["migrate", "status"] : ["migrate", "deploy"];
const result = spawnSync(process.execPath, [prismaCli, ...args], { stdio: "inherit" });

process.exit(result.status ?? 1);
