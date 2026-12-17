// Synthetic demo data only. No real students, parents or contact details.
// Idempotent: every row has a deterministic id and is upserted, so the seed can
// be re-run safely (for example after `npm run db:reset`).

import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { prisma } from "../src/db/prisma.js";
import { safeErrorForLog } from "../src/logging/errors.js";

export const INSTITUTE_ID = "inst-demo-001";

// The demo dataset is anchored to a fixed date so data (and tests) are stable.
const DEMO_TODAY = "2026-11-25";

function day(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function eachWeekday(startISO: string, endISO: string): string[] {
  const days: string[] = [];
  const end = day(endISO);
  for (const cursor = day(startISO); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      days.push(cursor.toISOString().slice(0, 10));
    }
  }
  return days;
}

const ATTENDANCE_DAYS = eachWeekday("2026-10-27", DEMO_TODAY);

interface TeacherSeed {
  id: string;
  name: string;
  email: string;
  password: string;
  assigned_class: string;
}

const TEACHERS: TeacherSeed[] = [
  { id: "tch-5a-001", name: "demo teacher1", email: "teacherdemo1@gmail.com", assigned_class: "5A", password: "1234" },
  { id: "tch-6a-001", name: "demo teacher2", email: "teacherdemo2@gmail.com", assigned_class: "6A", password: "1234" },
];

interface StudentSeed {
  id: string;
  name: string;
  class: string;
  roll_number: string;
  base_score: number;
}

const STUDENTS: StudentSeed[] = [
  { id: "stu-5a-001", name: "Aarav Reddy", class: "5A", roll_number: "5A-01", base_score: 52 },
  { id: "stu-5a-002", name: "Sai Kumar", class: "5A", roll_number: "5A-02", base_score: 66 },
  { id: "stu-5a-003", name: "Bhavya Nandini", class: "5A", roll_number: "5A-03", base_score: 72 },
  { id: "stu-6a-001", name: "Rohan Das", class: "6A", roll_number: "6A-01", base_score: 58 },
  { id: "stu-6a-002", name: "Meera Iyer", class: "6A", roll_number: "6A-02", base_score: 80 },
  { id: "stu-6a-003", name: "Karthik Varma", class: "6A", roll_number: "6A-03", base_score: 64 },
  { id: "stu-5a-004", name: "Husamuddin", class: "5A", roll_number: "5A-04", base_score: 70 },
];

interface GuardianSeed {
  id: string;
  name: string;
  language: "en" | "te";
}

// G1 and G2 each have one different child, so parent A can be refused access to
// parent B's child. G2 prefers Telugu. G3 and G4 each have two children.
const GUARDIANS: GuardianSeed[] = [
  { id: "gdn-001", name: "Ramesh Reddy", language: "en" },
  { id: "gdn-002", name: "Sunita Kumar", language: "te" },
  { id: "gdn-003", name: "Anil Das", language: "en" },
  { id: "gdn-004", name: "Padma Nandini", language: "en" },
  { id: "gdn-005", name: "HMN-parent", language: "en" },
];

interface LinkSeed {
  id: string;
  guardian_id: string;
  student_id: string;
  relationship: string;
  is_fee_contact: boolean;
}

// Exactly one fee-contact guardian per student.
const LINKS: LinkSeed[] = [
  { id: "lnk-001", guardian_id: "gdn-001", student_id: "stu-5a-001", relationship: "father", is_fee_contact: true },
  { id: "lnk-002", guardian_id: "gdn-002", student_id: "stu-5a-002", relationship: "mother", is_fee_contact: true },
  { id: "lnk-003", guardian_id: "gdn-003", student_id: "stu-6a-001", relationship: "father", is_fee_contact: true },
  { id: "lnk-004", guardian_id: "gdn-003", student_id: "stu-6a-002", relationship: "guardian", is_fee_contact: true },
  { id: "lnk-005", guardian_id: "gdn-004", student_id: "stu-5a-003", relationship: "mother", is_fee_contact: true },
  { id: "lnk-006", guardian_id: "gdn-004", student_id: "stu-6a-003", relationship: "aunt", is_fee_contact: true },
  { id: "lnk-007", guardian_id: "gdn-005", student_id: "stu-5a-004", relationship: "parent", is_fee_contact: true },
];

interface CodeSeed {
  id: string;
  code: string;
  role: "guardian" | "teacher";
  guardian_id?: string;
  teacher_id?: string;
}

// Readable demo codes. None used, all valid for 30 days from DEMO_TODAY.
const ACTIVATION_CODES: CodeSeed[] = [
  { id: "act-001", code: "PARENT-A1B2", role: "guardian", guardian_id: "gdn-001" },
  { id: "act-002", code: "PARENT-C3D4", role: "guardian", guardian_id: "gdn-002" },
  { id: "act-003", code: "PARENT-E5F6", role: "guardian", guardian_id: "gdn-003" },
  { id: "act-004", code: "PARENT-G7H8", role: "guardian", guardian_id: "gdn-004" },
  { id: "act-005", code: "TEACHER-J9K1", role: "teacher", teacher_id: "tch-5a-001" },
  { id: "act-006", code: "TEACHER-L3M4", role: "teacher", teacher_id: "tch-6a-001" },
  { id: "act-007", code: "PARENT-H5M9", role: "guardian", guardian_id: "gdn-005" },
];

const SUBJECTS = ["Mathematics", "English", "Science", "Telugu"];
const TESTS = [
  { name: "Unit Test 1", date: "2026-10-10" },
  { name: "Unit Test 2", date: "2026-10-31" },
  { name: "Unit Test 3", date: "2026-11-21" },
] as const;

