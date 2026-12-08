// CSV Import service for attendance and marks.
// Parses CSV files using SheetJS, validates rows, stores preview for teacher approval.

import { read, utils } from "xlsx";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma.js";
import { recordAudit } from "./auditService.js";
import type { ImportType, ImportStatus } from "../generated/prisma/enums.js";

export interface ImportPreviewRow {
  rowNumber: number;
  data: Record<string, unknown>;
  error?: string;
  valid: boolean;
}

export interface ImportPreview {
  batchId: string;
  fileName: string;
  type: ImportType;
  totalRows: number;
  validRows: number;
  errorRows: number;
  rows: ImportPreviewRow[];
  headers: string[];
}

export interface ImportResult {
  ok: true;
  batchId: string;
  preview: ImportPreview;
}

export interface ImportError {
  ok: false;
  error: string;
}

// Required columns for each import type
const REQUIRED_COLUMNS: Record<ImportType, string[]> = {
  attendance: ["student_id", "date", "status"],
  marks: ["student_id", "subject", "test_name", "score", "max_score", "date"],
};

const OPTIONAL_COLUMNS: Record<ImportType, string[]> = {
  attendance: ["import_batch_id"],
  marks: ["credits", "grade", "semester_id"],
};

/**
 * Parses a CSV/Excel file buffer and returns a preview for teacher approval.
 */
