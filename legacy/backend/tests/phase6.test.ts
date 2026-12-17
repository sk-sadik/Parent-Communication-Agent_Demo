import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isDbConnectionError, withDbRetry } from "../src/db/errors.js";
import { isRetryableAiError } from "../src/ai/explanationService.js";
import { describeError, redactSecrets, safeErrorForLog } from "../src/logging/errors.js";
import { answerQuestion } from "../src/services/answerService.js";
import { messages } from "../src/telegram/messages.js";
import { prisma } from "../src/db/prisma.js";
import { grantAllConsent } from "./consentFixture.js";

const INST = "inst-test-p6";
const CHAT_PARENT_A = "p6-parent-a";
const CHAT_PARENT_B = "p6-parent-b";
const CHAT_UNKNOWN = "p6-unknown";

const TELUGU_SCRIPT = /[\u0C00-\u0C7F]/;

beforeAll(async () => {
  await prisma.institute.deleteMany({ where: { id: INST } });
  await prisma.institute.create({
    data: { id: INST, name: "Phase 6 Test Institute (synthetic)", type: "SCHOOL" },
  });

  await prisma.student.createMany({
    data: [
      { id: "stu-p6-a", institute_id: INST, name: "Aarav Test", class: "8A", roll_number: "8A-01" },
      { id: "stu-p6-b", institute_id: INST, name: "Bhavya Test", class: "8A", roll_number: "8A-02" },
    ],
  });

  await prisma.guardian.createMany({
    data: [
      { id: "gdn-p6-a", institute_id: INST, name: "Parent A", language: "en", telegram_chat_id: CHAT_PARENT_A },
      { id: "gdn-p6-b", institute_id: INST, name: "Parent B", language: "en", telegram_chat_id: CHAT_PARENT_B },
    ],
  });

  await grantAllConsent(INST, ["gdn-p6-a", "gdn-p6-b"]);

  await prisma.guardianStudentLink.createMany({
    data: [
      {
        id: "lnk-p6-a",
        institute_id: INST,
        guardian_id: "gdn-p6-a",
        student_id: "stu-p6-a",
        relationship: "mother",
        is_fee_contact: true,
        verified: true,
      },
      {
        id: "lnk-p6-b",
        institute_id: INST,
        guardian_id: "gdn-p6-b",
        student_id: "stu-p6-b",
        relationship: "father",
        is_fee_contact: true,
        verified: true,
      },
    ],
  });

  const day = new Date("2026-11-20T00:00:00.000Z");
  await prisma.attendance.createMany({
    data: [
      { id: "att-p6-a", institute_id: INST, student_id: "stu-p6-a", date: day, status: "present" },
      { id: "att-p6-b", institute_id: INST, student_id: "stu-p6-b", date: day, status: "present" },
    ],
  });
});

afterAll(async () => {
  await prisma.institute.deleteMany({ where: { id: INST } });
  await prisma.$disconnect();
});

describe("role-aware help", () => {
  it("lists only parent abilities, in English and Telugu", () => {
    const en = messages.parentHelp("en");
    expect(en).toContain("/language");
    expect(en).toMatch(/AI assistant/i);
    expect(en).not.toContain("/announce");
    expect(en).not.toContain("/trigger_fee_reminder");
    expect(en).not.toContain("/escalations");

    const te = messages.parentHelp("te");
    expect(te).toContain("/language");
    expect(te).toMatch(TELUGU_SCRIPT);
    expect(te).not.toContain("/announce");
  });

  it("lists only teacher commands, in English and Telugu", () => {
    const en = messages.teacherHelp("en");
    for (const command of [
      "/announce",
      "/escalations",
      "/trigger_fee_reminder",
      "/cancel",
      "/help",
    ]) {
      expect(en).toContain(command);
    }
    expect(en).not.toContain("/language");

    const te = messages.teacherHelp("te");
    expect(te).toContain("/announce");
    expect(te).toContain("/escalations");
    expect(te).toMatch(TELUGU_SCRIPT);
  });

  it("no longer contains stale 'not available' wording", () => {
    expect(messages.otherQuestion("en")).not.toMatch(/not available/i);
    expect(messages.otherQuestion("en")).toMatch(/forward/i);
    expect(messages.otherQuestion("te")).toMatch(TELUGU_SCRIPT);
    expect(messages.teacherPlaceholder()).toContain("/help");
  });

  it("gives bilingual fallbacks on every failure path", () => {
    const fallbacks = [
      messages.genericError(),
      messages.databaseBusy(),
      messages.teacherNoClass(),
      messages.cancelled(),
      messages.announceEmpty(),
      messages.announceNotDraft(),
      messages.announceRejectedReminder(),
    ];
    for (const text of fallbacks) {
      expect(text).toMatch(/[A-Za-z]/);
      expect(text).toMatch(TELUGU_SCRIPT);
    }
  });

  it("keeps the AI disclosure in both welcome languages", () => {
    expect(messages.welcome("Ramesh", "en")).toMatch(/AI assistant/i);
    expect(messages.welcome("Ramesh", "te")).toContain("AI సహాయకుడి");
  });
});