// Aarav's maths scores improve visibly across the three tests.
const SCORE_OVERRIDES: Record<string, number[]> = {
  "stu-5a-001|Mathematics": [52, 67, 84],
  "stu-5a-004|Mathematics": [62, 70, 78],
};

// ---------------------------------------------------------------------------
// Phase 3 — College (COLLEGE institute) seed data
// ---------------------------------------------------------------------------

export const COLLEGE_INSTITUTE_ID = "inst-college-001";

interface CollegeTeacherSeed {
  id: string;
  name: string;
  email: string;
  password: string;
}

const COLLEGE_TEACHERS: CollegeTeacherSeed[] = [
  { id: "tch-cse-001", name: "demo college teacher1", email: "teacherdemo3@gmail.com", password: "1234" },
];

interface CollegeGuardianSeed {
  id: string;
  name: string;
  language: "en" | "te";
}

const COLLEGE_GUARDIANS: CollegeGuardianSeed[] = [
  { id: "gdn-cse-001", name: "College Parent 1", language: "en" },
];

interface CollegeStudentSeed {
  id: string;
  name: string;
  roll_number: string;
  program_id: string;
  semester_no: number;
  // Snapshot of the CGPA the marks below produce (hand-checked in
  // tests/phase3-college.test.ts).
  current_cgpa: number;
  total_credits: number;
}

// Two final-year students (semester 7) and two mid-course students.
const COLLEGE_STUDENTS: CollegeStudentSeed[] = [
  { id: "stu-cse-001", name: "Arjun Rao", roll_number: "20CS001", program_id: "prog-btech-cse-001", semester_no: 7, current_cgpa: 8.86, total_credits: 7 },
  { id: "stu-cse-002", name: "Priya Sharma", roll_number: "20CS002", program_id: "prog-btech-cse-001", semester_no: 7, current_cgpa: 7.0, total_credits: 3 },
  { id: "stu-cse-003", name: "Karthik Menon", roll_number: "20CS003", program_id: "prog-btech-cse-001", semester_no: 5, current_cgpa: 6.0, total_credits: 4 },
  { id: "stu-cse-004", name: "Sneha Reddy", roll_number: "20CS004", program_id: "prog-btech-cse-001", semester_no: 5, current_cgpa: 9.0, total_credits: 4 },
];

const COLLEGE_LINKS: LinkSeed[] = [
  { id: "lnk-cse-001", guardian_id: "gdn-cse-001", student_id: "stu-cse-001", relationship: "father", is_fee_contact: true },
  { id: "lnk-cse-002", guardian_id: "gdn-cse-001", student_id: "stu-cse-002", relationship: "mother", is_fee_contact: false },
  { id: "lnk-cse-003", guardian_id: "gdn-cse-001", student_id: "stu-cse-003", relationship: "father", is_fee_contact: false },
  { id: "lnk-cse-004", guardian_id: "gdn-cse-001", student_id: "stu-cse-004", relationship: "mother", is_fee_contact: false },
];

const COLLEGE_ACTIVATION_CODES: CodeSeed[] = [
  { id: "act-cse-001", code: "COLLEGE-A1B2", role: "guardian", guardian_id: "gdn-cse-001" },
  { id: "act-cse-002", code: "COLLEGE-T3K1", role: "teacher", teacher_id: "tch-cse-001" },
];

const COLLEGE_DEPARTMENTS = [
  { id: "dept-cse-001", name: "Computer Science & Engineering", code: "CSE" },
];

const COLLEGE_PROGRAMS = [
  { id: "prog-btech-cse-001", name: "B.Tech Computer Science", department_id: "dept-cse-001", duration_years: 4 },
];

const COLLEGE_COURSES = [
  { id: "course-cs101", name: "Programming Fundamentals", code: "CS101", semester_no: 1, credits: 4 },
  { id: "course-cs102", name: "Data Structures", code: "CS102", semester_no: 2, credits: 3 },
  { id: "course-cs201", name: "Database Systems", code: "CS201", semester_no: 3, credits: 4 },
  { id: "course-cs202", name: "Operating Systems", code: "CS202", semester_no: 4, credits: 4 },
  { id: "course-cs301", name: "Computer Networks", code: "CS301", semester_no: 7, credits: 3 },
  { id: "course-cs401", name: "Software Engineering", code: "CS401", semester_no: 8, credits: 3 },
];

const COLLEGE_SEMESTERS = [
  { id: "sem-cse-1", name: "Semester 1", number: 1, start_date: "2024-08-01", end_date: "2024-12-15", is_active: false },
  { id: "sem-cse-2", name: "Semester 2", number: 2, start_date: "2025-01-10", end_date: "2025-05-15", is_active: false },
  { id: "sem-cse-3", name: "Semester 3", number: 3, start_date: "2025-08-01", end_date: "2025-12-15", is_active: false },
  { id: "sem-cse-4", name: "Semester 4", number: 4, start_date: "2026-01-10", end_date: "2026-05-15", is_active: true },
  { id: "sem-cse-5", name: "Semester 5", number: 5, start_date: "2026-08-01", end_date: "2026-12-15", is_active: false },
  { id: "sem-cse-6", name: "Semester 6", number: 6, start_date: "2027-01-10", end_date: "2027-05-15", is_active: false },
  { id: "sem-cse-7", name: "Semester 7", number: 7, start_date: "2027-08-01", end_date: "2027-12-15", is_active: false },
  { id: "sem-cse-8", name: "Semester 8", number: 8, start_date: "2028-01-10", end_date: "2028-05-15", is_active: false },
];

