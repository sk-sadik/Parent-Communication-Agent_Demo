// CGPA calculation service for colleges.
// Computes SGPA per semester and cumulative CGPA from marks.

import { prisma } from "../db/prisma.js";

export interface SubjectGrade {
  subject: string;
  credits: number;
  gradePoints: number; // 0-10 scale
  letterGrade: string;
}

export interface SemesterResult {
  semesterId: string;
  semesterName: string;
  semesterNumber: number;
  sgpa: number;
  totalCredits: number;
  subjects: SubjectGrade[];
}

export interface CGPAResult {
  cgpa: number;
  totalCredits: number;
  semesters: SemesterResult[];
  currentSemester?: number;
}

/**
 * Converts percentage score to grade points (10-point scale).
 * Standard Indian university grading:
 * 90-100: 10 (O/A+)
 * 80-89:  9 (A)
 * 70-79:  8 (B+)
 * 60-69:  7 (B)
 * 50-59:  6 (C)
 * 40-49:  5 (D/P)
 * <40:    0 (F)
 */
export function percentageToGradePoints(percentage: number): { points: number; letter: string } {
  if (percentage >= 90) return { points: 10, letter: "O" };
  if (percentage >= 80) return { points: 9, letter: "A+" };
  if (percentage >= 70) return { points: 8, letter: "A" };
  if (percentage >= 60) return { points: 7, letter: "B+" };
  if (percentage >= 50) return { points: 6, letter: "B" };
  if (percentage >= 40) return { points: 5, letter: "C" };
  return { points: 0, letter: "F" };
}

/**
 * Calculates SGPA for a semester from marks.
 */
export async function calculateSemesterGPA(
  instituteId: string,
  studentId: string,
  semesterId: string
): Promise<SemesterResult | null> {
  const marks = await prisma.mark.findMany({
    where: {
      institute_id: instituteId,
      student_id: studentId,
      semester_id: semesterId,
    },
    include: { semester: true },
  });

  if (marks.length === 0) return null;

  const firstMark = marks[0];
  if (!firstMark) return null;
  if (!firstMark.semester) return null;
  const semester = firstMark.semester;

  let totalGradePoints = 0;
  let totalCredits = 0;
  const subjects: SubjectGrade[] = [];

  for (const mark of marks) {
    const percentage = mark.max_score > 0 ? (mark.score / mark.max_score) * 100 : 0;
    const credits = mark.credits ?? 3; // Default 3 credits if not specified
    const { points, letter } = percentageToGradePoints(percentage);

    totalGradePoints += points * credits;
    totalCredits += credits;

    subjects.push({
      subject: mark.subject,
      credits,
      gradePoints: points,
      letterGrade: letter,
    });
  }

  const sgpa = totalCredits > 0 ? totalGradePoints / totalCredits : 0;

  return {
    semesterId,
    semesterName: semester.name,
    semesterNumber: semester.number,
    sgpa: Math.round(sgpa * 100) / 100,
    totalCredits,
    subjects,
  };
}

/**
 * Calculates cumulative CGPA for a student across all semesters.
 */
export async function calculateCGPA(
  instituteId: string,
  studentId: string
): Promise<CGPAResult | null> {
  const semesters = await prisma.semester.findMany({
    where: { institute_id: instituteId },
    orderBy: { number: "asc" },
  });

  if (semesters.length === 0) return null;

  const semesterResults: SemesterResult[] = [];
  let totalWeightedPoints = 0;
  let totalCredits = 0;

  for (const semester of semesters) {
    const result = await calculateSemesterGPA(instituteId, studentId, semester.id);
    if (result) {
      semesterResults.push(result);
      totalWeightedPoints += result.sgpa * result.totalCredits;
      totalCredits += result.totalCredits;
    }
  }

  if (totalCredits === 0) return null;

  const cgpa = totalWeightedPoints / totalCredits;

  // Get current semester from student record
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { current_semester: true },
  });

  return {
    cgpa: Math.round(cgpa * 100) / 100,
    totalCredits,
    semesters: semesterResults,
    currentSemester: student?.current_semester ?? undefined,
  };
}

