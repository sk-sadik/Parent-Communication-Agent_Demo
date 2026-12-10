// Reusable institute-type enforcement.
//
// The hard guarantee lives in PostgreSQL: the migration installs
// `enforce_institute_type()` and a BEFORE INSERT/UPDATE trigger on every
// SCHOOL-only table (Phase 2) and will do the same for COLLEGE-only tables
// (Phase 3). This module is the matching application-level check so callers can
// fail early with a clean 403 instead of surfacing a database error.
//
// Phase 4 builds the Fastify `requireType` preHandler on top of
// `assertInstituteType`.

import { prisma } from "../db/prisma.js";
import type { InstituteType } from "../generated/prisma/enums.js";

export class InstituteTypeError extends Error {
  readonly code = "forbidden";
  readonly instituteId: string;
  readonly expected: InstituteType;
  readonly actual: InstituteType | null;

  constructor(instituteId: string, expected: InstituteType, actual: InstituteType | null) {
    super(
      actual === null
        ? "Institute not found"
        : `This feature is only available for ${expected} institutes`,
    );
    this.name = "InstituteTypeError";
    this.instituteId = instituteId;
    this.expected = expected;
    this.actual = actual;
  }
}

/** The institute's type, or null when the institute does not exist. */
export async function getInstituteType(instituteId: string): Promise<InstituteType | null> {
  const institute = await prisma.institute.findUnique({
    where: { id: instituteId },
    select: { type: true },
  });
  return institute?.type ?? null;
}

/**
 * Throws InstituteTypeError unless the institute exists and has `expected`
 * type. Never returns the institute's name: callers must not leak another
 * tenant's details.
 */
export async function assertInstituteType(
  instituteId: string,
  expected: InstituteType,
): Promise<void> {
  const actual = await getInstituteType(instituteId);
  if (actual !== expected) {
    throw new InstituteTypeError(instituteId, expected, actual);
  }
}

/** True when the institute exists and has `expected` type. */
export async function isInstituteType(
  instituteId: string,
  expected: InstituteType,
): Promise<boolean> {
  return (await getInstituteType(instituteId)) === expected;
}
