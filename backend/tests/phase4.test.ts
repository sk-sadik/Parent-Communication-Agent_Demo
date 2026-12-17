import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import {
  FEATURES,
  InstituteTypeError,
  assertInstituteType,
  getFeatures,
  getInstituteType,
  requireType,
  typeGuard,
} from "../src/services/instituteTypeService.js";

const COLLEGE_INST = "inst-p4-college";
const SCHOOL_INST = "inst-p4-school";
const COLLEGE_TEACHER_EMAIL = "p4-college@test.edu";
const SCHOOL_TEACHER_EMAIL = "p4-school@test.edu";
const PASSWORD = "TestPass1!";

// teacherAuthService hashes passwords with a single SHA-256 hex digest.
function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function resetFixtures(): Promise<void> {
  // Cascades remove teachers, sessions, students, guardians and audit rows.
  await prisma.institute.deleteMany({ where: { id: { in: [COLLEGE_INST, SCHOOL_INST] } } });

  await prisma.institute.createMany({
    data: [
      { id: COLLEGE_INST, name: "Phase 4 College", type: "COLLEGE" },
      { id: SCHOOL_INST, name: "Phase 4 School", type: "SCHOOL" },
    ],
  });

  await prisma.teacher.createMany({
    data: [
      {
        id: "t4-t-coll",
        institute_id: COLLEGE_INST,
        name: "College Teacher",
        // "" because the live column is NOT NULL (docs/drift.md).
        assigned_class: "",
        email: COLLEGE_TEACHER_EMAIL,
        password_hash: sha256(PASSWORD),
      },
      {
        id: "t4-t-schl",
        institute_id: SCHOOL_INST,
        name: "School Teacher",
        assigned_class: "5A",
        email: SCHOOL_TEACHER_EMAIL,
        password_hash: sha256(PASSWORD),
      },
    ],
  });

  await prisma.student.createMany({
    data: [
      {
        id: "s4-c-1",
        institute_id: COLLEGE_INST,
        name: "College Student 1",
        class: "",
        roll_number: "CS001",
        program_id: null,
        semester_no: 1,
      },
      { id: "s4-s-1", institute_id: SCHOOL_INST, name: "School Student 1", class: "5A", roll_number: "5A-01" },
    ],
  });

  await prisma.guardian.createMany({
    data: [
      { id: "g4-c-1", institute_id: COLLEGE_INST, name: "College Parent 1", language: "en", telegram_chat_id: null },
      { id: "g4-s-1", institute_id: SCHOOL_INST, name: "School Parent 1", language: "en", telegram_chat_id: null },
    ],
  });

  await prisma.guardianStudentLink.createMany({
    data: [
      {
        id: "l4-c-1",
        institute_id: COLLEGE_INST,
        guardian_id: "g4-c-1",
        student_id: "s4-c-1",
        relationship: "father",
        is_fee_contact: true,
        verified: true,
      },
      {
        id: "l4-s-1",
        institute_id: SCHOOL_INST,
        guardian_id: "g4-s-1",
        student_id: "s4-s-1",
        relationship: "father",
        is_fee_contact: true,
        verified: true,
      },
    ],
  });
}

let app: FastifyInstance;

async function login(email: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/teacher/login",
    payload: { email, password: PASSWORD },
  });
  expect(response.statusCode, `login ${email}: ${response.body}`).toBe(200);
  return response.json().token as string;
}

beforeAll(async () => {
  await resetFixtures();
  app = buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await prisma.institute.deleteMany({ where: { id: { in: [COLLEGE_INST, SCHOOL_INST] } } });
  await prisma.$disconnect();
});

