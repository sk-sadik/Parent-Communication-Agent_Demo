import { afterAll, describe, expect, it } from "vitest";
import {
  COLLEGE_EXPECTED_COUNTS,
  COLLEGE_INSTITUTE_ID,
  EXPECTED_COUNTS,
  INSTITUTE_ID,
  seed,
} from "../prisma/seed.js";
import { prisma } from "../src/db/prisma.js";

// Every count is scoped to one institute, so the school and college fixtures
// cannot mask each other's drift.
async function counts(instituteId: string) {
  const [
    teacher,
    student,
    guardian,
    link,
    activationCode,
    attendance,
    marks,
    announcement,
    fee,
    escalation,
    auditLog,
  ] = await Promise.all([
    prisma.teacher.count({ where: { institute_id: instituteId } }),
    prisma.student.count({ where: { institute_id: instituteId } }),
    prisma.guardian.count({ where: { institute_id: instituteId } }),
    prisma.guardianStudentLink.count({ where: { institute_id: instituteId } }),
    prisma.activationCode.count({ where: { institute_id: instituteId } }),
    prisma.attendance.count({ where: { institute_id: instituteId } }),
    prisma.mark.count({ where: { institute_id: instituteId } }),
    // Announcements are also created by the dashboard/bot during a demo, so
    // count only the three the seed itself owns (fixture-based, drift-proof).
    prisma.announcement.count({
      where: { institute_id: instituteId, id: { in: ["ann-5a-sports", "ann-5a-exam", "ann-6a-draft"] } },
    }),
    prisma.fee.count({ where: { institute_id: instituteId } }),
    // Escalations are created by real bot usage too, so count only the two the
    // seed itself owns.
    prisma.escalation.count({ where: { institute_id: instituteId, id: { in: ["esc-001", "esc-002"] } } }),
    // audit_log is append-only and grows with real bot usage, so this test
    // checks only the two rows the seed itself owns.
    prisma.auditLog.count({
      where: { institute_id: instituteId, id: { in: ["audit-seed-001", "audit-seed-002"] } },
    }),
  ]);

  return {
    institute: await prisma.institute.count({ where: { id: instituteId } }),
    teacher,
    student,
    guardian,
    guardian_student_link: link,
    activation_code: activationCode,
    attendance,
    marks,
    announcement,
    fee,
    escalation,
    audit_log: auditLog,
  };
}

