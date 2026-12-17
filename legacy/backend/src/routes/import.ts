// CSV Import routes for teachers

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseImportFile, approveImportBatch, rejectImportBatch, listImportBatches, getImportPreview } from "../services/importService.js";
import { verifyTeacherToken } from "../services/teacherAuthService.js";
import { typeGuard } from "../services/instituteTypeService.js";

const uploadSchema = z.object({
  type: z.enum(["attendance", "marks"]),
});

export async function importRoutes(app: FastifyInstance) {
  // Register multipart support
  await app.register(import("@fastify/multipart"));

  // Middleware to verify teacher token
  const verifyTeacher = async (request: any, reply: any) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ ok: false, error: "unauthorized" });
    }

    const token = authHeader.slice(7);
    const teacher = await verifyTeacherToken(token);

    if (!teacher) {
      return reply.code(401).send({ ok: false, error: "invalid_or_expired_token" });
    }

    request.teacher = teacher;
  };

  // CSV attendance/marks import is a school feature (Phase 4). College teachers
  // get 403 school_only instead of a confusing school-class scoping error.
  const schoolOnly = typeGuard("SCHOOL");
  const preHandler = [verifyTeacher, schoolOnly];

  // Upload and preview CSV/Excel file
  app.post<{ Body: { type: string } }>(
    "/api/teacher/import/upload",
    { preHandler },
    async (request, reply) => {
      const teacher = request.teacher!;
      const contentType = request.headers["content-type"] ?? "";

      if (!contentType.includes("multipart/form-data")) {
        return reply.code(400).send({ ok: false, error: "Expected multipart/form-data" });
      }

      const data = await request.file();
      if (!data) {
        return reply.code(400).send({ ok: false, error: "No file uploaded" });
      }

      const type = (request.body as any)?.type ?? "";
      if (!["attendance", "marks"].includes(type)) {
        return reply.code(400).send({ ok: false, error: "Invalid import type. Must be 'attendance' or 'marks'" });
      }

      const chunks: Buffer[] = [];
      for await (const chunk of data.file) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);

      const result = await parseImportFile(
        teacher.instituteId,
        teacher.teacherId,
        buffer,
        data.filename,
        type as "attendance" | "marks"
      );

      if (!result.ok) {
        return reply.code(400).send(result);
      }

      return reply.send(result);
    }
  );

  // Approve import batch
  app.post<{ Params: { batchId: string } }>(
    "/api/teacher/import/:batchId/approve",
    { preHandler },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { batchId } = request.params;

      const result = await approveImportBatch(teacher.instituteId, teacher.teacherId, batchId);

      if (!result.ok) {
        return reply.code(400).send(result);
      }

      return reply.send(result);
    }
  );

  // Reject import batch
  app.post<{ Params: { batchId: string } }>(
    "/api/teacher/import/:batchId/reject",
    { preHandler },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { batchId } = request.params;

      const result = await rejectImportBatch(teacher.instituteId, teacher.teacherId, batchId);

      if (!result.ok) {
        return reply.code(400).send(result);
      }

      return reply.send(result);
    }
  );

  // List import batches
  app.get(
    "/api/teacher/import/batches",
    { preHandler },
    async (request, reply) => {
      const teacher = request.teacher!;
      const batches = await listImportBatches(teacher.instituteId, teacher.teacherId);
      return reply.send({ ok: true, batches });
    }
  );

  // Get import preview
  app.get<{ Params: { batchId: string } }>(
    "/api/teacher/import/:batchId/preview",
    { preHandler },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { batchId } = request.params;

      const preview = await getImportPreview(teacher.instituteId, teacher.teacherId, batchId);
      if (!preview) {
        return reply.code(404).send({ ok: false, error: "Import batch not found" });
      }

      return reply.send({ ok: true, preview });
    }
  );
}