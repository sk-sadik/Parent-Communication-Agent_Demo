// Phase 2: SCHOOL-only tables, TeacherClass and the school-only trigger.
//
// Covers the parts that must hold even if a service layer forgets a filter:
//   * class scoping on CSV imports (preview and approval),
//   * composite foreign keys that reject cross-institute references,
//   * the database trigger that rejects SCHOOL-only rows for a COLLEGE,
//   * the backfill invariants on the demo seed.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { INSTITUTE_ID } from "../prisma/seed.js";
import { approveImportBatch, parseImportFile } from "../src/services/importService.js";

const INST_A = "inst-p2-a";
const INST_B = "inst-p2-b";
const INST_COLLEGE = "inst-p2-college";

const TEACHER_A = "tch-p2-a";
const STUDENT_IN = "stu-p2-in";
const STUDENT_OUT = "stu-p2-out";
const STUDENT_B = "stu-p2-b";

const CLASS_A = "cls-p2-a";
const CLASS_B = "cls-p2-b";

function day(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function csv(rows: string[]): Buffer {
  return Buffer.from(["student_id,date,status", ...rows].join("\n"), "utf8");
}

async function resetFixtures(): Promise<void> {
  await prisma.institute.deleteMany({ where: { id: { in: [INST_A, INST_B, INST_COLLEGE] } } });

  await prisma.institute.createMany({
    data: [
      { id: INST_A, name: "Phase 2 School A (synthetic)", type: "SCHOOL" },
      { id: INST_B, name: "Phase 2 School B (synthetic)", type: "SCHOOL" },
      { id: INST_COLLEGE, name: "Phase 2 College (synthetic)", type: "COLLEGE" },
    ],
  });

  await prisma.class.create({
    data: { id: CLASS_A, institute_id: INST_A, name: "7A", grade_level: 7 },
  });
  await prisma.class.create({
    data: { id: CLASS_B, institute_id: INST_B, name: "7A", grade_level: 7 },
  });

  await prisma.teacher.create({
    data: {
      id: TEACHER_A,
      institute_id: INST_A,
      name: "Phase Two Teacher",
      assigned_class: "7A",
      email: "teacher-p2@test.edu",
      password_hash: "hash",
    },
  });

  // TeacherClass is the source of truth for scoping: only 7A.
  await prisma.teacherClass.create({
    data: {
      id: "tc-p2-a",
      institute_id: INST_A,
      teacher_id: TEACHER_A,
      class_id: CLASS_A,
    },
  });

  await prisma.student.createMany({
    data: [
      {
        id: STUDENT_IN,
        institute_id: INST_A,
        name: "Inside Seven A",
        class: "7A",
        class_id: CLASS_A,
        roll_number: "7A-01",
      },
      {
        id: STUDENT_OUT,
        institute_id: INST_A,
        name: "Outside Seven A",
        class: "7A",
        class_id: CLASS_A,
        roll_number: "7A-02",
      },
      {
        id: STUDENT_B,
        institute_id: INST_B,
        name: "Other Institute Student",
        class: "7A",
        class_id: CLASS_B,
        roll_number: "7A-01",
      },
    ],
  });
}

beforeAll(async () => {
  await resetFixtures();
});

afterAll(async () => {
  await prisma.institute.deleteMany({ where: { id: { in: [INST_A, INST_B, INST_COLLEGE] } } });
  await prisma.$disconnect();
});

describe("school-only trigger", () => {
  it("installs the reusable enforce_institute_type() function and one trigger per school table", async () => {
    const fn = await prisma.$queryRaw<Array<{ proname: string }>>`
      SELECT proname FROM pg_proc WHERE proname = 'enforce_institute_type'`;
    expect(fn).toHaveLength(1);

    const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
      SELECT tgname FROM pg_trigger
      WHERE NOT tgisinternal AND tgname LIKE '%_school_only'
      ORDER BY tgname`;

    expect(triggers.map((row) => row.tgname)).toEqual([
      "assessment_result_school_only",
      "assessment_school_only",
      "class_school_only",
      "classroom_report_school_only",
      "homework_school_only",
      "section_school_only",
      "subject_school_only",
      "teacher_class_school_only",
    ]);
  });

  it("rejects a SCHOOL-only row for a COLLEGE institute", async () => {
    await expect(
      prisma.class.create({
        data: { id: "cls-p2-college", institute_id: INST_COLLEGE, name: "Semester 1" },
      }),
    ).rejects.toThrow();

    const rows = await prisma.class.count({ where: { institute_id: INST_COLLEGE } });
    expect(rows).toBe(0);
  });

  it("rejects moving an existing school row onto a COLLEGE institute", async () => {
    await expect(
      prisma.class.update({
        where: { id: CLASS_A },
        data: { institute_id: INST_COLLEGE },
      }),
    ).rejects.toThrow();

    const stillSchool = await prisma.class.findUniqueOrThrow({ where: { id: CLASS_A } });
    expect(stillSchool.institute_id).toBe(INST_A);
  });
});

describe("composite foreign keys", () => {
  it("rejects a section that points at another institute's class", async () => {
    await expect(
      prisma.section.create({
        data: { id: "sec-p2-cross", institute_id: INST_A, class_id: CLASS_B, name: "A" },
      }),
    ).rejects.toThrow();
  });

  it("rejects a TeacherClass that points at another institute's class", async () => {
    await expect(
      prisma.teacherClass.create({
        data: {
          id: "tc-p2-cross",
          institute_id: INST_A,
          teacher_id: TEACHER_A,
          class_id: CLASS_B,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects a Mark subject link from another institute", async () => {
    const subjectB = await prisma.subject.create({
      data: { id: "sub-p2-b", institute_id: INST_B, class_id: CLASS_B, name: "Mathematics" },
    });

    await expect(
      prisma.mark.create({
        data: {
          id: "mark-p2-cross",
          institute_id: INST_A,
          student_id: STUDENT_IN,
          subject: "Mathematics",
          subject_id: subjectB.id,
          test_name: "Unit Test 1",
          score: 70,
          max_score: 100,
          date: day("2026-11-10"),
        },
      }),
    ).rejects.toThrow();
  });

  it("accepts links inside one institute", async () => {
    const subject = await prisma.subject.create({
      data: { id: "sub-p2-a", institute_id: INST_A, class_id: CLASS_A, name: "Mathematics" },
    });
    const section = await prisma.section.create({
      data: { id: "sec-p2-a", institute_id: INST_A, class_id: CLASS_A, name: "A" },
    });

    const mark = await prisma.mark.create({
      data: {
        id: "mark-p2-ok",
        institute_id: INST_A,
        student_id: STUDENT_IN,
        subject: "Mathematics",
        subject_id: subject.id,
        test_name: "Unit Test 1",
        score: 72,
        max_score: 100,
        date: day("2026-11-10"),
      },
    });

    expect(mark.subject_id).toBe(subject.id);
    expect(section.class_id).toBe(CLASS_A);
  });
});

describe("import class scoping", () => {
  it("flags a row whose student is not in one of the teacher's classes", async () => {
    // STUDENT_OUT is deliberately placed in a second class after the TeacherClass
    // fixture, so it is a real "same institute, wrong class" row.
    const otherClass = await prisma.class.create({
      data: { id: "cls-p2-a2", institute_id: INST_A, name: "8B", grade_level: 8 },
    });
    await prisma.student.update({
      where: { id: STUDENT_OUT },
      data: { class: "8B", class_id: otherClass.id },
    });

    const result = await parseImportFile(
      INST_A,
      TEACHER_A,
      csv([
        `${STUDENT_IN},2026-11-10,present`,
        `${STUDENT_OUT},2026-11-10,present`,
        `${STUDENT_B},2026-11-10,present`,
      ]),
      "attendance.csv",
      "attendance",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [inside, outsideClass, outsideInstitute] = result.preview.rows;
    expect(inside?.valid).toBe(true);
    expect(outsideClass?.valid).toBe(false);
    expect(outsideClass?.error).toContain("not in one of your classes");
    expect(outsideInstitute?.valid).toBe(false);
    expect(outsideInstitute?.error).toContain("does not exist in this institute");
    expect(result.preview.validRows).toBe(1);
    expect(result.preview.errorRows).toBe(2);
  });

  it("re-checks class scoping when a pending batch is approved", async () => {
    // A batch created before the student changed class: the rows have no error,
    // so approval itself must refuse to commit the out-of-scope student.
    await prisma.importBatch.create({
      data: {
        id: "batch-p2-outside",
        institute_id: INST_A,
        teacher_id: TEACHER_A,
        type: "attendance",
        status: "pending",
        file_name: "stale.csv",
        row_count: 1,
        error_count: 0,
      },
    });
    await prisma.importRow.create({
      data: {
        id: "row-p2-outside",
        batch_id: "batch-p2-outside",
        row_number: 2,
        data: { student_id: STUDENT_OUT, date: "2026-11-11", status: "present" },
      },
    });

    const result = await approveImportBatch(INST_A, TEACHER_A, "batch-p2-outside");
    expect(result).toEqual({ ok: true, committed: 0 });

    const written = await prisma.attendance.count({
      where: { institute_id: INST_A, student_id: STUDENT_OUT, date: day("2026-11-11") },
    });
    expect(written).toBe(0);

    const batch = await prisma.importBatch.findUniqueOrThrow({
      where: { id: "batch-p2-outside" },
    });
    expect(batch.error_count).toBe(1);
  });

  it("commits a row for a student inside the teacher's class", async () => {
    const result = await parseImportFile(
      INST_A,
      TEACHER_A,
      csv([`${STUDENT_IN},2026-11-12,late`]),
      "attendance-in.csv",
      "attendance",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.preview.validRows).toBe(1);

    const approved = await approveImportBatch(INST_A, TEACHER_A, result.batchId);
    expect(approved).toEqual({ ok: true, committed: 1 });

    const attendance = await prisma.attendance.findFirst({
      where: { institute_id: INST_A, student_id: STUDENT_IN, date: day("2026-11-12") },
    });
    expect(attendance?.status).toBe("late");
  });
});

describe("demo seed backfill invariants", () => {
  it("gives every demo student a class and a section", async () => {
    const students = await prisma.student.findMany({
      where: { institute_id: INSTITUTE_ID },
      select: { id: true, class: true, class_id: true, section_id: true },
    });

    expect(students.length).toBeGreaterThan(0);
    for (const student of students) {
      expect(student.class_id, `student ${student.id} class_id`).not.toBeNull();
      expect(student.section_id, `student ${student.id} section_id`).not.toBeNull();
    }

    const classes = await prisma.class.findMany({
      where: { institute_id: INSTITUTE_ID },
      select: { id: true, name: true },
    });
    expect(classes.map((cls) => cls.name).sort()).toEqual(["5A", "6A"]);

    const classById = new Map(classes.map((cls) => [cls.id, cls.name]));
    for (const student of students) {
      expect(classById.get(student.class_id!)).toBe(student.class);
    }
  });

  it("gives every demo teacher a TeacherClass row for their assigned class", async () => {
    const teachers = await prisma.teacher.findMany({
      where: { institute_id: INSTITUTE_ID },
      include: { teacher_classes: { include: { class: true } } },
    });

    expect(teachers.length).toBeGreaterThan(0);
    for (const teacher of teachers) {
      expect(
        teacher.teacher_classes.length,
        `teacher ${teacher.id} TeacherClass rows`,
      ).toBeGreaterThanOrEqual(1);
      const names = teacher.teacher_classes.map((link) => link.class.name);
      if (teacher.assigned_class) expect(names).toContain(teacher.assigned_class);
    }
  });

  it("creates one subject per distinct mark subject and links every mark", async () => {
    const marks = await prisma.mark.findMany({
      where: { institute_id: INSTITUTE_ID },
      select: { id: true, subject: true, subject_id: true, student: { select: { class_id: true } } },
    });

    expect(marks.length).toBeGreaterThan(0);
    expect(marks.filter((mark) => mark.subject_id === null)).toHaveLength(0);

    const subjects = await prisma.subject.findMany({
      where: { institute_id: INSTITUTE_ID },
      select: { id: true, class_id: true, name: true },
    });

    const pairs = new Set(subjects.map((subject) => `${subject.class_id}|${subject.name}`));
    for (const mark of marks) {
      if (!mark.student.class_id) continue;
      expect(pairs.has(`${mark.student.class_id}|${mark.subject}`)).toBe(true);
    }
  });
});
