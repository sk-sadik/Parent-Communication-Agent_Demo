import { seed } from "../prisma/seed.js";
import { prisma } from "../src/db/prisma.js";

// Tests run against the dedicated Neon test branch, never the demo database.
// vitest.config.ts points DATABASE_URL at TEST_DATABASE_URL; the host is
// printed (never credentials) so a misconfigured run is visible immediately.
export default async function globalSetup(): Promise<void> {
  const host = new URL(process.env.DATABASE_URL ?? "").host;
  if (!host) throw new Error("DATABASE_URL is not set for the test run");
  console.log(`[tests] database host: ${host}`);

  try {
    // Seeding is idempotent: it upserts the demo fixture on the test branch.
    await seed();
  } finally {
    await prisma.$disconnect();
  }
}