export async function parseImportFile(
  instituteId: string,
  teacherId: string,
  fileBuffer: Buffer,
  fileName: string,
  type: ImportType
): Promise<ImportResult | ImportError> {
  try {
    const workbook = read(fileBuffer, { type: "buffer", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return { ok: false, error: "No sheets found in file" };
    }

    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) {
      return { ok: false, error: "Sheet not found" };
    }
    const jsonData = utils.sheet_to_json(worksheet, { defval: "", raw: false });

    if (jsonData.length === 0) {
      return { ok: false, error: "File is empty or has no data rows" };
    }

    const headers = Object.keys(jsonData[0] as Record<string, unknown>);
    const required = REQUIRED_COLUMNS[type];

    // Check required columns
    const missingColumns = required.filter((col) => !headers.includes(col));
    if (missingColumns.length > 0) {
      return {
        ok: false,
        error: `Missing required columns: ${missingColumns.join(", ")}. Required: ${required.join(", ")}`,
      };
    }

    // Validate each row
    const rows: ImportPreviewRow[] = [];
    let validCount = 0;
    let errorCount = 0;

    for (let i = 0; i < jsonData.length; i++) {
      const row = jsonData[i] as Record<string, unknown>;
      const rowNumber = i + 2; // 1-indexed + header
      const errors: string[] = [];

      // Type-specific validation
      if (type === "attendance") {
        validateAttendanceRow(row, errors);
      } else if (type === "marks") {
        validateMarksRow(row, errors);
      }

      const valid = errors.length === 0;
      if (valid) validCount++;
      else errorCount++;

      rows.push({
        rowNumber,
        data: row,
        error: errors.join("; "),
        valid,
      });
    }

    // Create import batch (pending approval)
    const batchId = randomUUID();
    await prisma.importBatch.create({
      data: {
        id: batchId,
        institute_id: instituteId,
        teacher_id: teacherId,
        type,
        status: "pending",
        file_name: fileName,
        row_count: jsonData.length,
        error_count: errorCount,
      },
    });

    // Store rows for preview
    await prisma.importRow.createMany({
      data: rows.map((row) => ({
        id: randomUUID(),
        batch_id: batchId,
        row_number: row.rowNumber,
        data: row.data as any,
        error: row.error,
      })),
    });

    await recordAudit({
      instituteId,
      actorType: "teacher",
      actorId: teacherId,
      action: "import.preview",
      details: {
        batch_id: batchId,
        file_name: fileName,
        type,
        total_rows: jsonData.length,
        valid_rows: validCount,
        error_rows: errorCount,
      },
    });

    return {
      ok: true,
      batchId,
      preview: {
        batchId,
        fileName,
        type,
        totalRows: jsonData.length,
        validRows: validCount,
        errorRows: errorCount,
        rows,
        headers,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: `Failed to parse file: ${error instanceof Error ? error.message : "Unknown error"}`,
    };
  }
}

function validateAttendanceRow(row: Record<string, unknown>, errors: string[]): void {
  // student_id
  if (!row.student_id || String(row.student_id).trim() === "") {
    errors.push("student_id is required");
  }

  // date
  if (!row.date || String(row.date).trim() === "") {
    errors.push("date is required");
  } else {
    const date = parseDate(String(row.date));
    if (!date || isNaN(date.getTime())) {
      errors.push("date must be a valid date (YYYY-MM-DD)");
    }
  }

  // status
  const status = String(row.status ?? "").toLowerCase().trim();
  if (!["present", "absent", "late"].includes(status)) {
    errors.push(`status must be one of: present, absent, late (got "${status}")`);
  }
}

function validateMarksRow(row: Record<string, unknown>, errors: string[]): void {
  // student_id
  if (!row.student_id || String(row.student_id).trim() === "") {
    errors.push("student_id is required");
  }

  // subject
  if (!row.subject || String(row.subject).trim() === "") {
    errors.push("subject is required");
  }

  // test_name
  if (!row.test_name || String(row.test_name).trim() === "") {
    errors.push("test_name is required");
  }

  // score
  const score = Number(row.score);
  if (isNaN(score) || score < 0) {
    errors.push("score must be a non-negative number");
  }

  // max_score
  const maxScore = Number(row.max_score);
  if (isNaN(maxScore) || maxScore <= 0) {
    errors.push("max_score must be a positive number");
  }

  if (!isNaN(score) && !isNaN(maxScore) && score > maxScore) {
    errors.push("score cannot exceed max_score");
  }

  // date
  if (!row.date || String(row.date).trim() === "") {
    errors.push("date is required");
  } else {
    const date = parseDate(String(row.date));
    if (!date || isNaN(date.getTime())) {
      errors.push("date must be a valid date (YYYY-MM-DD)");
    }
  }

  // credits (optional)
  if (row.credits !== undefined && row.credits !== "") {
    const credits = Number(row.credits);
    if (isNaN(credits) || credits <= 0) {
      errors.push("credits must be a positive number");
    }
  }
}

function parseDate(dateStr: string): Date | null {
  // Try multiple formats
  const formats = [
    /^(\d{4})-(\d{2})-(\d{2})$/, // YYYY-MM-DD
    /^(\d{2})\/(\d{2})\/(\d{4})$/, // DD/MM/YYYY
    /^(\d{2})-(\d{2})-(\d{4})$/, // DD-MM-YYYY
    /^(\d{2})\.(\d{2})\.(\d{4})$/, // DD.MM.YYYY
  ];

  for (const format of formats) {
    const match = dateStr.match(format);
    if (match) {
      if (format === formats[0]) {
        // YYYY-MM-DD
        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      } else {
        // DD/MM/YYYY or similar
        return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
      }
    }
  }
  return null;
}

/**
 * Approves an import batch and commits valid rows to the database.
 */
export async function approveImportBatch(
  instituteId: string,
  teacherId: string,
  batchId: string
): Promise<{ ok: true; committed: number } | { ok: false; error: string }> {
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, institute_id: instituteId, teacher_id: teacherId },
  });

  if (!batch) {
    return { ok: false, error: "Import batch not found" };
  }

  if (batch.status !== "pending") {
    return { ok: false, error: `Batch is already ${batch.status}` };
  }

  const rows = await prisma.importRow.findMany({
    where: { batch_id: batchId, error: null },
    orderBy: { row_number: "asc" },
  });

  let committed = 0;
  const errors: string[] = [];

  if (batch.type === "attendance") {
    for (const row of rows) {
      try {
        const data = row.data as Record<string, unknown>;
        await prisma.attendance.upsert({
          where: {
            student_id_date: {
              student_id: String(data.student_id),
              date: parseDate(String(data.date))!,
            },
          },
          update: {
            status: String(data.status).toLowerCase().trim() as any,
            import_batch_id: batchId,
          },
          create: {
            id: randomUUID(),
            institute_id: instituteId,
            student_id: String(data.student_id),
            date: parseDate(String(data.date))!,
            status: String(data.status).toLowerCase().trim() as any,
            import_batch_id: batchId,
          },
        });
        committed++;
      } catch (error) {
        errors.push(`Row ${row.row_number}: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    }
  } else if (batch.type === "marks") {
    for (const row of rows) {
      try {
        const data = row.data as Record<string, unknown>;
        await prisma.mark.upsert({
          where: {
            student_id_subject_test_name_semester_id: {
              student_id: String(data.student_id),
              subject: String(data.subject),
              test_name: String(data.test_name),
              semester_id: data.semester_id ? String(data.semester_id) : "",
            },
          },
          update: {
            score: Number(data.score),
            max_score: Number(data.max_score),
            date: parseDate(String(data.date))!,
            credits: data.credits ? Number(data.credits) : 0,
            grade: data.grade ? String(data.grade) : null,
            semester_id: data.semester_id ? String(data.semester_id) : null,
            import_batch_id: batchId,
          },
          create: {
            id: randomUUID(),
            institute_id: instituteId,
            student_id: String(data.student_id),
            subject: String(data.subject),
            test_name: String(data.test_name),
            score: Number(data.score),
            max_score: Number(data.max_score),
            date: parseDate(String(data.date))!,
            credits: data.credits ? Number(data.credits) : 0,
            grade: data.grade ? String(data.grade) : null,
            semester_id: data.semester_id ? String(data.semester_id) : null,
            import_batch_id: batchId,
          },
        });
        committed++;
      } catch (error) {
        errors.push(`Row ${row.row_number}: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    }
  }

  // Update batch status
  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      status: "approved",
      approved_at: new Date(),
      approved_by: teacherId,
      error_count: errors.length,
    },
  });

  await recordAudit({
    instituteId,
    actorType: "teacher",
    actorId: teacherId,
    action: "import.approved",
    details: {
      batch_id: batchId,
      type: batch.type,
      committed,
      errors: errors.length,
    },
  });

  // If marks were imported for a college, trigger CGPA recalculation
  if (batch.type === "marks" && committed > 0) {
    const institute = await prisma.institute.findUnique({
      where: { id: instituteId },
      select: { type: true },
    });

    if (institute?.type === "COLLEGE") {
      const studentIds = [...new Set(rows.map((r) => String((r.data as any).student_id)))];
      for (const studentId of studentIds) {
        // Trigger CGPA update (fire and forget)
        import("../services/cgpaService.js").then(({ updateStudentCGPA }) =>
          updateStudentCGPA(instituteId, studentId).catch(() => {})
        );
      }
    }
  }

  return { ok: true, committed };
}

