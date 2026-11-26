// Escalation records for questions the AI must not answer: discipline, health,
// bullying, disputes, and anything outside the available school records.

import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma.js";
import type { ResolvedGuardian } from "./authorizationService.js";
import { recordAudit } from "./auditService.js";

const MAX_QUESTION = 500;

export interface CreateEscalationInput {
  actor: ResolvedGuardian;
  /** Only set when the child is known and already authorized for this guardian. */
  studentId: string | null;
  question: string;
  reason?: string;
}

export interface CreatedEscalation {
  id: string;
  studentId: string | null;
}

export async function createEscalation(
  input: CreateEscalationInput,
): Promise<CreatedEscalation> {
  const { actor } = input;

  // Never attach a child id the guardian is not verified for.
  const studentId =
    input.studentId && actor.studentIds.includes(input.studentId) ? input.studentId : null;
  const question = input.question.trim().slice(0, MAX_QUESTION);
  const id = randomUUID();

  // Retries (a sleeping database) must not create the same escalation twice.
  // An identical question from the same guardian that is still open and recent
  // reuses the existing record instead.
  const recent = await prisma.escalation.findFirst({
    where: {
      institute_id: actor.instituteId,
      guardian_id: actor.guardianId,
      question,
      status: "open",
      created_at: { gte: new Date(Date.now() - 5 * 60 * 1000) },
    },
    select: { id: true, student_id: true },
    orderBy: { created_at: "desc" },
  });
  if (recent) {
    return { id: recent.id, studentId: recent.student_id };
  }

  await prisma.escalation.create({
    data: {
      id,
      institute_id: actor.instituteId,
      guardian_id: actor.guardianId,
      student_id: studentId,
      question,
      status: "open",
    },
  });

  await recordAudit({
    instituteId: actor.instituteId,
    actorType: "guardian",
    actorId: actor.guardianId,
    action: "escalation.created",
    details: {
      channel: "telegram",
      escalation_id: id,
      question,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(studentId ? { student_id: studentId } : {}),
    },
  });

  return { id, studentId };
}