describe("Phase 4: institute type guard", () => {
  describe("assertInstituteType", () => {
    it("passes when institute type matches", async () => {
      await assertInstituteType(COLLEGE_INST, "COLLEGE");
      await assertInstituteType(SCHOOL_INST, "SCHOOL");
    });

    it("throws InstituteTypeError for college institute when SCHOOL expected", async () => {
      await expect(assertInstituteType(COLLEGE_INST, "SCHOOL")).rejects.toThrow(InstituteTypeError);
    });

    it("throws InstituteTypeError for school institute when COLLEGE expected", async () => {
      await expect(assertInstituteType(SCHOOL_INST, "COLLEGE")).rejects.toThrow(InstituteTypeError);
    });

    it("throws InstituteTypeError for non-existent institute", async () => {
      await expect(assertInstituteType("nonexistent", "SCHOOL")).rejects.toThrow(InstituteTypeError);
    });
  });

  describe("requireType", () => {
    it("resolves when institute type matches", async () => {
      await expect(requireType(COLLEGE_INST, "COLLEGE")).resolves.toBeUndefined();
      await expect(requireType(SCHOOL_INST, "SCHOOL")).resolves.toBeUndefined();
    });

    it("rejects when institute type does not match", async () => {
      await expect(requireType(COLLEGE_INST, "SCHOOL")).rejects.toThrow(InstituteTypeError);
      await expect(requireType(SCHOOL_INST, "COLLEGE")).rejects.toThrow(InstituteTypeError);
    });
  });

  describe("getInstituteType", () => {
    it("returns COLLEGE for college institute", async () => {
      expect(await getInstituteType(COLLEGE_INST)).toBe("COLLEGE");
    });

    it("returns SCHOOL for school institute", async () => {
      expect(await getInstituteType(SCHOOL_INST)).toBe("SCHOOL");
    });

    it("returns null for non-existent institute", async () => {
      expect(await getInstituteType("nonexistent")).toBeNull();
    });
  });

  describe("typeGuard preHandler", () => {
    function fakeReply() {
      const reply = {
        statusCode: 200,
        body: undefined as unknown,
        code(status: number) {
          reply.statusCode = status;
          return { send: (body: unknown) => ((reply.body = body), reply) };
        },
      };
      return reply;
    }

    it("sends 401 when request has no teacher", async () => {
      const reply = fakeReply();
      await typeGuard("SCHOOL")({}, reply);
      expect(reply.statusCode).toBe(401);
    });

    it("sends 403 school_only for a college institute", async () => {
      const reply = fakeReply();
      await typeGuard("SCHOOL")({ teacher: { instituteId: COLLEGE_INST } }, reply);
      expect(reply.statusCode).toBe(403);
      expect(reply.body).toEqual({ ok: false, error: "school_only" });
    });

    it("lets a matching institute through", async () => {
      const reply = fakeReply();
      await typeGuard("COLLEGE")({ teacher: { instituteId: COLLEGE_INST } }, reply);
      expect(reply.statusCode).toBe(200);
    });
  });
});

describe("Phase 4: feature flags", () => {
  it("returns school features for SCHOOL institute", () => {
    const features = getFeatures("SCHOOL");
    expect(features).toContain("subjects");
    expect(features).toContain("assessments");
    expect(features).toContain("homework");
    expect(features).toContain("classroomReports");
    expect(features).toContain("announcements");
    expect(features).toContain("attendance");
    expect(features).toContain("marks");
    expect(features).toContain("fees");
    expect(features).toContain("escalations");
    expect(features).not.toContain("cgpa");
    expect(features).not.toContain("semesters");
    expect(features).not.toContain("events");
    expect(features).not.toContain("placement");
  });

  it("returns college features for COLLEGE institute", () => {
    const features = getFeatures("COLLEGE");
    expect(features).toContain("cgpa");
    expect(features).toContain("semesters");
    expect(features).toContain("events");
    expect(features).toContain("placement");
    expect(features).toContain("announcements");
    expect(features).toContain("attendance");
    expect(features).toContain("marks");
    expect(features).toContain("fees");
    expect(features).toContain("escalations");
    expect(features).not.toContain("subjects");
    expect(features).not.toContain("assessments");
    expect(features).not.toContain("homework");
    expect(features).not.toContain("classroomReports");
  });

  it("keeps shared features in both types and never overlaps exclusive ones", () => {
    const shared = ["announcements", "attendance", "marks", "fees", "escalations"];
    for (const feature of shared) {
      expect(FEATURES.SCHOOL).toContain(feature);
      expect(FEATURES.COLLEGE).toContain(feature);
    }
    for (const feature of FEATURES.SCHOOL) {
      if (!shared.includes(feature)) expect(FEATURES.COLLEGE).not.toContain(feature);
    }
  });
});

describe("Phase 4: /api/teacher/features and school-only route guard", () => {
  it("rejects the features endpoint without a token", async () => {
    const response = await app.inject({ method: "GET", url: "/api/teacher/features" });
    expect(response.statusCode).toBe(401);
  });

  it("returns the feature list for a school teacher", async () => {
    const token = await login(SCHOOL_TEACHER_EMAIL);
    const response = await app.inject({
      method: "GET",
      url: "/api/teacher/features",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.instituteType).toBe("SCHOOL");
    expect(body.features).toContain("homework");
    expect(body.features).not.toContain("cgpa");
  });

  it("returns the feature list for a college teacher", async () => {
    const token = await login(COLLEGE_TEACHER_EMAIL);
    const response = await app.inject({
      method: "GET",
      url: "/api/teacher/features",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.instituteType).toBe("COLLEGE");
    expect(body.features).toContain("cgpa");
    expect(body.features).toContain("placement");
    expect(body.features).not.toContain("homework");
  });

  it("refuses CSV imports for a college teacher with 403 school_only", async () => {
    const token = await login(COLLEGE_TEACHER_EMAIL);
    const response = await app.inject({
      method: "POST",
      url: "/api/teacher/import/upload",
      headers: { authorization: `Bearer ${token}`, "content-type": "multipart/form-data; boundary=x" },
      payload: "--x--",
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ ok: false, error: "school_only" });
  });

  it("lets a school teacher past the import guard (validation error, not 403)", async () => {
    const token = await login(SCHOOL_TEACHER_EMAIL);
    const response = await app.inject({
      method: "POST",
      url: "/api/teacher/import/upload",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      payload: {},
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("Expected multipart/form-data");
  });
});
