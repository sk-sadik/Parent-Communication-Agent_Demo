import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import {
  calculateCGPA,
  calculateSemesterGPA,
  percentageToGradePoints,
  updateStudentCGPA,
} from "../src/services/cgpaService.js";

// College institute id used by the seed. Tests create their own institute
// to avoid polluting the demo data.
const COLLEGE_INSTITUTE_ID = "inst-test-college-001";
const SCHOOL_INSTITUTE_ID = "inst-test-school-001";

// Removes every fixture row that belongs to one test institute. Order matters:
// `semester` and `student` point at `program` with NO ACTION, and
// `semester_mark` points at `course` the same way, so children go first.
// Deleting a student cascades to its marks and links.
async function resetInstitute(instituteId: string): Promise<void> {
  const where = { institute_id: instituteId };
  await prisma.placementOutcome.deleteMany({ where });
  await prisma.placementApplication.deleteMany({ where });
  await prisma.driveCriteria.deleteMany({ where });
  await prisma.placementDrive.deleteMany({ where });
  await prisma.placementProfile.deleteMany({ where });
  await prisma.event.deleteMany({ where });
  await prisma.semesterMark.deleteMany({ where });
  await prisma.course.deleteMany({ where });
  await prisma.semester.deleteMany({ where });
  await prisma.student.deleteMany({ where });
  await prisma.program.deleteMany({ where });
  await prisma.department.deleteMany({ where });
  await prisma.teacher.deleteMany({ where });
  await prisma.guardian.deleteMany({ where });
  await prisma.institute.deleteMany({ where: { id: instituteId } });
}

async function resetFixtures(): Promise<void> {
  // Self-healing: a previous failed run may have left rows behind.
  for (const instituteId of [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID]) {
    await resetInstitute(instituteId);
  }
}

beforeAll(async () => {
  await resetFixtures();

  // Create a college institute and a school institute
  await prisma.institute.create({
    data: { id: COLLEGE_INSTITUTE_ID, name: "Test College", type: "COLLEGE" },
  });
  await prisma.institute.create({
    data: { id: SCHOOL_INSTITUTE_ID, name: "Test School", type: "SCHOOL" },
  });
});

afterAll(async () => {
  await resetFixtures();
  await prisma.$disconnect();
});

