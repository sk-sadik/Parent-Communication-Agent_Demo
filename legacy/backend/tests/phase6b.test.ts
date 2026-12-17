// Phase 6b: consent and privacy.
//
// The demo stores consent as an append-only log. These tests cover the central
// check, every delivery path that must respect it, and audit hygiene.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import {
  resolveActorByChatId,
  type ResolvedTeacher,
} from "../src/services/authorizationService.js";
import { approveAndDeliverAnnouncement, createAnnouncementDraft } from "../src/services/announcementService.js";
import { answerQuestion } from "../src/services/answerService.js";
import {
  CONSENT_CATEGORIES,
  CONSENT_VERSION,
  getConsentState,
  hasConsent,
  recordConsent,
} from "../src/services/consentService.js";
import { replyToEscalation } from "../src/services/escalationWorkflowService.js";
import { triggerFeeReminders } from "../src/services/feeReminderService.js";
import { messages } from "../src/telegram/messages.js";
import { grantAllConsent } from "./consentFixture.js";
import { FakeNotificationChannel } from "./fakeChannel.js";

const INST = "inst-test-p6b";
const GUARDIAN = "gdn-p6b-a";
const CHAT_PARENT = "p6b-parent-a";
const STUDENT = "stu-p6b-a";
const TEACHER = "tch-p6b-a";
const CHAT_TEACHER = "p6b-teacher-a";

function day(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

async function teacher(): Promise<ResolvedTeacher> {
  const actor = await resolveActorByChatId(CHAT_TEACHER);
  if (!actor || actor.kind !== "teacher") throw new Error("expected a teacher actor");
  return actor;
}

async function resetFixtures(): Promise<void> {
  await prisma.institute.deleteMany({ where: { id: INST } });
  await prisma.institute.create({ data: { id: INST, name: "Phase 6b Institute (synthetic)", type: "SCHOOL" } });

  await prisma.teacher.create({
    data: {
      id: TEACHER,
      institute_id: INST,
      name: "Test Teacher 6b",
      assigned_class: "5B",
      email: "teacher6b@test.edu",
      password_hash: "hash",
    },
  });

  await prisma.student.create({
    data: {
      id: STUDENT,
      institute_id: INST,
      name: "Aarav Sixb",
      class: "5B",
      roll_number: "5B-01",
    },
  });

  await prisma.guardian.create({
    data: {
      id: GUARDIAN,
      institute_id: INST,
      name: "Consent Parent",
      language: "en",
      telegram_chat_id: CHAT_PARENT,
    },
  });

  await prisma.guardianStudentLink.create({
    data: {
      id: "lnk-p6b-a",
      institute_id: INST,
      guardian_id: GUARDIAN,
      student_id: STUDENT,
      relationship: "mother",
      is_fee_contact: true,
      verified: true,
    },
  });

  await prisma.attendance.createMany({
    data: [
      { id: "att-p6b-1", institute_id: INST, student_id: STUDENT, date: day("2026-11-11"), status: "present" },
      { id: "att-p6b-2", institute_id: INST, student_id: STUDENT, date: day("2026-11-12"), status: "present" },
      { id: "att-p6b-3", institute_id: INST, student_id: STUDENT, date: day("2026-11-13"), status: "absent" },
    ],
  });

  await prisma.mark.create({
    data: {
      id: "mark-p6b-1",
      institute_id: INST,
      student_id: STUDENT,
      subject: "Mathematics",
      test_name: "Unit Test 1",
      score: 70,
      max_score: 100,
      date: day("2026-11-10"),
    },
  });

  await prisma.fee.create({
    data: {
      id: "fee-p6b-1",
      institute_id: INST,
      student_id: STUDENT,
      amount: 1200,
      due_date: day("2026-12-15"),
      paid: false,
    },
  });
}

beforeAll(async () => {
  await resetFixtures();
});

beforeEach(async () => {
  // Fixture cleanup only. Application code never deletes consent rows.
  await prisma.consentRecord.deleteMany({ where: { guardian_id: GUARDIAN } });
  await prisma.feeReminder.deleteMany({ where: { guardian_id: GUARDIAN } });
  await prisma.escalation.deleteMany({ where: { guardian_id: GUARDIAN } });
});

afterAll(async () => {
  await prisma.institute.deleteMany({ where: { id: INST } });
  await prisma.$disconnect();
});

describe("consent service", () => {
  it("starts with no consent and appends a row for every grant and withdrawal", async () => {
    await expect(hasConsent(INST, GUARDIAN, "data_processing")).resolves.toBe(false);
    await expect(getConsentState(INST, GUARDIAN)).resolves.toEqual({
      data_processing: "none",
      announcements: "none",
      fee_alerts: "none",
    });

    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "granted",
      source: "telegram_activation",
    });
    await expect(hasConsent(INST, GUARDIAN, "data_processing")).resolves.toBe(true);

    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "withdrawn",
      source: "telegram_command",
    });
    await expect(hasConsent(INST, GUARDIAN, "data_processing")).resolves.toBe(false);

    const rows = await prisma.consentRecord.findMany({ where: { guardian_id: GUARDIAN } });
    expect(rows).toHaveLength(CONSENT_CATEGORIES.length * 2);
    expect(rows.filter((row) => row.status === "granted")).toHaveLength(3);
    expect(rows.filter((row) => row.status === "withdrawn")).toHaveLength(3);
    expect(rows.every((row) => row.consent_version === CONSENT_VERSION)).toBe(true);
  });

  it("treats a single category withdrawal as withdrawal of that category only", async () => {
    await grantAllConsent(INST, [GUARDIAN]);

    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "withdrawn",
      source: "telegram_command",
      categories: ["announcements"],
    });

    await expect(hasConsent(INST, GUARDIAN, "announcements")).resolves.toBe(false);
    await expect(hasConsent(INST, GUARDIAN, "data_processing")).resolves.toBe(true);

    const state = await getConsentState(INST, GUARDIAN);
    expect(state).toEqual({
      data_processing: "granted",
      announcements: "withdrawn",
      fee_alerts: "granted",
    });
  });
});

