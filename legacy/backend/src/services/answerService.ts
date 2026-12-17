// Question answering.
//
// Simple lookups (attendance, fees, announcements) stay deterministic. Marks and
// progress questions get the Phase 3 facts plus a validated AI explanation.
// Sensitive or unsupported questions become an escalation for a teacher.
//
// Telegram-independent: the bot calls these functions and only sends the text.

import type { Language } from "../generated/prisma/enums.js";
import { explain } from "../ai/explanationService.js";
import { messages } from "../telegram/messages.js";
import {
  announcementsReply,
  attendanceReply,
  feesReply,
  groundedMarksReply,
  groundedProgressReply,
  marksReply,
  progressReply,
} from "../telegram/replies.js";
import { classifyQuestion, isGreeting, type QuestionCategory } from "./classifier.js";
import {
  AuthorizationError,
  getAuthorizedStudents,
  mentionsUnauthorizedStudent,
  resolveActorByChatId,
  type AuthorizedStudent,
  type ResolvedGuardian,
} from "./authorizationService.js";
import { recordAudit } from "./auditService.js";
import { hasConsent } from "./consentService.js";
import { createEscalation } from "./escalationService.js";
import { routeQuestion } from "./routing.js";
import {
  loadAnnouncementFacts,
  loadAttendanceFacts,
  loadFeeFacts,
  loadMarksFacts,
} from "./studentDataService.js";

export type AnswerKind =
  | "answer"
  | "choose_child"
  | "consent_required"
  | "escalated"
  | "other"
  | "no_data"
  | "no_children"
  | "forbidden"
  | "unknown"
  | "teacher";

export interface AnswerOption {
  studentId: string;
  name: string;
}

export interface AnswerResult {
  kind: AnswerKind;
  category: QuestionCategory;
  text: string;
  studentId?: string;
  options?: AnswerOption[];
  /** Set when a teacher escalation was created, so the bot can notify them. */
  escalationId?: string;
}

function auditQuestion(
  actor: ResolvedGuardian,
  category: QuestionCategory,
  text: string,
  studentId?: string,
): Promise<void> {
  return recordAudit({
    instituteId: actor.instituteId,
    actorType: "guardian",
    actorId: actor.guardianId,
    action: "question.received",
    details: {
      channel: "telegram",
      category,
      // Audit hygiene: keep the shape of the event, never the parent's words or
      // any identifier beyond the synthetic guardian/student ids.
      question_chars: text.length,
      ...(studentId ? { student_id: studentId } : {}),
    },
  });
}

function auditAnswer(
  actor: ResolvedGuardian,
  category: QuestionCategory,
  text: string,
  studentId?: string,
  aiUsed?: boolean,
): Promise<void> {
  return recordAudit({
    instituteId: actor.instituteId,
    actorType: "guardian",
    actorId: actor.guardianId,
    action: "answer.sent",
    details: {
      channel: "telegram",
      category,
      answer_chars: text.length,
      ...(studentId ? { student_id: studentId } : {}),
      ...(aiUsed === undefined ? {} : { ai_used: aiUsed }),
    },
  });
}

/**
 * Finds the child named in the message, if any. Matching is deliberately
 * simple (full name or first name) so the demo never guesses between children.
 */
function matchStudent(
  question: string,
  students: readonly AuthorizedStudent[],
): AuthorizedStudent | null {
  const text = question.toLowerCase();
  const matches = students.filter((student) => {
    const full = student.name.toLowerCase();
    const first = full.split(/\s+/)[0] ?? "";
    return text.includes(full) || (first.length >= 3 && text.includes(first));
  });

  return matches.length === 1 ? (matches[0] ?? null) : null;
}