const COLLEGE_EVENTS = [
  { id: "event-cse-001", title: "Annual Tech Fest", date: "2026-10-15", description: "College technical festival with coding competitions.", department_id: null, program_id: null },
  { id: "event-cse-002", title: "Placement Drive Orientation", date: "2026-09-01", description: "Orientation for final year placement drive.", department_id: "dept-cse-001", program_id: "prog-btech-cse-001" },
];

const COLLEGE_DRIVES = [
  { id: "drive-cse-001", name: "Campus Placement Drive 2026", date: "2026-11-20" },
];

const COLLEGE_DRIVE_CRITERIA = [
  { id: "criteria-cse-001", drive_id: "drive-cse-001", min_cgpa: 7.0, max_backlogs: 0, required_skills: "Java,Python,SQL" },
];

const COLLEGE_APPLICATIONS = [
  { id: "app-cse-001", drive_id: "drive-cse-001", student_id: "stu-cse-001", status: "applied" },
  { id: "app-cse-002", drive_id: "drive-cse-001", student_id: "stu-cse-002", status: "shortlisted" },
  { id: "app-cse-003", drive_id: "drive-cse-001", student_id: "stu-cse-004", status: "selected" },
];

const COLLEGE_OUTCOMES = [
  { id: "outcome-cse-001", application_id: "app-cse-003", selected: true, company: "TechCorp", package: 850000.00 },
];

const COLLEGE_PLACEMENT_PROFILES = [
  { id: "profile-cse-001", student_id: "stu-cse-001", cgpa: 8.86, backlogs: 0, attendance_percentage: 92.5, aptitude_score: 78, technical_score: 85, communication_score: 72, projects: 2, internships: 1, certifications: 1 },
  { id: "profile-cse-002", student_id: "stu-cse-002", cgpa: 7.0, backlogs: 1, attendance_percentage: 81.4, aptitude_score: 64, technical_score: 70, communication_score: 68, projects: 1, internships: 0, certifications: 0 },
  { id: "profile-cse-003", student_id: "stu-cse-003", cgpa: 6.0, backlogs: 2, attendance_percentage: 74.2, aptitude_score: 55, technical_score: 58, communication_score: 60, projects: 1, internships: 0, certifications: 0 },
  { id: "profile-cse-004", student_id: "stu-cse-004", cgpa: 9.0, backlogs: 0, attendance_percentage: 96.0, aptitude_score: 88, technical_score: 91, communication_score: 84, projects: 3, internships: 2, certifications: 2 },
];

// College marks drive the CGPA calculation (see cgpaService). The numbers are
// chosen so the expected SGPA/CGPA can be checked by hand:
//   stu-cse-001, semester 3:  CS201, 4 credits, 76/100 -> 8 points -> SGPA 8.00
//   stu-cse-001, semester 7:  CS301, 3 credits, 92/100 -> 10 points -> SGPA 10.00
//   CGPA = (8*4 + 10*3) / (4 + 3) = 62/7 = 8.86
const COLLEGE_MARKS = [
  { id: "cmark-cse-001-s3", student_id: "stu-cse-001", semester_id: "sem-cse-3", course_id: "course-cs201", subject: "Database Systems", credits: 4, score: 76 },
  { id: "cmark-cse-001-s7", student_id: "stu-cse-001", semester_id: "sem-cse-7", course_id: "course-cs301", subject: "Computer Networks", credits: 3, score: 92 },
  { id: "cmark-cse-002-s7", student_id: "stu-cse-002", semester_id: "sem-cse-7", course_id: "course-cs301", subject: "Computer Networks", credits: 3, score: 68 },
  { id: "cmark-cse-003-s4", student_id: "stu-cse-003", semester_id: "sem-cse-4", course_id: "course-cs202", subject: "Operating Systems", credits: 4, score: 55 },
  { id: "cmark-cse-004-s4", student_id: "stu-cse-004", semester_id: "sem-cse-4", course_id: "course-cs202", subject: "Operating Systems", credits: 4, score: 88 },
];

// Cached semester rows, one per student per semester/course. `sgpa` is that
// semester's SGPA and `total_credits` the credits it covers, so aggregating
// these rows reproduces the CGPA that cgpaService computes from the marks.
const COLLEGE_SEMESTER_MARKS = [
  { id: "semmark-cse-001-s3", student_id: "stu-cse-001", semester_id: "sem-cse-3", course_id: "course-cs201", sgpa: 8.0, total_credits: 4 },
  { id: "semmark-cse-001-s7", student_id: "stu-cse-001", semester_id: "sem-cse-7", course_id: "course-cs301", sgpa: 10.0, total_credits: 3 },
  { id: "semmark-cse-002-s7", student_id: "stu-cse-002", semester_id: "sem-cse-7", course_id: "course-cs301", sgpa: 7.0, total_credits: 3 },
  { id: "semmark-cse-003-s4", student_id: "stu-cse-003", semester_id: "sem-cse-4", course_id: "course-cs202", sgpa: 6.0, total_credits: 4 },
  { id: "semmark-cse-004-s4", student_id: "stu-cse-004", semester_id: "sem-cse-4", course_id: "course-cs202", sgpa: 9.0, total_credits: 4 },
];

interface FeeSeed {
  id: string;
  student_id: string;
  amount: string;
  due_date: string;
  paid: boolean;
}