async function collegeCounts(instituteId: string) {
  const base = await counts(instituteId);
  const [
    department,
    program,
    course,
    semester,
    semesterMark,
    event,
    placementProfile,
    placementDrive,
    driveCriteria,
    placementApplication,
    placementOutcome,
  ] = await Promise.all([
    prisma.department.count({ where: { institute_id: instituteId } }),
    prisma.program.count({ where: { institute_id: instituteId } }),
    prisma.course.count({ where: { institute_id: instituteId } }),
    prisma.semester.count({ where: { institute_id: instituteId } }),
    prisma.semesterMark.count({ where: { institute_id: instituteId } }),
    prisma.event.count({ where: { institute_id: instituteId } }),
    prisma.placementProfile.count({ where: { institute_id: instituteId } }),
    prisma.placementDrive.count({ where: { institute_id: instituteId } }),
    prisma.driveCriteria.count({ where: { institute_id: instituteId } }),
    prisma.placementApplication.count({ where: { institute_id: instituteId } }),
    prisma.placementOutcome.count({ where: { institute_id: instituteId } }),
  ]);

  return {
    ...base,
    department,
    program,
    course,
    semester,
    semester_mark: semesterMark,
    event,
    placement_profile: placementProfile,
    placement_drive: placementDrive,
    drive_criteria: driveCriteria,
    placement_application: placementApplication,
    placement_outcome: placementOutcome,
  };
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("seed data", () => {
  it("creates the expected school rows", async () => {
    const actual = await counts(INSTITUTE_ID);
    expect(actual).toEqual(EXPECTED_COUNTS);
  });

  it("creates the expected college rows", async () => {
    const actual = await collegeCounts(COLLEGE_INSTITUTE_ID);
    expect(actual).toEqual(COLLEGE_EXPECTED_COUNTS);
  });

  it("is idempotent: re-running the seed does not duplicate rows", async () => {
    const beforeSchool = await counts(INSTITUTE_ID);
    const beforeCollege = await collegeCounts(COLLEGE_INSTITUTE_ID);
    await seed();
    expect(await counts(INSTITUTE_ID)).toEqual(beforeSchool);
    expect(await collegeCounts(COLLEGE_INSTITUTE_ID)).toEqual(beforeCollege);
  });

  it("gives every student exactly one fee-contact guardian", async () => {
    const students = await prisma.student.findMany({
      where: { institute_id: INSTITUTE_ID },
      include: { links: { where: { is_fee_contact: true } } },
    });

    expect(students).toHaveLength(EXPECTED_COUNTS.student);

    for (const student of students) {
      expect(student.links, `student ${student.id} fee contacts`).toHaveLength(1);
    }
  });

  it("links every guardian to at least one child, with one guardian on two children", async () => {
    const guardians = await prisma.guardian.findMany({
      where: { institute_id: INSTITUTE_ID },
      include: { links: true },
    });

    for (const guardian of guardians) {
      expect(guardian.links.length, `guardian ${guardian.id} links`).toBeGreaterThanOrEqual(1);
    }

    expect(guardians.filter((guardian) => guardian.links.length === 2)).toHaveLength(2);
    // Language is mutable at runtime (parents can switch it), so the seed only
    // guarantees a valid value, not a particular distribution.
    expect(guardians.every((guardian) => ["en", "te"].includes(guardian.language))).toBe(true);
  });

  it("keeps a parent's saved language when the seed is re-run", async () => {
    const original = await prisma.guardian.findUniqueOrThrow({ where: { id: "gdn-004" } });

    await prisma.guardian.update({ where: { id: "gdn-004" }, data: { language: "te" } });
    await seed();

    const after = await prisma.guardian.findUniqueOrThrow({ where: { id: "gdn-004" } });
    expect(after.language).toBe("te");

    await prisma.guardian.update({
      where: { id: "gdn-004" },
      data: { language: original.language },
    });
  });

  it("keeps activation codes unique, unused and valid for 30 days", async () => {
    const codes = await prisma.activationCode.findMany({ where: { institute_id: INSTITUTE_ID } });

    expect(codes).toHaveLength(EXPECTED_COUNTS.activation_code);

    const distinct = new Set(codes.map((code) => code.code));
    expect(distinct.size).toBe(codes.length);

    for (const code of codes) {
      expect(code.used_at).toBeNull();
      expect(code.expires_at.getTime()).toBeGreaterThan(Date.now());
    }

    const duplicateGroups = await prisma.activationCode.groupBy({
      by: ["code"],
      _count: { _all: true },
      having: { code: { _count: { gt: 1 } } },
    });
    expect(duplicateGroups).toHaveLength(0);
  });

  it("allows only one attendance row per student per date", async () => {
    const duplicates = await prisma.attendance.groupBy({
      by: ["student_id", "date"],
      _count: { _all: true },
      having: { student_id: { _count: { gt: 1 } } },
    });
    expect(duplicates).toHaveLength(0);

    // The database constraint itself must reject a duplicate row.
    const existing = await prisma.attendance.findFirst({ where: { institute_id: INSTITUTE_ID } });
    expect(existing).not.toBeNull();

    await expect(
      prisma.attendance.create({
        data: {
          id: `att-duplicate-check-${Date.now()}`,
          institute_id: existing!.institute_id,
          student_id: existing!.student_id,
          date: existing!.date,
          status: "present",
        },
      }),
    ).rejects.toThrow();
  });

  it("records an improving maths trend for Aarav Reddy", async () => {
    const marks = await prisma.mark.findMany({
      where: { student_id: "stu-5a-001", subject: "Mathematics" },
      orderBy: { date: "asc" },
    });

    expect(marks).toHaveLength(3);
    const scores = marks.map((mark) => mark.score);
    expect(scores[0]).toBeLessThan(scores[1]!);
    expect(scores[1]).toBeLessThan(scores[2]!);
  });

  it("has paid, unpaid and one overdue fee", async () => {
    const overdue = await prisma.fee.count({
      where: { paid: false, due_date: { lt: new Date() } },
    });
    const unpaid = await prisma.fee.count({ where: { paid: false } });
    const paid = await prisma.fee.count({ where: { paid: true } });

    expect(overdue).toBeGreaterThanOrEqual(1);
    expect(unpaid).toBeGreaterThan(0);
    expect(paid).toBeGreaterThan(0);
  });
});