async function answerForStudent(
  chatId: string,
  guardian: ResolvedGuardian,
  category: Exclude<QuestionCategory, "other">,
  studentId: string,
  questionText: string,
): Promise<AnswerResult> {
  const language: Language = guardian.language;

  let text = "";
  let kind: AnswerKind = "answer";
  let aiUsed: boolean | undefined;

  try {
    // Every loader starts with requireStudentAccess, so the student id can
    // never widen access, even when it arrives from callback data.
    switch (category) {
      case "attendance": {
        const facts = await loadAttendanceFacts(chatId, studentId);
        if (facts.summary) {
          text = attendanceReply(facts.student, facts.summary, language);
        } else {
          text = messages.noData(category, facts.student.name, language);
          kind = "no_data";
        }
        break;
      }

      case "marks": {
        const facts = await loadMarksFacts(chatId, studentId);
        if (!facts.summary) {
          text = messages.noData(category, facts.student.name, language);
          kind = "no_data";
          break;
        }

        const explained = await explain({
          guardianId: guardian.guardianId,
          language,
          focus: "marks",
          marks: facts.summary,
          attendance: null,
        });

        if (explained.explanation) {
          text = groundedMarksReply(facts.student, facts.summary, explained.explanation, language);
          aiUsed = true;
        } else {
          // Never change the Phase 3 deterministic answer.
          text = marksReply(facts.student, facts.summary, language);
          aiUsed = false;
        }
        break;
      }

      case "progress": {
        const marksFacts = await loadMarksFacts(chatId, studentId);
        if (!marksFacts.summary) {
          text = messages.noData("marks", marksFacts.student.name, language);
          kind = "no_data";
          break;
        }

        const attendanceFacts = await loadAttendanceFacts(chatId, studentId);
        const explained = await explain({
          guardianId: guardian.guardianId,
          language,
          focus: "progress",
          marks: marksFacts.summary,
          attendance: attendanceFacts.summary,
        });

        if (explained.explanation) {
          text = groundedProgressReply(
            marksFacts.student,
            marksFacts.summary,
            attendanceFacts.summary,
            explained.explanation,
            language,
          );
          aiUsed = true;
        } else {
          text = progressReply(
            marksFacts.student,
            marksFacts.summary,
            attendanceFacts.summary,
            language,
          );
          aiUsed = false;
        }
        break;
      }

      case "fees": {
        const facts = await loadFeeFacts(chatId, studentId);
        text = feesReply(facts.student, facts.summary, facts.referenceDate, language);
        break;
      }

      case "announcements": {
        const facts = await loadAnnouncementFacts(chatId, studentId);
        text = announcementsReply(
          facts.student,
          facts.announcements,
          facts.referenceDate,
          language,
        );
        break;
      }
    }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      // A forged callback or a student id from another family: return no data.
      await recordAudit({
        instituteId: guardian.instituteId,
        actorType: "guardian",
        actorId: guardian.guardianId,
        action: "answer.denied",
        details: { channel: "telegram", category, student_id: studentId },
      });
      return {
        kind: "forbidden",
        category,
        text: messages.notAllowed(language),
      };
    }
    throw error;
  }

  if (questionText.trim()) {
    await auditQuestion(guardian, category, questionText, studentId);
  }
  await auditAnswer(guardian, category, text, studentId, aiUsed);

  return { kind, category, text, studentId };
}

/**
 * Main entry point for a free-text question from a linked guardian.
 */
