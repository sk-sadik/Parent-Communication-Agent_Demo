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

/** Features available per institute type. */
export type InstituteFeature =
  | "announcements"
  | "attendance"
  | "marks"
  | "fees"
  | "escalations"
  | "subjects"
  | "assessments"
  | "homework"
  | "classroomReports"
  | "cgpa"
  | "semesters"
  | "events"
  | "placement";

export const FEATURES: Record<InstituteType, InstituteFeature[]> = {
  SCHOOL: [
    "announcements",
    "attendance",
    "marks",
    "fees",
    "escalations",
    "subjects",
    "assessments",
    "homework",
    "classroomReports",
  ],
  COLLEGE: [
    "announcements",
    "attendance",
    "marks",
    "fees",
    "escalations",
    "cgpa",
    "semesters",
    "events",
    "placement",
  ],
};

/** Features available for an institute type. */
export function getFeatures(instituteType: InstituteType): InstituteFeature[] {
  return FEATURES[instituteType] ?? [];
}

/** Throws InstituteTypeError unless the institute exists and has `expected` type. */
export async function requireType(
  instituteId: string,
  expected: InstituteType,
): Promise<void> {
  return assertInstituteType(instituteId, expected);
}

/** Error code returned to the dashboard when a route is guarded by typeGuard. */
export function typeGuardErrorCode(expected: InstituteType): string {
  return expected === "SCHOOL" ? "school_only" : "college_only";
}

export interface TeacherRequest {
  teacher?: { instituteId?: string };
}

export interface GuardReply {
  code(statusCode: number): { send(body: unknown): unknown };
}

/**
 * Fastify preHandler that refuses a teacher whose institute is not of the
 * expected type. Must run after verifyTeacher (so request.teacher is set).
 * Returns 403 with `school_only` / `college_only`, never a stack trace.
 */
export function typeGuard(expected: InstituteType) {
  const errorCode = typeGuardErrorCode(expected);
  return async (request: TeacherRequest, reply: GuardReply): Promise<unknown> => {
    const instituteId = request.teacher?.instituteId;
    if (!instituteId) {
      return reply.code(401).send({ ok: false, error: "unauthorized" });
    }
    try {
      await requireType(instituteId, expected);
      return undefined;
    } catch (error) {
      if (error instanceof InstituteTypeError) {
        return reply.code(403).send({ ok: false, error: errorCode });
      }
      throw error;
    }
  };
}