const FEES: FeeSeed[] = STUDENTS.flatMap((student) => {
  const overdue = student.id === "stu-6a-003"; // one clearly overdue payment
  return [
    {
      id: `fee-${student.id}-term1`,
      student_id: student.id,
      amount: "4500.00",
      due_date: "2026-09-15",
      paid: !overdue,
    },
    {
      id: `fee-${student.id}-term2`,
      student_id: student.id,
      amount: "4500.00",
      due_date: "2026-12-15",
      paid: false,
    },
  ];
});

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function attendanceStatus(seedKey: string): "present" | "absent" | "late" {
  const bucket = stableHash(seedKey) % 100;
  if (bucket < 7) return "absent";
  if (bucket < 15) return "late";
  return "present";
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function clampScore(value: number): number {
  return Math.min(98, Math.max(35, value));
}

// Runs tasks with bounded concurrency: remote Postgres round-trips dominate the
// seed time, and the pg pool cannot handle unbounded parallelism.
async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<unknown>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) return;
      await task(item);
    }
  });
  await Promise.all(workers);
}

// Row counts the seed owns in the demo SCHOOL institute. Counts are
// institute-scoped so the college fixtures below cannot make them drift.
export const EXPECTED_COUNTS = {
  institute: 1,
  teacher: TEACHERS.length,
  student: STUDENTS.length,
  guardian: GUARDIANS.length,
  guardian_student_link: LINKS.length,
  activation_code: ACTIVATION_CODES.length,
  attendance: ATTENDANCE_DAYS.length * STUDENTS.length,
  marks: STUDENTS.length * SUBJECTS.length * TESTS.length,
  announcement: 3,
  fee: FEES.length,
  escalation: 2,
  audit_log: 2,
} as const;

// Row counts the seed owns in the demo COLLEGE institute.
export const COLLEGE_EXPECTED_COUNTS = {
  institute: 1,
  teacher: COLLEGE_TEACHERS.length,
  student: COLLEGE_STUDENTS.length,
  guardian: COLLEGE_GUARDIANS.length,
  guardian_student_link: COLLEGE_LINKS.length,
  activation_code: COLLEGE_ACTIVATION_CODES.length,
  attendance: 0,
  marks: COLLEGE_MARKS.length,
  announcement: 0,
  fee: 0,
  escalation: 0,
  audit_log: 0,
  // College structure
  department: COLLEGE_DEPARTMENTS.length,
  program: COLLEGE_PROGRAMS.length,
  course: COLLEGE_COURSES.length,
  semester: COLLEGE_SEMESTERS.length,
  semester_mark: COLLEGE_SEMESTER_MARKS.length,
  event: COLLEGE_EVENTS.length,
  placement_profile: COLLEGE_PLACEMENT_PROFILES.length,
  placement_drive: COLLEGE_DRIVES.length,
  drive_criteria: COLLEGE_DRIVE_CRITERIA.length,
  placement_application: COLLEGE_APPLICATIONS.length,
  placement_outcome: COLLEGE_OUTCOMES.length,
} as const;

