// Consent for the demo. One append-only table; the latest row per guardian and
// category is the current state. There is no update or delete path.
//
// Every enforcement point asks `hasConsent(...)`; nothing else reads the table
// to decide whether data may be answered or a message delivered.

import { prisma } from "../db/prisma.js";
import type {
  ConsentCategory,
  ConsentSource,
  ConsentStatus,
} from "../generated/prisma/enums.js";
import { recordAudit } from "./auditService.js";

export const CONSENT_VERSION = "demo-v1";

export const CONSENT_CATEGORIES = [
  "data_processing",
  "announcements",
  "fee_alerts",
] as const satisfies readonly ConsentCategory[];

export type ConsentState = "granted" | "withdrawn" | "none";

export type ConsentStateByCategory = Record<ConsentCategory, ConsentState>;

const EMPTY_STATE: ConsentStateByCategory = {
  data_processing: "none",
  announcements: "none",
  fee_alerts: "none",
};

export interface RecordConsentInput {
  instituteId: string;
  guardianId: string;
  status: ConsentStatus;
  source: ConsentSource;
  categories?: readonly ConsentCategory[];
}

/**
 * Appends one row per category. The current state is the latest row, so a
 * grant/withdraw cycle is a new row, never an edit.
 */
export async function recordConsent(input: RecordConsentInput): Promise<void> {
  const categories = input.categories ?? CONSENT_CATEGORIES;
  if (categories.length === 0) return;

  await prisma.consentRecord.createMany({
    data: categories.map((category) => ({
      institute_id: input.instituteId,
      guardian_id: input.guardianId,
      category,
      status: input.status,
      consent_version: CONSENT_VERSION,
      source: input.source,
    })),
  });

  await recordAudit({
    instituteId: input.instituteId,
    actorType: "guardian",
    actorId: input.guardianId,
    action: "consent.recorded",
    details: {
      categories: categories.join(","),
      status: input.status,
      consent_version: CONSENT_VERSION,
      source: input.source,
    },
  });
}

/** Latest state per category; absent categories are "none". */
export async function getConsentState(
  instituteId: string,
  guardianId: string,
): Promise<ConsentStateByCategory> {
  const rows = await prisma.consentRecord.findMany({
    where: { institute_id: instituteId, guardian_id: guardianId },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: { category: true, status: true },
  });

  const state: ConsentStateByCategory = { ...EMPTY_STATE };
  const seen = new Set<ConsentCategory>();

  for (const row of rows) {
    if (seen.has(row.category)) continue;
    state[row.category] = row.status;
    seen.add(row.category);
  }

  return state;
}

/**
 * The one check used by every enforcement point. A missing row means no
 * consent; only the latest granted row allows the category.
 */
export async function hasConsent(
  instituteId: string,
  guardianId: string,
  category: ConsentCategory,
): Promise<boolean> {
  const latest = await prisma.consentRecord.findFirst({
    where: { institute_id: instituteId, guardian_id: guardianId, category },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: { status: true },
  });

  return latest?.status === "granted";
}

/** True when the guardian has never made a consent choice. */
export async function hasNoConsentChoice(
  instituteId: string,
  guardianId: string,
): Promise<boolean> {
  const count = await prisma.consentRecord.count({
    where: { institute_id: instituteId, guardian_id: guardianId },
  });
  return count === 0;
}
