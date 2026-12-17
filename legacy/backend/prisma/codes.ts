// Prints only the demo activation codes and who they belong to.
//
// Deliberately never prints the database URL, host, user or password. Use it
// after `npm run db:reset` (or `npm run db:seed`) before a demo.

import { prisma } from "../src/db/prisma.js";
import { safeErrorForLog } from "../src/logging/errors.js";

async function main(): Promise<void> {
  const codes = await prisma.activationCode.findMany({
    orderBy: { code: "asc" },
    include: { guardian: true, teacher: true },
  });

  console.log("\nDemo activation codes\n");
  for (const row of codes) {
    const owner = row.guardian?.name ?? row.teacher?.name ?? "(no target)";
    console.log(`  ${row.code.padEnd(14)} ${row.role.padEnd(8)} ${owner}`);
  }
  console.log("\nSend: /start CODE\n");
}

try {
  await main();
} catch (error) {
  console.error(`Could not read activation codes: ${safeErrorForLog(error)}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