export async function seed(): Promise<void> {
  await prisma.institute.upsert({
    where: { id: INSTITUTE_ID },
    update: { name: "Sunrise Public School (demo)", type: "SCHOOL" },
    create: { id: INSTITUTE_ID, name: "Sunrise Public School (demo)", type: "SCHOOL" },
  });

  // Phase 3: College institute
  await prisma.institute.upsert({
    where: { id: COLLEGE_INSTITUTE_ID },
    update: { name: "Sunrise Institute of Technology", type: "COLLEGE" },
    create: { id: COLLEGE_INSTITUTE_ID, name: "Sunrise Institute of Technology", type: "COLLEGE" },
  });

  // Phase 2: the school structure behind the legacy string columns.
  // Classes are derived from the Student.class / Teacher.assigned_class labels,
  // sections from the trailing letter ("5A" -> "A"), and subjects from the
  // fixed SUBJECTS list. The migration backfills the same shape on an existing
  // database; the seed builds it on a fresh one. Rows are matched on their
  // natural keys so both paths converge without duplicate classes.
  const classIds = new Map<string, string>();
  const sectionIds = new Map<string, string>();
  const subjectIds = new Map<string, string>();
  const sectionNameOf = (className: string): string =>
    /[A-Za-z]+$/.exec(className)?.[0] ?? "A";
  const gradeLevelOf = (className: string): number | null => {
    const digits = /^\d+/.exec(className)?.[0];
    return digits ? Number(digits) : null;
  };

  for (const className of [
    ...new Set([...STUDENTS.map((student) => student.class), ...TEACHERS.map((teacher) => teacher.assigned_class)]),
  ].sort()) {
    const cls = await prisma.class.upsert({
      where: { institute_id_name: { institute_id: INSTITUTE_ID, name: className } },
      update: { grade_level: gradeLevelOf(className) },
      create: {
        id: `cls-${slug(className)}`,
        institute_id: INSTITUTE_ID,
        name: className,
        grade_level: gradeLevelOf(className),
      },
    });
    classIds.set(className, cls.id);

    const sectionName = sectionNameOf(className);
    const section = await prisma.section.upsert({
      where: {
        institute_id_class_id_name: {
          institute_id: INSTITUTE_ID,
          class_id: cls.id,
          name: sectionName,
        },
      },
      update: {},
      create: {
        id: `sec-${slug(className)}-${slug(sectionName)}`,
        institute_id: INSTITUTE_ID,
        class_id: cls.id,
        name: sectionName,
      },
    });
    sectionIds.set(className, section.id);

    for (const subject of SUBJECTS) {
      const row = await prisma.subject.upsert({
        where: {
          institute_id_class_id_name: {
            institute_id: INSTITUTE_ID,
            class_id: cls.id,
            name: subject,
          },
        },
        update: {},
        create: {
          id: `sub-${slug(className)}-${slug(subject)}`,
          institute_id: INSTITUTE_ID,
          class_id: cls.id,
          name: subject,
        },
      });
      subjectIds.set(`${cls.id}|${subject}`, row.id);
    }
  }

  await runWithConcurrency(TEACHERS, 4, async (teacher) => {
    await prisma.teacher.upsert({
      where: { id: teacher.id },
      update: { name: teacher.name, assigned_class: teacher.assigned_class, email: teacher.email, password_hash: createHash("sha256").update(teacher.password).digest("hex") },
      create: {
        id: teacher.id,
        institute_id: INSTITUTE_ID,
        name: teacher.name,
        assigned_class: teacher.assigned_class,
        email: teacher.email,
        password_hash: createHash("sha256").update(teacher.password).digest("hex"),
      },
    });

    // Phase 2: TeacherClass is the source of truth for class scoping.
    const classId = classIds.get(teacher.assigned_class);
    if (!classId) return;
    const existing = await prisma.teacherClass.findFirst({
      where: { institute_id: INSTITUTE_ID, teacher_id: teacher.id, class_id: classId },
    });
    if (existing) return;
    await prisma.teacherClass.create({
      data: {
        id: `tc-${teacher.id}-${classId}`,
        institute_id: INSTITUTE_ID,
        teacher_id: teacher.id,
        class_id: classId,
        section_id: sectionIds.get(teacher.assigned_class) ?? null,
      },
    });
  });

  await runWithConcurrency(STUDENTS, 4, (student) =>
    prisma.student.upsert({
      where: { id: student.id },
      update: {
        name: student.name,
        class: student.class,
        roll_number: student.roll_number,
        class_id: classIds.get(student.class) ?? null,
        section_id: sectionIds.get(student.class) ?? null,
      },
      create: {
        id: student.id,
        institute_id: INSTITUTE_ID,
        name: student.name,
        class: student.class,
        roll_number: student.roll_number,
        class_id: classIds.get(student.class) ?? null,
        section_id: sectionIds.get(student.class) ?? null,
      },
    }),
  );

  await runWithConcurrency(GUARDIANS, 4, (guardian) =>
    prisma.guardian.upsert({
      where: { id: guardian.id },
      // language is the parent's saved choice, so re-seeding must not reset it.
      update: { name: guardian.name },
      create: {
        id: guardian.id,
        institute_id: INSTITUTE_ID,
        name: guardian.name,
        language: guardian.language,
        telegram_chat_id: null,
      },
    }),
  );

  await runWithConcurrency(LINKS, 4, (link) =>
    prisma.guardianStudentLink.upsert({
      where: { id: link.id },
      update: {
        relationship: link.relationship,
        is_fee_contact: link.is_fee_contact,
        verified: true,
      },
      create: {
        id: link.id,
        institute_id: INSTITUTE_ID,
        guardian_id: link.guardian_id,
        student_id: link.student_id,
        relationship: link.relationship,
        is_fee_contact: link.is_fee_contact,
        verified: true,
      },
    }),
  );

  await runWithConcurrency(ACTIVATION_CODES, 4, (entry) => {
    const expires_at = new Date(Date.parse(`${DEMO_TODAY}T00:00:00.000Z`) + 30 * 24 * 60 * 60 * 1000);
    return prisma.activationCode.upsert({
      where: { id: entry.id },
      update: { expires_at, used_at: null },
      create: {
        id: entry.id,
        institute_id: INSTITUTE_ID,
        code: entry.code,
        role: entry.role,
        guardian_id: entry.guardian_id ?? null,
        teacher_id: entry.teacher_id ?? null,
        expires_at,
        used_at: null,
      },
    });
  });

  const attendanceRows = STUDENTS.flatMap((student) =>
    ATTENDANCE_DAYS.map((date) => {
      const id = `att-${student.id}-${date}`;
      return { id, student_id: student.id, date, status: attendanceStatus(id) };
    }),
  );

  await runWithConcurrency(attendanceRows, 8, (row) =>
    prisma.attendance.upsert({
      where: { id: row.id },
      update: { status: row.status },
      create: {
        id: row.id,
        institute_id: INSTITUTE_ID,
        student_id: row.student_id,
        date: day(row.date),
        status: row.status,
      },
    }),
  );

  const markRows = STUDENTS.flatMap((student) =>
    SUBJECTS.flatMap((subject) =>
      TESTS.map((test, testIndex) => {
        const override = SCORE_OVERRIDES[`${student.id}|${subject}`];
        const subjectOffset = (SUBJECTS.indexOf(subject) * 5 + STUDENTS.indexOf(student) * 3) % 9 - 4;
        const score = override
          ? override[testIndex]
          : clampScore(student.base_score + subjectOffset + testIndex * 2);

        return {
          id: `mark-${student.id}-${slug(subject)}-${slug(test.name)}`,
          student_id: student.id,
          subject,
          test_name: test.name,
          date: test.date,
          score,
        };
      }),
    ),
  );

  await runWithConcurrency(markRows, 8, async (row) => {
    if (row.score === undefined) return;
    const student = STUDENTS.find((candidate) => candidate.id === row.student_id);
    const classId = student ? classIds.get(student.class) : undefined;
    const subjectId = classId ? subjectIds.get(`${classId}|${row.subject}`) ?? null : null;
    await prisma.mark.upsert({
      where: { id: row.id },
      update: { score: row.score, max_score: 100, date: day(row.date), subject_id: subjectId },
      create: {
        id: row.id,
        institute_id: INSTITUTE_ID,
        student_id: row.student_id,
        subject: row.subject,
        subject_id: subjectId,
        test_name: row.test_name,
        score: row.score,
        max_score: 100,
        date: day(row.date),
      },
    });
  });

  await runWithConcurrency(FEES, 4, (fee) =>
    prisma.fee.upsert({
      where: { id: fee.id },
      update: { amount: fee.amount, due_date: day(fee.due_date), paid: fee.paid },
      create: {
        id: fee.id,
        institute_id: INSTITUTE_ID,
        student_id: fee.student_id,
        amount: fee.amount,
        due_date: day(fee.due_date),
        paid: fee.paid,
      },
    }),
  );

  const announcements = [
    {
      id: "ann-5a-sports",
      class: "5A",
      text: "Annual sports day is on 12 December. Parents are welcome to attend.",
      status: "approved" as const,
      created_by_teacher_id: "tch-5a-001",
    },
    {
      id: "ann-5a-exam",
      class: "5A",
      text: "పరీక్ష ఫలితాలు డిసెంబర్ 1న పంపబడతాయి.",
      status: "approved" as const,
      created_by_teacher_id: "tch-5a-001",
    },
    {
      id: "ann-6a-draft",
      class: "6A",
      text: "Unit test 3 results will be shared next week.",
      status: "draft" as const,
      created_by_teacher_id: "tch-6a-001",
    },
  ];

  for (const announcement of announcements) {
    await prisma.announcement.upsert({
      where: { id: announcement.id },
      update: { text: announcement.text, status: announcement.status },
      create: {
        id: announcement.id,
        institute_id: INSTITUTE_ID,
        class: announcement.class,
        text: announcement.text,
        status: announcement.status,
        created_by_teacher_id: announcement.created_by_teacher_id,
      },
    });
  }

  const escalations = [
    {
      id: "esc-001",
      guardian_id: "gdn-002",
      student_id: "stu-5a-002",
      question: "Sai was absent on Monday. Could you share the class notes?",
      status: "open" as const,
      teacher_reply: null,
    },
    {
      id: "esc-002",
      guardian_id: "gdn-001",
      student_id: "stu-5a-001",
      question: "When is the Term 2 fee due?",
      status: "closed" as const,
      teacher_reply: "The Term 2 fee is due on 15 December 2026.",
    },
  ];

  for (const escalation of escalations) {
    await prisma.escalation.upsert({
      where: { id: escalation.id },
      update: { status: escalation.status, teacher_reply: escalation.teacher_reply },
      create: {
        id: escalation.id,
        institute_id: INSTITUTE_ID,
        guardian_id: escalation.guardian_id,
        student_id: escalation.student_id,
        question: escalation.question,
        status: escalation.status,
        teacher_reply: escalation.teacher_reply,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Phase 3: College institute data
  // ---------------------------------------------------------------------------

  // Departments
  await runWithConcurrency(COLLEGE_DEPARTMENTS, 4, (dept) =>
    prisma.department.upsert({
      where: { id: dept.id },
      update: { name: dept.name, code: dept.code },
      create: {
        id: dept.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        name: dept.name,
        code: dept.code,
      },
    }),
  );

  // Programs
  await runWithConcurrency(COLLEGE_PROGRAMS, 4, (prog) =>
    prisma.program.upsert({
      where: { id: prog.id },
      update: { name: prog.name, department_id: prog.department_id, duration_years: prog.duration_years },
      create: {
        id: prog.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        department_id: prog.department_id,
        name: prog.name,
        duration_years: prog.duration_years,
      },
    }),
  );

  // Courses
  await runWithConcurrency(COLLEGE_COURSES, 4, (course) =>
    prisma.course.upsert({
      where: { id: course.id },
      update: { name: course.name, code: course.code, semester_no: course.semester_no, credits: course.credits },
      create: {
        id: course.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        program_id: "prog-btech-cse-001",
        name: course.name,
        code: course.code,
        semester_no: course.semester_no,
        credits: course.credits,
      },
    }),
  );

  // Semesters
  await runWithConcurrency(COLLEGE_SEMESTERS, 4, (sem) =>
    prisma.semester.upsert({
      where: { id: sem.id },
      update: { name: sem.name, number: sem.number, start_date: day(sem.start_date), end_date: day(sem.end_date), is_active: sem.is_active },
      create: {
        id: sem.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        program_id: "prog-btech-cse-001",
        name: sem.name,
        number: sem.number,
        start_date: day(sem.start_date),
        end_date: day(sem.end_date),
        is_active: sem.is_active,
      },
    }),
  );

  // College teachers. `assigned_class` is "" rather than null because the live
  // database still has teacher.assigned_class NOT NULL (pre-existing drift,
  // see docs/drift.md). A college teacher has no class, so an empty label keeps
  // the column honest without inventing a class.
  await runWithConcurrency(COLLEGE_TEACHERS, 4, (teacher) =>
    prisma.teacher.upsert({
      where: { id: teacher.id },
      update: { name: teacher.name, assigned_class: "", email: teacher.email, password_hash: createHash("sha256").update(teacher.password).digest("hex") },
      create: {
        id: teacher.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        name: teacher.name,
        assigned_class: "",
        email: teacher.email,
        password_hash: createHash("sha256").update(teacher.password).digest("hex"),
      },
    }),
  );

  // College students
  await runWithConcurrency(COLLEGE_STUDENTS, 4, (student) =>
    prisma.student.upsert({
      where: { id: student.id },
      update: {
        name: student.name,
        class: "",
        roll_number: student.roll_number,
        program_id: student.program_id,
        semester_no: student.semester_no,
        current_semester: student.semester_no,
        current_cgpa: student.current_cgpa,
        total_credits: student.total_credits,
      },
      create: {
        id: student.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        name: student.name,
        class: "",
        roll_number: student.roll_number,
        program_id: student.program_id,
        semester_no: student.semester_no,
        current_semester: student.semester_no,
        current_cgpa: student.current_cgpa,
        total_credits: student.total_credits,
      },
    }),
  );

  // College guardians
  await runWithConcurrency(COLLEGE_GUARDIANS, 4, (guardian) =>
    prisma.guardian.upsert({
      where: { id: guardian.id },
      update: { name: guardian.name },
      create: {
        id: guardian.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        name: guardian.name,
        language: guardian.language,
        telegram_chat_id: null,
      },
    }),
  );

  // College links
  await runWithConcurrency(COLLEGE_LINKS, 4, (link) =>
    prisma.guardianStudentLink.upsert({
      where: { id: link.id },
      update: { relationship: link.relationship, is_fee_contact: link.is_fee_contact, verified: true },
      create: {
        id: link.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        guardian_id: link.guardian_id,
        student_id: link.student_id,
        relationship: link.relationship,
        is_fee_contact: link.is_fee_contact,
        verified: true,
      },
    }),
  );

  // College activation codes
  await runWithConcurrency(COLLEGE_ACTIVATION_CODES, 4, (entry) => {
    const expires_at = new Date(Date.parse(`${DEMO_TODAY}T00:00:00.000Z`) + 30 * 24 * 60 * 60 * 1000);
    return prisma.activationCode.upsert({
      where: { id: entry.id },
      update: { expires_at, used_at: null },
      create: {
        id: entry.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        code: entry.code,
        role: entry.role,
        guardian_id: entry.guardian_id ?? null,
        teacher_id: entry.teacher_id ?? null,
        expires_at,
        used_at: null,
      },
    });
  });

  // College events
  await runWithConcurrency(COLLEGE_EVENTS, 4, (event) =>
    prisma.event.upsert({
      where: { id: event.id },
      update: {
        title: event.title,
        description: event.description,
        date: day(event.date),
        department_id: event.department_id,
        program_id: event.program_id,
      },
      create: {
        id: event.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        title: event.title,
        description: event.description,
        date: day(event.date),
        department_id: event.department_id,
        program_id: event.program_id,
      },
    }),
  );

  // College drive
  await runWithConcurrency(COLLEGE_DRIVES, 4, (drive) =>
    prisma.placementDrive.upsert({
      where: { id: drive.id },
      update: { name: drive.name, date: day(drive.date) },
      create: {
        id: drive.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        name: drive.name,
        date: day(drive.date),
      },
    }),
  );

  // College drive criteria
  await runWithConcurrency(COLLEGE_DRIVE_CRITERIA, 4, (criteria) =>
    prisma.driveCriteria.upsert({
      where: { id: criteria.id },
      update: { min_cgpa: criteria.min_cgpa, max_backlogs: criteria.max_backlogs, required_skills: criteria.required_skills },
      create: {
        id: criteria.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        drive_id: criteria.drive_id,
        min_cgpa: criteria.min_cgpa,
        max_backlogs: criteria.max_backlogs,
        required_skills: criteria.required_skills,
      },
    }),
  );

  // College applications
  await runWithConcurrency(COLLEGE_APPLICATIONS, 4, (app) =>
    prisma.placementApplication.upsert({
      where: { id: app.id },
      update: { status: app.status },
      create: {
        id: app.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        drive_id: app.drive_id,
        student_id: app.student_id,
        status: app.status,
      },
    }),
  );

  // College outcomes
  await runWithConcurrency(COLLEGE_OUTCOMES, 4, (outcome) =>
    prisma.placementOutcome.upsert({
      where: { id: outcome.id },
      update: { selected: outcome.selected, company: outcome.company, package: outcome.package },
      create: {
        id: outcome.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        application_id: outcome.application_id,
        selected: outcome.selected,
        company: outcome.company,
        package: outcome.package,
      },
    }),
  );

  // College placement profiles (readiness inputs only, no protected attributes)
  await runWithConcurrency(COLLEGE_PLACEMENT_PROFILES, 4, (profile) =>
    prisma.placementProfile.upsert({
      where: { id: profile.id },
      update: {
        cgpa: profile.cgpa,
        backlogs: profile.backlogs,
        attendance_percentage: profile.attendance_percentage,
        aptitude_score: profile.aptitude_score,
        technical_score: profile.technical_score,
        communication_score: profile.communication_score,
        projects: profile.projects,
        internships: profile.internships,
        certifications: profile.certifications,
      },
      create: {
        id: profile.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        student_id: profile.student_id,
        cgpa: profile.cgpa,
        backlogs: profile.backlogs,
        attendance_percentage: profile.attendance_percentage,
        aptitude_score: profile.aptitude_score,
        technical_score: profile.technical_score,
        communication_score: profile.communication_score,
        projects: profile.projects,
        internships: profile.internships,
        certifications: profile.certifications,
      },
    }),
  );

  // College marks: these are what cgpaService reads. semester_id + credits are
  // required, and the legacy `subject` string stays because Mark.subject is
  // still NOT NULL in the database (documented in docs/drift.md).
  const collegeMarkRows = COLLEGE_MARKS.map((mark) => ({
    ...mark,
    test_name: "Semester Exam",
    date: mark.semester_id === "sem-cse-3" ? "2025-11-20" : mark.semester_id === "sem-cse-4" ? "2026-04-20" : "2026-11-10",
  }));

  await runWithConcurrency(collegeMarkRows, 4, (row) =>
    prisma.mark.upsert({
      where: { id: row.id },
      update: {
        subject: row.subject,
        credits: row.credits,
        score: row.score,
        max_score: 100,
        date: day(row.date),
        semester_id: row.semester_id,
      },
      create: {
        id: row.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        student_id: row.student_id,
        subject: row.subject,
        test_name: row.test_name,
        score: row.score,
        max_score: 100,
        credits: row.credits,
        date: day(row.date),
        semester_id: row.semester_id,
      },
    }),
  );

  // College semester marks
  await runWithConcurrency(COLLEGE_SEMESTER_MARKS, 4, (sm) =>
    prisma.semesterMark.upsert({
      where: { id: sm.id },
      update: { sgpa: sm.sgpa, total_credits: sm.total_credits },
      create: {
        id: sm.id,
        institute_id: COLLEGE_INSTITUTE_ID,
        student_id: sm.student_id,
        semester_id: sm.semester_id,
        course_id: sm.course_id,
        sgpa: sm.sgpa,
        total_credits: sm.total_credits,
      },
    }),
  );

  // Append-only: insert only, never update or delete.
  await prisma.auditLog.createMany({
    data: [
      {
        id: "audit-seed-001",
        institute_id: INSTITUTE_ID,
        actor_type: "system" as const,
        actor_id: null,
        action: "seed.synthetic_data_loaded",
        details: { source: "prisma/seed.ts", records: EXPECTED_COUNTS },
      },
      {
        id: "audit-seed-002",
        institute_id: INSTITUTE_ID,
        actor_type: "system" as const,
        actor_id: null,
        action: "activation_code.created",
        details: { count: ACTIVATION_CODES.length, role: "guardian+teacher" },
      },
    ],
    skipDuplicates: true,
  });
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    await seed();
    console.log("Seed complete.");
    console.log(
      `  school: teachers ${EXPECTED_COUNTS.teacher}, students ${EXPECTED_COUNTS.student}, ` +
        `guardians ${EXPECTED_COUNTS.guardian}, attendance ${EXPECTED_COUNTS.attendance}, ` +
        `marks ${EXPECTED_COUNTS.marks}, fees ${EXPECTED_COUNTS.fee}, ` +
        `activation codes ${EXPECTED_COUNTS.activation_code}`,
    );
    console.log(
      `  college: teachers ${COLLEGE_EXPECTED_COUNTS.teacher}, students ${COLLEGE_EXPECTED_COUNTS.student}, ` +
        `courses ${COLLEGE_EXPECTED_COUNTS.course}, semesters ${COLLEGE_EXPECTED_COUNTS.semester}, ` +
        `semester marks ${COLLEGE_EXPECTED_COUNTS.semester_mark}, events ${COLLEGE_EXPECTED_COUNTS.event}, ` +
        `placement profiles ${COLLEGE_EXPECTED_COUNTS.placement_profile}, drives ${COLLEGE_EXPECTED_COUNTS.placement_drive}`,
    );

    // A fresh `db:reset` prints the codes so the demo can start immediately.
    const codes = await prisma.activationCode.findMany({
      orderBy: { code: "asc" },
      include: { guardian: true, teacher: true },
    });
    console.log("\nActivation codes:");
    for (const row of codes) {
      const owner = row.guardian?.name ?? row.teacher?.name ?? "(no target)";
      const state = row.used_at ? "USED" : "unused";
      console.log(`  ${row.code.padEnd(14)} ${row.role.padEnd(8)} ${owner} (${state})`);
    }

    // Honest either way: `db:reset` clears links, `db:seed` keeps them.
    const linkedGuardians = await prisma.guardian.count({
      where: { telegram_chat_id: { not: null } },
    });
    console.log(`\nLinked Telegram chats: ${linkedGuardians} guardian(s).`);
    if (linkedGuardians === 0) {
      console.log("No Telegram links (expected after a fresh db:reset).");
    }

    // College demo logins. Credentials belong in the seed output, not the README.
    const collegeTeacher = COLLEGE_TEACHERS[0];
    const collegeGuardianCode = COLLEGE_ACTIVATION_CODES.find((entry) => entry.role === "guardian");
    console.log("\nCollege demo (Sunrise Institute of Technology):");
    if (collegeTeacher) {
      console.log(`  teacher login  ${collegeTeacher.email} / ${collegeTeacher.password}`);
    }
    if (collegeGuardianCode) {
      console.log(`  parent code    ${collegeGuardianCode.code} (Telegram activation code)`);
    }
  } catch (error) {
    console.error("Seed error:", error);
    if (error instanceof Error) {
      console.error("Error message:", error.message);
      console.error("Error stack:", error.stack);
    }
    // Never print the error object wholesale: it can contain connection details.
    console.error(`Seed failed: ${safeErrorForLog(error)}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