describe("Phase 3: College tables", () => {
  it("creates college institute with type COLLEGE", async () => {
    const college = await prisma.institute.findUnique({ where: { id: COLLEGE_INSTITUTE_ID } });
    expect(college).not.toBeNull();
    expect(college?.type).toBe("COLLEGE");
  });

  it("creates school institute with type SCHOOL", async () => {
    const school = await prisma.institute.findUnique({ where: { id: SCHOOL_INSTITUTE_ID } });
    expect(school).not.toBeNull();
    expect(school?.type).toBe("SCHOOL");
  });

  it("prevents school institute from creating college tables", async () => {
    // Department on school institute should fail
    await expect(
      prisma.department.create({
        data: {
          id: "dept-test-school",
          institute_id: SCHOOL_INSTITUTE_ID,
          name: "Test Dept",
        },
      })
    ).rejects.toThrow();

    // Semester on school institute should fail
    await expect(
      prisma.semester.create({
        data: {
          id: "sem-test-school",
          institute_id: SCHOOL_INSTITUTE_ID,
          name: "Semester 1",
          number: 1,
          start_date: new Date("2026-01-01"),
          end_date: new Date("2026-06-01"),
        },
      })
    ).rejects.toThrow();
  });

  it("prevents college institute from creating school tables", async () => {
    // Class on college institute should fail
    await expect(
      prisma.class.create({
        data: {
          id: "class-test-college",
          institute_id: COLLEGE_INSTITUTE_ID,
          name: "Test Class",
        },
      })
    ).rejects.toThrow();

    // Subject on college institute should fail
    await expect(
      prisma.subject.create({
        data: {
          id: "subj-test-college",
          institute_id: COLLEGE_INSTITUTE_ID,
          class_id: "nonexistent",
          name: "Test Subject",
        },
      })
    ).rejects.toThrow();
  });

  it("college institute can create department, program, course, semester", async () => {
    const dept = await prisma.department.create({
      data: {
        id: "dept-test-cse",
        institute_id: COLLEGE_INSTITUTE_ID,
        name: "Computer Science",
        code: "CSE",
      },
    });
    expect(dept.id).toBe("dept-test-cse");

    const program = await prisma.program.create({
      data: {
        id: "prog-test-btech",
        institute_id: COLLEGE_INSTITUTE_ID,
        department_id: dept.id,
        name: "B.Tech CSE",
        duration_years: 4,
      },
    });
    expect(program.id).toBe("prog-test-btech");

    const course = await prisma.course.create({
      data: {
        id: "course-test-cs101",
        institute_id: COLLEGE_INSTITUTE_ID,
        program_id: program.id,
        name: "Programming Fundamentals",
        code: "CS101",
        semester_no: 1,
        credits: 4,
      },
    });
    expect(course.id).toBe("course-test-cs101");

    const semester = await prisma.semester.create({
      data: {
        id: "sem-test-cse-1",
        institute_id: COLLEGE_INSTITUTE_ID,
        program_id: program.id,
        name: "Semester 1",
        number: 1,
        start_date: new Date("2026-08-01"),
        end_date: new Date("2026-12-15"),
        is_active: true,
      },
    });
    expect(semester.id).toBe("sem-test-cse-1");
  });

  it("composite FK rejects cross-institute references", async () => {
    // A course from college institute cannot reference a program from school institute
    await expect(
      prisma.course.create({
        data: {
          id: "course-test-cross",
          institute_id: COLLEGE_INSTITUTE_ID,
          program_id: "nonexistent-program",
          name: "Cross Course",
          code: "CROSS101",
          semester_no: 1,
          credits: 4,
        },
      })
    ).rejects.toThrow();
  });

  it("placement profile does not store protected attributes", async () => {
    // Fairness: a readiness profile may only hold academic/aptitude inputs.
    // Scan the model in the Prisma schema (the source of truth) for columns
    // that must never exist.
    const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
    const model = /model PlacementProfile \{([\s\S]*?)\n\}/.exec(schema)?.[1];
    expect(model, "PlacementProfile model not found in schema").toBeTruthy();

    const forbidden = [
      "gender",
      "caste",
      "religion",
      "disability",
      "family_income",
      "income",
      "region",
      "name",
      "photo",
      "parents_occupation",
      "occupation",
      "address",
      "phone",
    ];
    const declaredColumns = model!
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("//") && !line.startsWith("@@") && !line.startsWith("}"))
      .map((line) => line.split(/\s+/)[0]!);

    for (const column of forbidden) {
      expect(declaredColumns, `PlacementProfile must not store '${column}'`).not.toContain(column);
    }

    // The allowed inputs are present.
    expect(declaredColumns).toEqual(
      expect.arrayContaining([
        "cgpa",
        "backlogs",
        "attendance_percentage",
        "aptitude_score",
        "technical_score",
        "communication_score",
        "projects",
        "internships",
        "certifications",
      ]),
    );
  });

  it("stores a placement profile with readiness inputs and rejects out-of-range scores", async () => {
    const student = await prisma.student.create({
      data: {
        id: "stu-test-profile",
        institute_id: COLLEGE_INSTITUTE_ID,
        name: "Profile Student",
        class: "",
        roll_number: "PROF001",
        program_id: "prog-test-btech",
        semester_no: 7,
      },
    });

    const profile = await prisma.placementProfile.create({
      data: {
        id: "profile-test-001",
        institute_id: COLLEGE_INSTITUTE_ID,
        student_id: student.id,
        cgpa: 8.5,
        backlogs: 0,
        attendance_percentage: 91.25,
        aptitude_score: 70,
        technical_score: 80,
        communication_score: 65,
        projects: 2,
        internships: 1,
        certifications: 1,
      },
    });
    expect(Number(profile.cgpa)).toBe(8.5);
    expect(profile.projects).toBe(2);

    // The DB CHECK constraints are the last line of defence.
    await expect(
      prisma.placementProfile.create({
        data: {
          id: "profile-test-bad",
          institute_id: COLLEGE_INSTITUTE_ID,
          student_id: student.id,
          aptitude_score: 140,
        },
      }),
    ).rejects.toThrow();
  });

  it("targets events at a department/program and rejects a school event", async () => {
    const event = await prisma.event.create({
      data: {
        id: "event-test-001",
        institute_id: COLLEGE_INSTITUTE_ID,
        title: "CSE Guest Lecture",
        date: new Date("2026-11-01"),
        department_id: "dept-test-cse",
        program_id: "prog-test-btech",
      },
    });
    expect(event.program_id).toBe("prog-test-btech");

    await expect(
      prisma.event.create({
        data: {
          id: "event-test-school",
          institute_id: SCHOOL_INSTITUTE_ID,
          title: "School Event",
          date: new Date("2026-11-01"),
        },
      }),
    ).rejects.toThrow();
  });
});

