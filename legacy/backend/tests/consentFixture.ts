// Test helper: grant every consent category for the given guardians.
//
// Consent is append-only, so this only ever inserts rows. Tests that exercise a
// missing or withdrawn consent delete the guardian (and therefore the rows) in
// their own fixture reset.

import { prisma } from "../src/db/prisma.js";
import { CONSENT_CATEGORIES, CONSENT_VERSION } from "../src/services/consentService.js";

export async function grantAllConsent(
  instituteId: string,
  guardianIds: readonly string[],
): Promise<void> {
  if (guardianIds.length === 0) return;

  await prisma.consentRecord.createMany({
    data: guardianIds.flatMap((guardianId) =>
      CONSENT_CATEGORIES.map((category) => ({
        institute_id: instituteId,
        guardian_id: guardianId,
        category,
        status: "granted" as const,
        consent_version: CONSENT_VERSION,
        source: "telegram_command" as const,
      })),
    ),
  });
}