describe("enforcement", () => {
  it("answers a greeting without escalating or needing consent", async () => {
    const result = await answerQuestion(CHAT_PARENT, "Hi");

    expect(result.kind).toBe("answer");
    expect(result.text).toBe(messages.greeting("Consent Parent", "en"));

    const escalations = await prisma.escalation.count({ where: { guardian_id: GUARDIAN } });
    expect(escalations).toBe(0);
  });

  it("answers 'How he is performing?' as progress instead of escalating", async () => {
    await grantAllConsent(INST, [GUARDIAN]);

    const result = await answerQuestion(CHAT_PARENT, "How he is performing?");
    expect(result.kind).toBe("answer");
    expect(result.category).toBe("progress");

    const escalations = await prisma.escalation.count({ where: { guardian_id: GUARDIAN } });
    expect(escalations).toBe(0);
  });

  it("refuses a parent data question until consent is granted", async () => {
    const blocked = await answerQuestion(CHAT_PARENT, "What is my child's attendance?");
    expect(blocked.kind).toBe("consent_required");
    expect(blocked.text).toBe(messages.consentRequired("en"));
    expect(blocked.text).not.toContain("Aarav");
    expect(blocked.text).not.toContain("%");

    const audit = await prisma.auditLog.findFirst({
      where: { institute_id: INST, actor_id: GUARDIAN, action: "answer.blocked" },
    });
    expect(audit).not.toBeNull();

    await grantAllConsent(INST, [GUARDIAN]);
    const answered = await answerQuestion(CHAT_PARENT, "What is my child's attendance?");
    expect(answered.kind).toBe("answer");
    expect(answered.text).toContain("Aarav");
  });

  it("stops answering again after the parent withdraws consent", async () => {
    await grantAllConsent(INST, [GUARDIAN]);
    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "withdrawn",
      source: "telegram_command",
    });

    const result = await answerQuestion(CHAT_PARENT, "How are the marks?");
    expect(result.kind).toBe("consent_required");
  });

  it("skips an announcement recipient without announcements consent", async () => {
    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "granted",
      source: "telegram_command",
      categories: ["data_processing", "fee_alerts"],
    });

    const actor = await teacher();
    const draft = await createAnnouncementDraft(actor, "The class trip is on 10 December.");
    if (!draft.ok) throw new Error(`draft failed: ${draft.reason}`);
    const channel = new FakeNotificationChannel();

    const report = await approveAndDeliverAnnouncement(actor, draft.draft.id, channel);
    expect(report).toEqual({
      ok: true,
      alreadyDelivered: false,
      sent: 0,
      skippedUnlinked: 0,
      skippedConsent: 1,
      failed: 0,
    });
    expect(channel.guardianSends).toHaveLength(0);
  });

  it("skips a fee reminder without fee-alert consent", async () => {
    await recordConsent({
      instituteId: INST,
      guardianId: GUARDIAN,
      status: "granted",
      source: "telegram_command",
      categories: ["data_processing", "announcements"],
    });

    const channel = new FakeNotificationChannel();
    const report = await triggerFeeReminders(await teacher(), channel);

    expect(report.sent).toBe(0);
    expect(report.skipped.no_consent).toBe(1);
    expect(channel.guardianSends).toHaveLength(0);
  });

  it("does not deliver a teacher reply after consent is withdrawn, and keeps the escalation open", async () => {
    const escalationId = randomUUID();
    await prisma.escalation.create({
      data: {
        id: escalationId,
        institute_id: INST,
        guardian_id: GUARDIAN,
        student_id: STUDENT,
        question: "Please share the class notes.",
        status: "open",
      },
    });

    const channel = new FakeNotificationChannel();
    await expect(
      replyToEscalation(await teacher(), escalationId, "Here are the notes.", channel),
    ).resolves.toEqual({ ok: false, reason: "consent_withdrawn" });

    await expect(
      prisma.escalation.findUniqueOrThrow({ where: { id: escalationId } }),
    ).resolves.toMatchObject({ status: "open" });
    expect(channel.guardianSends).toHaveLength(0);

    await grantAllConsent(INST, [GUARDIAN]);
    await expect(
      replyToEscalation(await teacher(), escalationId, "Here are the notes.", channel),
    ).resolves.toEqual({ ok: true });
    expect(channel.guardianSends).toHaveLength(1);
    expect(channel.guardianSends[0]?.message).toContain("Here are the notes.");
  });
});

describe("audit hygiene", () => {
  it("never stores the parent's question or the answer text", async () => {
    await grantAllConsent(INST, [GUARDIAN]);
    const question = "What is my child's attendance?";

    await answerQuestion(CHAT_PARENT, question);

    const questionRow = await prisma.auditLog.findFirst({
      where: { actor_id: GUARDIAN, action: "question.received" },
      orderBy: { created_at: "desc" },
    });
    const answerRow = await prisma.auditLog.findFirst({
      where: { actor_id: GUARDIAN, action: "answer.sent" },
      orderBy: { created_at: "desc" },
    });

    const questionDetails = questionRow?.details as Record<string, unknown>;
    const answerDetails = answerRow?.details as Record<string, unknown>;

    expect(questionDetails.text).toBeUndefined();
    expect(questionDetails.question_chars).toBe(question.length);
    expect(answerDetails.text).toBeUndefined();
    expect(answerDetails.answer_chars).toBeGreaterThan(0);
  });
});