/**
 * Updates the student's CGPA and semester marks in the database.
 * Called after marks are imported or updated.
 */
export async function updateStudentCGPA(
  instituteId: string,
  studentId: string
): Promise<CGPAResult | null> {
  const cgpaResult = await calculateCGPA(instituteId, studentId);
  if (!cgpaResult) return null;

  // Update student's current CGPA
  await prisma.student.update({
    where: { id: studentId },
    data: {
      current_cgpa: cgpaResult.cgpa,
      total_credits: cgpaResult.totalCredits,
    },
  });

  // Update or create semester marks
  for (const sem of cgpaResult.semesters) {
    // The cached row is the aggregate for the whole semester, so it carries no
    // course_id. Per-course rows are written by college mark imports. A
    // nullable column cannot be part of an upsert key, so find it first.
    const existing = await prisma.semesterMark.findFirst({
      where: {
        student_id: studentId,
        semester_id: sem.semesterId,
        course_id: null,
      },
      select: { id: true },
    });

    if (existing) {
      await prisma.semesterMark.update({
        where: { id: existing.id },
        data: {
          sgpa: sem.sgpa,
          total_credits: sem.totalCredits,
          updated_at: new Date(),
        },
      });
    } else {
      await prisma.semesterMark.create({
        data: {
          id: randomUUID(),
          institute_id: instituteId,
          student_id: studentId,
          semester_id: sem.semesterId,
          course_id: null,
          sgpa: sem.sgpa,
          total_credits: sem.totalCredits,
        },
      });
    }
  }

  return cgpaResult;
}

/**
 * Gets the CGPA result for a student (from cached SemesterMark records).
 * Much faster than recalculating from raw marks.
 */
export async function getStudentCGPA(
  instituteId: string,
  studentId: string
): Promise<CGPAResult | null> {
  const semesters = await prisma.semesterMark.findMany({
    where: {
      institute_id: instituteId,
      student_id: studentId,
    },
    include: { semester: true },
    orderBy: { semester: { number: "asc" } },
  });

  if (semesters.length === 0) {
    // Fall back to calculation if no cached data
    return calculateCGPA(instituteId, studentId);
  }

  let totalWeightedPoints = 0;
  let totalCredits = 0;
  const semesterResults: SemesterResult[] = [];

  for (const sm of semesters) {
    totalWeightedPoints += Number(sm.sgpa) * sm.total_credits;
    totalCredits += sm.total_credits;

    // Get subjects for this semester
    const marks = await prisma.mark.findMany({
      where: {
        institute_id: instituteId,
        student_id: studentId,
        semester_id: sm.semester_id,
      },
    });

    const subjects: SubjectGrade[] = marks.map((mark) => {
      const percentage = mark.max_score > 0 ? (mark.score / mark.max_score) * 100 : 0;
      const { points, letter } = percentageToGradePoints(percentage);
      return {
        subject: mark.subject,
        credits: mark.credits ?? 3,
        gradePoints: points,
        letterGrade: letter,
      };
    });

    semesterResults.push({
      semesterId: sm.semester_id,
      semesterName: sm.semester.name,
      semesterNumber: sm.semester.number,
      sgpa: Number(sm.sgpa),
      totalCredits: sm.total_credits,
      subjects,
    });
  }

  const cgpa = totalCredits > 0 ? totalWeightedPoints / totalCredits : 0;

  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { current_semester: true },
  });

  return {
    cgpa: Math.round(cgpa * 100) / 100,
    totalCredits,
    semesters: semesterResults,
    currentSemester: student?.current_semester ?? undefined,
  };
}

function randomUUID(): string {
  return crypto.randomUUID();
}