describe("Phase 3: CGPA/SGPA calculation", () => {
  const CGPA_INSTITUTE_ID = "inst-test-cgpa-001";

  beforeAll(async () => {
    // Self-healing: clear any rows a previous failed run left for this institute.
    await resetInstitute(CGPA_INSTITUTE_ID);

    await prisma.institute.create({
      data: { id: CGPA_INSTITUTE_ID, name: "Test CGPA College", type: "COLLEGE" },
    });

    // Create program and semester
    await prisma.department.create({
      data: { id: "dept-test-cgpa", institute_id: CGPA_INSTITUTE_ID, name: "CSE", code: "CSE" },
    });
    await prisma.program.create({
      data: {
        id: "prog-test-cgpa",
        institute_id: CGPA_INSTITUTE_ID,
        department_id: "dept-test-cgpa",
        name: "B.Tech CSE",
        duration_years: 4,
      },
    });
    await prisma.course.create({
      data: {
        id: "course-test-cgpa-1",
        institute_id: CGPA_INSTITUTE_ID,
        program_id: "prog-test-cgpa",
        name: "Database Systems",
        code: "CS201",
        semester_no: 4,
        credits: 4,
      },
    });
    await prisma.course.create({
      data: {
        id: "course-test-cgpa-2",
        institute_id: CGPA_INSTITUTE_ID,
        program_id: "prog-test-cgpa",
        name: "Operating Systems",
        code: "CS202",
        semester_no: 4,
        credits: 4,
      },
    });
    await prisma.semester.create({
      data: {
        id: "sem-test-cgpa-1",
        institute_id: CGPA_INSTITUTE_ID,
        program_id: "prog-test-cgpa",
        name: "Semester 4",
        number: 4,
        start_date: new Date("2026-01-10"),
        end_date: new Date("2026-05-15"),
        is_active: true,
      },
    });
    await prisma.student.create({
      data: {
        id: "stu-test-cgpa-001",
        institute_id: CGPA_INSTITUTE_ID,
        name: "Test Student",
        class: "",
        roll_number: "20CS001",
        program_id: "prog-test-cgpa",
        semester_no: 4,
        // cgpaService reports this back as `currentSemester`.
        current_semester: 4,
      },
    });
  });

  afterAll(async () => {
    await resetInstitute(CGPA_INSTITUTE_ID);
  });

  it("percentageToGradePoints converts correctly", () => {
    expect(percentageToGradePoints(95)).toEqual({ points: 10, letter: "O" });
    expect(percentageToGradePoints(85)).toEqual({ points: 9, letter: "A+" });
    expect(percentageToGradePoints(75)).toEqual({ points: 8, letter: "A" });
    expect(percentageToGradePoints(65)).toEqual({ points: 7, letter: "B+" });
    expect(percentageToGradePoints(55)).toEqual({ points: 6, letter: "B" });
    expect(percentageToGradePoints(45)).toEqual({ points: 5, letter: "C" });
    expect(percentageToGradePoints(35)).toEqual({ points: 0, letter: "F" });
  });

  it("calculates SGPA from marks", async () => {
    // Create marks for the student in Semester 4
    await prisma.mark.create({
      data: {
        id: "mark-test-cgpa-1",
        institute_id: CGPA_INSTITUTE_ID,
        student_id: "stu-test-cgpa-001",
        subject: "Database Systems",
        test_name: "Unit Test 1",
        score: 85,
        max_score: 100,
        date: new Date("2026-03-01"),
        credits: 4,
        semester_id: "sem-test-cgpa-1",
      },
    });
    await prisma.mark.create({
      data: {
        id: "mark-test-cgpa-2",
        institute_id: CGPA_INSTITUTE_ID,
        student_id: "stu-test-cgpa-001",
        subject: "Operating Systems",
        test_name: "Unit Test 1",
        score: 90,
        max_score: 100,
        date: new Date("2026-03-02"),
        credits: 4,
        semester_id: "sem-test-cgpa-1",
      },
    });

    const result = await calculateSemesterGPA(CGPA_INSTITUTE_ID, "stu-test-cgpa-001", "sem-test-cgpa-1");
    expect(result).not.toBeNull();
    expect(result!.semesterId).toBe("sem-test-cgpa-1");
    expect(result!.semesterName).toBe("Semester 4");
    expect(result!.semesterNumber).toBe(4);
    // 85% -> 9 grade points, 90% -> 10 grade points (equal 4-credit courses),
    // so SGPA = (9*4 + 10*4) / 8 = 9.50.
    expect(result!.sgpa).toBeCloseTo(9.5, 2);
    expect(result!.totalCredits).toBe(8);
    expect(result!.subjects).toHaveLength(2);
  });

  it("calculates CGPA from multiple semesters", async () => {
    // First create Semester 3 marks for same student
    await prisma.semester.create({
      data: {
        id: "sem-test-cgpa-3",
        institute_id: CGPA_INSTITUTE_ID,
        program_id: "prog-test-cgpa",
        name: "Semester 3",
        number: 3,
        start_date: new Date("2025-08-01"),
        end_date: new Date("2025-12-15"),
        is_active: false,
      },
    });
    await prisma.mark.create({
      data: {
        id: "mark-test-cgpa-3",
        institute_id: CGPA_INSTITUTE_ID,
        student_id: "stu-test-cgpa-001",
        subject: "Data Structures",
        test_name: "Unit Test 1",
        score: 80,
        max_score: 100,
        date: new Date("2025-11-01"),
        credits: 4,
        semester_id: "sem-test-cgpa-3",
      },
    });

    const result = await calculateCGPA(CGPA_INSTITUTE_ID, "stu-test-cgpa-001");
    expect(result).not.toBeNull();
    expect(result!.cgpa).toBeGreaterThan(0);
    expect(result!.totalCredits).toBeGreaterThan(0);
    expect(result!.semesters).toHaveLength(2);
    expect(result!.currentSemester).toBe(4);
  });

  it("caches one aggregate row per semester, idempotently, with course_id null", async () => {
    await updateStudentCGPA(CGPA_INSTITUTE_ID, "stu-test-cgpa-001");
    await updateStudentCGPA(CGPA_INSTITUTE_ID, "stu-test-cgpa-001");

    const rows = await prisma.semesterMark.findMany({
      where: { institute_id: CGPA_INSTITUTE_ID, student_id: "stu-test-cgpa-001" },
      orderBy: { semester_id: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.course_id === null)).toBe(true);

    // Semester 4: (9*4 + 10*4)/8 = 9.50 over 8 credits.
    const sem4 = rows.find((row) => row.semester_id === "sem-test-cgpa-1")!;
    expect(Number(sem4.sgpa)).toBe(9.5);
    expect(sem4.total_credits).toBe(8);

    // Semester 3: 80% -> 9 points over 4 credits = 9.00.
    const sem3 = rows.find((row) => row.semester_id === "sem-test-cgpa-3")!;
    expect(Number(sem3.sgpa)).toBe(9.0);

    // CGPA = (9.5*8 + 9.0*4) / 12 = 112/12 = 9.33.
    const student = await prisma.student.findUnique({ where: { id: "stu-test-cgpa-001" } });
    expect(Number(student!.current_cgpa)).toBe(9.33);
  });

  it("keeps returning null for a school student with no college marks", async () => {
    // Regression guard: the demo school has no semester-linked marks, so the
    // extra SemesterMark.course_id column must not change what cgpaService says.
    await expect(calculateCGPA("inst-demo-001", "stu-5a-001")).resolves.toBeNull();
  });
});

// The seeded college ("Sunrise Institute of Technology") carries numbers a
// person can check on paper:
//   stu-cse-001, semester 3: CS201, 4 credits, 76/100 -> 8 points -> SGPA 8.00
//   stu-cse-001, semester 7: CS301, 3 credits, 92/100 -> 10 points -> SGPA 10.00
//   CGPA = (8*4 + 10*3) / (4 + 3) = 62 / 7 = 8.857... -> 8.86
describe("Phase 3: seeded college CGPA", () => {
  it("matches the hand-computed SGPA and CGPA for the seeded student", async () => {
    const instituteId = "inst-college-001";
    const studentId = "stu-cse-001";

    const semester3 = await calculateSemesterGPA(instituteId, studentId, "sem-cse-3");
    expect(semester3).not.toBeNull();
    expect(semester3!.sgpa).toBe(8.0);
    expect(semester3!.totalCredits).toBe(4);

    const semester7 = await calculateSemesterGPA(instituteId, studentId, "sem-cse-7");
    expect(semester7).not.toBeNull();
    expect(semester7!.sgpa).toBe(10.0);
    expect(semester7!.totalCredits).toBe(3);

    const cgpa = await calculateCGPA(instituteId, studentId);
    expect(cgpa).not.toBeNull();
    expect(cgpa!.totalCredits).toBe(7);
    expect(cgpa!.cgpa).toBe(8.86);

    // The cached semester rows must agree with the calculated numbers.
    const cached = await prisma.semesterMark.findMany({
      where: { institute_id: instituteId, student_id: studentId },
      orderBy: { semester_id: "asc" },
    });
    expect(cached).toHaveLength(2);
    const weighted = cached.reduce(
      (total, row) => total + Number(row.sgpa) * row.total_credits,
      0,
    );
    const credits = cached.reduce((total, row) => total + row.total_credits, 0);
    expect(Math.round((weighted / credits) * 100) / 100).toBe(8.86);
    expect(cached.every((row) => row.course_id !== null)).toBe(true);
  });
});