describe("secret redaction and log safety", () => {
  it("removes Postgres URLs, bot tokens and Gemini keys", () => {
    const raw =
      "failed postgresql://user:pass@host:5432/db?sslmode=require " +
      "bot123456:ABCdefghijklmnop " +
      "AIzaSyA1234567890abcdefghijklmnopqrstu";
    const safe = redactSecrets(raw);

    expect(safe).not.toContain("user:pass");
    expect(safe).not.toContain("ABCdefghijklmnop");
    expect(safe).not.toContain("AIzaSyA1234567890abcdefghijklmnopqrstu");
    expect(safe).toContain("postgresql://<redacted>");
    expect(safe).toContain("bot<redacted>");
    expect(safe).toContain("AIza<redacted>");
  });

  it("logs database errors by code only, never the SQL text", () => {
    const error = Object.assign(
      new Error("Raw query failed. password=hunter2 SELECT * FROM student"),
      { code: "P2002" },
    );
    const safe = safeErrorForLog(error);
    expect(safe).toBe("database error code=P2002");
    expect(safe).not.toContain("SELECT");
    expect(safe).not.toContain("hunter2");
  });

  it("redacts secrets from a plain error message", () => {
    const text = describeError(
      new Error("DATABASE_URL=postgresql://scott:tiger@db.example/neondb"),
    );
    expect(text).not.toContain("scott:tiger");
    expect(text).toContain("<redacted>");
  });
});

describe("database retry", () => {
  it("detects connection-class failures but not ordinary errors", () => {
    expect(isDbConnectionError(Object.assign(new Error("x"), { code: "P1001" }))).toBe(true);
    expect(
      isDbConnectionError(new Error("Can't reach database server at db.example:5432")),
    ).toBe(true);
    expect(isDbConnectionError(new Error("Unique constraint failed"))).toBe(false);
    expect(isDbConnectionError(new Error("bad input"))).toBe(false);
  });

  it("retries once on a connection error and then succeeds", async () => {
    let calls = 0;
    const value = await withDbRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("timed out"), { code: "P1008" });
        return "ok";
      },
      { delayMs: 1 },
    );

    expect(value).toBe("ok");
    expect(calls).toBe(2);
  });

  it("never retries a non-connection error", async () => {
    let calls = 0;
    await expect(
      withDbRetry(
        async () => {
          calls += 1;
          throw Object.assign(new Error("bad input"), { code: "P2000" });
        },
        { delayMs: 1 },
      ),
    ).rejects.toThrow("bad input");
    expect(calls).toBe(1);
  });

  it("gives up after one retry instead of retrying forever", async () => {
    let calls = 0;
    await expect(
      withDbRetry(
        async () => {
          calls += 1;
          throw Object.assign(new Error("down"), { code: "P1001" });
        },
        { delayMs: 1 },
      ),
    ).rejects.toThrow("down");
    expect(calls).toBe(2);
  });
});

describe("AI retry classification", () => {
  it("retries transient provider and network failures only", () => {
    expect(isRetryableAiError(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'))).toBe(
      true,
    );
    expect(isRetryableAiError(new Error("fetch failed"))).toBe(true);
    expect(isRetryableAiError(new Error("This operation was aborted"))).toBe(true);
    expect(isRetryableAiError(new Error("RESOURCE_EXHAUSTED"))).toBe(true);
    expect(isRetryableAiError(new Error("INVALID_ARGUMENT"))).toBe(false);
  });
});

describe("child-level authorization by name", () => {
  it("refuses a parent who names another family's child", async () => {
    const result = await answerQuestion(
      CHAT_PARENT_B,
      "What is the attendance of Aarav Test?",
    );
    expect(result.kind).toBe("forbidden");
    expect(result.text).toBe(messages.notAllowed("en"));
  });

  it("still answers for the parent's own child", async () => {
    const result = await answerQuestion(CHAT_PARENT_B, "What is my child's attendance?");
    expect(result.kind).toBe("answer");
    expect(result.text).toContain("Bhavya Test");
    expect(result.text).not.toContain("Aarav Test");
  });

  it("returns linking instructions for an unknown chat", async () => {
    const result = await answerQuestion(CHAT_UNKNOWN, "attendance");
    expect(result.kind).toBe("unknown");
    expect(result.text).toBe(messages.unknownChat());
  });
});