/**
 * Rejects an import batch.
 */
export async function rejectImportBatch(
  instituteId: string,
  teacherId: string,
  batchId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, institute_id: instituteId, teacher_id: teacherId },
  });

  if (!batch) {
    return { ok: false, error: "Import batch not found" };
  }

  if (batch.status !== "pending") {
    return { ok: false, error: `Batch is already ${batch.status}` };
  }

  await prisma.importBatch.update({
    where: { id: batchId },
    data: { status: "rejected" },
  });

  await recordAudit({
    instituteId,
    actorType: "teacher",
    actorId: teacherId,
    action: "import.rejected",
    details: { batch_id: batchId, type: batch.type },
  });

  return { ok: true };
}

/**
 * Gets import batch preview for a teacher.
 */
export async function getImportPreview(
  instituteId: string,
  teacherId: string,
  batchId: string
): Promise<ImportPreview | null> {
  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, institute_id: instituteId, teacher_id: teacherId },
  });

  if (!batch) return null;

  const rows = await prisma.importRow.findMany({
    where: { batch_id: batchId },
    orderBy: { row_number: "asc" },
  });

  return {
    batchId: batch.id,
    fileName: batch.file_name,
    type: batch.type,
    totalRows: batch.row_count,
    validRows: batch.row_count - batch.error_count,
    errorRows: batch.error_count,
    rows: rows.map((row) => ({
      rowNumber: row.row_number,
      data: row.data as Record<string, unknown>,
      error: row.error ?? undefined,
      valid: !row.error,
    })),
    headers: [], // Would need to store headers separately
  };
}

/**
 * Lists import batches for a teacher.
 */
export async function listImportBatches(
  instituteId: string,
  teacherId: string
): Promise<Array<{
  id: string;
  fileName: string;
  type: ImportType;
  status: ImportStatus;
  rowCount: number;
  errorCount: number;
  createdAt: Date;
  approvedAt: Date | null;
}>> {
  const batches = await prisma.importBatch.findMany({
    where: { institute_id: instituteId, teacher_id: teacherId },
    orderBy: { created_at: "desc" },
  });

  return batches.map((batch) => ({
    id: batch.id,
    fileName: batch.file_name,
    type: batch.type,
    status: batch.status,
    rowCount: batch.row_count,
    errorCount: batch.error_count,
    createdAt: batch.created_at,
    approvedAt: batch.approved_at,
  }));
}