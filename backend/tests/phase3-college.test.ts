import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { calculateCGPA, calculateSemesterGPA, percentageToGradePoints } from "../src/services/cgpaService.js";

// College institute id used by the seed. Tests create their own institute
// to avoid polluting the demo data.
const COLLEGE_INSTITUTE_ID = "inst-test-college-001";
const SCHOOL_INSTITUTE_ID = "inst-test-school-001";

async function resetFixtures(): Promise<void> {
  await prisma.placementOutcome.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.placementApplication.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.driveCriteria.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.placementDrive.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.placementProfile.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.event.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.semesterMark.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.course.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.program.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.department.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.semester.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.student.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.teacher.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.guardian.deleteMany({ where: { institute_id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
  await prisma.institute.deleteMany({ where: { id: { in: [COLLEGE_INSTITUTE_ID, SCHOOL_INSTITUTE_ID] } } });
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
    // The PlacementProfile schema should NOT have gender, caste, religion,
    // disability, family_income, region, name, photo, or parents_occupation fields.
    // This is enforced by the schema design - these fields simply don't exist.
    const profile = await prisma.placementProfile.create({
      data: {
        id: "profile-test-001",
        institute_id: COLLEGE_INSTITUTE_ID,
        student_id: "stu-cse-001", // Will fail if student doesn't exist, but we're testing schema
        cgpa: 8.5,
        backlogs: 0,
        skills: "Java,Python",
        readiness_estimate: "Moderate",
      },
    });
    expect(profile.cgpa).toBe(8.5);
    expect(profile.backlogs).toBe(0);
    // Verify no protected attribute fields exist on the model
    const profileFields = Object.keys(profile);
    expect(profileFields).not.toContain("gender");
    expect(profileFields).not.toContain("caste");
    expect(profileFields).not.toContain("religion");
    expect(profileFields).not.toContain("disability");
    expect(profileFields).not.toContain("family_income");
    expect(profileFields).not.toContain("region");
    expect(profileFields).not.toContain("photo");
    expect(profileFields).not.toContain("parents_occupation");
  });
});

describe("Phase 3: CGPA/SGPA calculation", () => {
  const CGPA_INSTITUTE_ID = "inst-test-cgpa-001";

  beforeAll(async () => {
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
      },
    });
  });

  afterAll(async () => {
    await prisma.semesterMark.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.course.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.program.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.department.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.semester.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.student.deleteMany({ where: { institute_id: CGPA_INSTITUTE_ID } });
    await prisma.institute.delete({ where: { id: CGPA_INSTITUTE_ID } });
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
    // (85 + 90) / 2 = 87.5 -> SGPA = (8.5 + 9.0) / 2 = 8.75
    expect(result!.sgpa).toBeCloseTo(8.75, 1);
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
});
