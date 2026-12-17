// Central authorization service.
//
// Every future data access must go through this module: telegram chat_id ->
// guardian -> allowed students, always inside one institute.
// Teachers use dashboard authentication (JWT), not Telegram.
// Nothing here talks to Telegram, so it can be unit tested directly.

import { prisma } from "../db/prisma.js";
import type { Language } from "../generated/prisma/enums.js";

export interface AuthorizedStudent {
  id: string;
  name: string;
  class: string;
  roll_number: string;
  institute_id: string;
}

export interface ResolvedGuardian {
  kind: "guardian";
  guardianId: string;
  instituteId: string;
  name: string;
  language: Language;
  studentIds: string[];
}

export interface ResolvedTeacher {
  kind: "teacher";
  teacherId: string;
  instituteId: string;
  name: string;
  assignedClasses: string[];
  /** Phase 2: class ids from TeacherClass, when the caller resolved them. */
  classIds?: string[];
}

export type ResolvedActor = ResolvedGuardian | ResolvedTeacher;

export class AuthorizationError extends Error {
  readonly code = "forbidden";

  constructor(message = "Not authorized") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export async function resolveActorByChatId(chatId: string): Promise<ResolvedActor | null> {
  const guardian = await prisma.guardian.findUnique({
    where: { telegram_chat_id: chatId },
    include: {
      links: {
        where: { verified: true },
        include: { student: true },
      },
    },
  });

  if (guardian) {
    // Defence in depth: only verified links that also agree on the institute
    // count as authorized, even if a bad row slipped into the database.
    const studentIds = [
      ...new Set(
        guardian.links
          .filter(
            (link) =>
              link.institute_id === guardian.institute_id &&
              link.student.institute_id === guardian.institute_id,
          )
          .map((link) => link.student_id),
      ),
    ].sort();

    return {
      kind: "guardian",
      guardianId: guardian.id,
      instituteId: guardian.institute_id,
      name: guardian.name,
      language: guardian.language,
      studentIds,
    };
  }

  // Teachers no longer use Telegram; they use the dashboard with JWT auth.
  return null;
}

export async function getAuthorizedStudentIds(chatId: string): Promise<string[]> {
  const actor = await resolveActorByChatId(chatId);
  if (!actor || actor.kind !== "guardian") return [];
  return actor.studentIds;
}

export async function getAuthorizedStudents(chatId: string): Promise<AuthorizedStudent[]> {
  const actor = await resolveActorByChatId(chatId);
  if (!actor || actor.kind !== "guardian" || actor.studentIds.length === 0) return [];

  const students = await prisma.student.findMany({
    where: {
      id: { in: actor.studentIds },
      institute_id: actor.instituteId,
    },
    orderBy: { name: "asc" },
  });

  return students.map((student) => ({
    id: student.id,
    name: student.name,
    class: student.class,
    roll_number: student.roll_number,
    institute_id: student.institute_id,
  }));
}

export async function isStudentAuthorized(chatId: string, studentId: string): Promise<boolean> {
  const students = await getAuthorizedStudents(chatId);
  return students.some((student) => student.id === studentId);
}

function nameMentioned(text: string, name: string): boolean {
  const lower = text.toLowerCase();
  const parts = new Set([name, name.split(/\s+/)[0] ?? ""]);

  for (const part of parts) {
    if (part.length < 3) continue;
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Letter boundaries work for Latin and Telugu script.
    if (new RegExp(`(^|[^\\p{L}])${escaped}([^\\p{L}]|$)`, "iu").test(lower)) {
      return true;
    }
  }
  return false;
}

/**
 * True when the question names a student in the same institute that this
 * guardian is not allowed to see. The parent is refused instead of being
 * answered for a different child.
 */
export async function mentionsUnauthorizedStudent(
  actor: ResolvedGuardian,
  question: string,
): Promise<boolean> {
  const text = question.trim();
  if (!text) return false;

  const others = await prisma.student.findMany({
    where: { institute_id: actor.instituteId, id: { notIn: actor.studentIds } },
    select: { name: true },
  });

  return others.some((student) => nameMentioned(text, student.name));
}

export async function requireStudentAccess(
  chatId: string,
  studentId: string,
): Promise<AuthorizedStudent> {
  const students = await getAuthorizedStudents(chatId);
  const student = students.find((candidate) => candidate.id === studentId);
  if (!student) {
    throw new AuthorizationError("Guardian is not allowed to access this student");
  }
  return student;
}

export async function getAuthorizedClasses(chatId: string): Promise<string[]> {
  const actor = await resolveActorByChatId(chatId);
  if (!actor || actor.kind !== "teacher") return [];
  return actor.assignedClasses;
}

export async function isClassAuthorized(chatId: string, className: string): Promise<boolean> {
  const classes = await getAuthorizedClasses(chatId);
  return classes.includes(className);
}

export async function requireClassAccess(chatId: string, className: string): Promise<void> {
  const allowed = await isClassAuthorized(chatId, className);
  if (!allowed) {
    throw new AuthorizationError("Teacher is not assigned to this class");
  }
}

/** Pure class check for a teacher actor already resolved by JWT. */
export function assertClassAccess(actor: ResolvedTeacher, className: string): void {
  if (!actor.assignedClasses.includes(className)) {
    throw new AuthorizationError("Teacher is not assigned to this class");
  }
}

export interface ClassTeacher {
  id: string;
  name: string;
  assignedClass: string | null;
}

/**
 * The teacher responsible for a class, always inside one institute. Used to
 * route a parent's escalation; no other class's teacher can match.
 *
 * Phase 2: TeacherClass is the source of truth. Teacher.assigned_class is still
 * read as a fallback for rows that predate the backfill.
 */
export async function getTeacherForClass(
  instituteId: string,
  className: string,
): Promise<ClassTeacher | null> {
  const link = await prisma.teacherClass.findFirst({
    where: { institute_id: instituteId, class: { name: className } },
    include: { teacher: true },
    orderBy: { created_at: "asc" },
  });

  if (link) {
    return {
      id: link.teacher.id,
      name: link.teacher.name,
      assignedClass: className,
    };
  }

  const teacher = await prisma.teacher.findFirst({
    where: { institute_id: instituteId, assigned_class: className },
    orderBy: { created_at: "asc" },
  });
  if (!teacher) return null;

  return {
    id: teacher.id,
    name: teacher.name,
    assignedClass: teacher.assigned_class,
  };
}

export interface ClassStudent {
  id: string;
  name: string;
  class: string;
}

/** Students in the teacher's own classes, scoped by the same institute. */
export async function getStudentsForClasses(
  instituteId: string,
  classes: readonly string[],
): Promise<ClassStudent[]> {
  if (classes.length === 0) return [];

  const students = await prisma.student.findMany({
    where: { institute_id: instituteId, class: { in: [...classes] } },
    orderBy: [{ class: "asc" }, { name: "asc" }],
    select: { id: true, name: true, class: true },
  });

  return students.map((student) => ({
    id: student.id,
    name: student.name,
    class: student.class,
  }));
}

/**
 * Create a ResolvedTeacher from JWT payload for dashboard routes.
 */
export function createResolvedTeacherFromJwt(payload: {
  teacherId: string;
  instituteId: string;
  name: string;
  assignedClass?: string;
}): ResolvedTeacher {
  return {
    kind: "teacher",
    teacherId: payload.teacherId,
    instituteId: payload.instituteId,
    name: payload.name,
    assignedClasses: payload.assignedClass ? [payload.assignedClass] : [],
  };
}

export interface TeacherClassScope {
  classIds: string[];
  classNames: string[];
}

/**
 * The classes a teacher is responsible for, resolved from TeacherClass and
 * scoped to one institute. Falls back to the legacy Teacher.assigned_class
 * string when a teacher has no TeacherClass rows yet (pre-Phase 2 data).
 *
 * This is read on every dashboard request instead of being trusted from the
 * JWT: a class assignment change takes effect immediately, and a stale token
 * cannot widen a teacher's scope.
 */
export async function getTeacherClassScope(
  instituteId: string,
  teacherId: string,
): Promise<TeacherClassScope> {
  const links = await prisma.teacherClass.findMany({
    where: { institute_id: instituteId, teacher_id: teacherId },
    include: { class: { select: { id: true, name: true } } },
  });

  if (links.length > 0) {
    return {
      classIds: [...new Set(links.map((link) => link.class_id))].sort(),
      classNames: [...new Set(links.map((link) => link.class.name))].sort(),
    };
  }

  const teacher = await prisma.teacher.findFirst({
    where: { id: teacherId, institute_id: instituteId },
    select: { assigned_class: true },
  });
  const legacyClass = teacher?.assigned_class;
  if (!legacyClass) return { classIds: [], classNames: [] };

  const cls = await prisma.class.findFirst({
    where: { institute_id: instituteId, name: legacyClass },
    select: { id: true },
  });

  return {
    classIds: cls ? [cls.id] : [],
    classNames: [legacyClass],
  };
}

/**
 * ResolvedTeacher built from a verified JWT payload, with the teacher's current
 * classes attached. Services that already accept ResolvedTeacher (announcements,
 * escalations, fee reminders) therefore see every class the teacher owns.
 */
export async function resolveTeacherActorFromJwt(payload: {
  teacherId: string;
  instituteId: string;
  name: string;
  assignedClass?: string;
}): Promise<ResolvedTeacher> {
  const scope = await getTeacherClassScope(payload.instituteId, payload.teacherId);
  return {
    kind: "teacher",
    teacherId: payload.teacherId,
    instituteId: payload.instituteId,
    name: payload.name,
    // Keep the legacy claim in the list when TeacherClass has no rows yet.
    assignedClasses:
      scope.classNames.length > 0
        ? scope.classNames
        : createResolvedTeacherFromJwt(payload).assignedClasses,
    classIds: scope.classIds,
  };
}