export async function answerQuestion(
  chatId: string,
  question: string,
): Promise<AnswerResult> {
  const actor = await resolveActorByChatId(chatId);

  if (!actor) {
    return { kind: "unknown", category: "other", text: messages.unknownChat() };
  }

  if (actor.kind === "teacher") {
    return { kind: "teacher", category: "other", text: messages.teacherPlaceholder() };
  }

  // A short greeting is answered directly. It needs no data consent and must
  // never create a teacher escalation. Data words still win: "Hi, attendance?"
  // is classified as attendance below.
  if (isGreeting(question) && classifyQuestion(question) === "other") {
    const text = messages.greeting(actor.name, actor.language);
    await auditQuestion(actor, "other", question);
    await auditAnswer(actor, "other", text);
    return { kind: "answer", category: "other", text };
  }

  const decision = routeQuestion(question);
  const category = decision.category;

  // One central consent check: no guardian data is retrieved, explained or
  // forwarded to a teacher until the guardian has agreed to data processing.
  if (!(await hasConsent(actor.instituteId, actor.guardianId, "data_processing"))) {
    await recordAudit({
      instituteId: actor.instituteId,
      actorType: "guardian",
      actorId: actor.guardianId,
      action: "answer.blocked",
      details: { channel: "telegram", category, reason: "no_consent" },
    });
    return {
      kind: "consent_required",
      category,
      text: messages.consentRequired(actor.language),
    };
  }

  const students = await getAuthorizedStudents(chatId);

  if (students.length === 0) {
    const text = messages.noChildren(actor.language);
    await auditQuestion(actor, category, question);
    await auditAnswer(actor, category, text);
    return { kind: "no_children", category, text };
  }

  if (decision.route === "escalate") {
    // Sensitive or unsupported: never answered by AI. A teacher gets the record.
    const named = matchStudent(question, students);
    const student = named ?? (students.length === 1 ? students[0] : null);
    const text = messages.escalated(actor.language);

    await auditQuestion(actor, category, question, student?.id);
    const escalation = await createEscalation({
      actor,
      studentId: student?.id ?? null,
      question,
      reason: decision.sensitiveReason,
    });
    await auditAnswer(actor, category, text, student?.id);

    return {
      kind: "escalated",
      category,
      text,
      studentId: student?.id,
      escalationId: escalation.id,
    };
  }

  const matched = matchStudent(question, students);

  // A parent asking about another family's child by name is refused, never
  // silently answered for their own child.
  if (!matched && (await mentionsUnauthorizedStudent(actor, question))) {
    const text = messages.notAllowed(actor.language);
    await recordAudit({
      instituteId: actor.instituteId,
      actorType: "guardian",
      actorId: actor.guardianId,
      action: "answer.denied",
      details: { channel: "telegram", category, reason: "other_child_named" },
    });
    return { kind: "forbidden", category, text };
  }

  if (!matched && students.length > 1) {
    const text = messages.chooseChild(actor.language);
    await auditQuestion(actor, category, question);
    return {
      kind: "choose_child",
      category,
      text,
      options: students.map((student) => ({ studentId: student.id, name: student.name })),
    };
  }

  const student = matched ?? students[0];
  if (!student) {
    const text = messages.noChildren(actor.language);
    await auditQuestion(actor, category, question);
    await auditAnswer(actor, category, text);
    return { kind: "no_children", category, text };
  }

  // At this point the route is deterministic or AI, never escalate.
  const answerCategory = category === "other" ? "marks" : category;
  return answerForStudent(chatId, actor, answerCategory, student.id, question);
}

/**
 * Used by the inline child buttons. The student id is untrusted input, so the
 * loader's authorization check decides whether anything is returned.
 */
export async function answerQuestionForStudent(
  chatId: string,
  studentId: string,
  category: Exclude<QuestionCategory, "other">,
): Promise<AnswerResult> {
  const actor = await resolveActorByChatId(chatId);

  if (!actor) {
    return { kind: "unknown", category, text: messages.unknownChat() };
  }
  if (actor.kind === "teacher") {
    return { kind: "teacher", category, text: messages.teacherPlaceholder() };
  }

  // Same central check as answerQuestion: a forged or stale inline button
  // cannot bypass consent.
  if (!(await hasConsent(actor.instituteId, actor.guardianId, "data_processing"))) {
    await recordAudit({
      instituteId: actor.instituteId,
      actorType: "guardian",
      actorId: actor.guardianId,
      action: "answer.blocked",
      details: { channel: "telegram", category, reason: "no_consent" },
    });
    return {
      kind: "consent_required",
      category,
      text: messages.consentRequired(actor.language),
    };
  }

  return answerForStudent(chatId, actor, category, studentId, "");
}
