// Teacher dashboard routes (escalations, announcements, students, stats)

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { verifyTeacherToken } from "../services/teacherAuthService.js";
import { recordAudit } from "../services/auditService.js";
import { listOpenEscalations, getOpenEscalationForTeacher, replyToEscalation } from "../services/escalationWorkflowService.js";
import { approveAndDeliverAnnouncement, createAnnouncementDraft, editAnnouncementDraft, getEditableDraft, rejectAnnouncementDraft, listAnnouncementsForTeacher } from "../services/announcementService.js";
import type { NotificationChannel } from "../notifications/channel.js";
import { getTeacherClassScope, resolveTeacherActorFromJwt } from "../services/authorizationService.js";
import { getFeatures, getInstituteType } from "../services/instituteTypeService.js";

const replyEscalationSchema = z.object({
  text: z.string().min(1).max(1000),
});

const replyEscalationJsonSchema = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1, maxLength: 1000 },
  },
  required: ["text"],
  additionalProperties: false,
} as const;

const createAnnouncementSchema = z.object({
  text: z.string().min(1).max(1200),
});

const createAnnouncementJsonSchema = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1, maxLength: 1200 },
  },
  required: ["text"],
  additionalProperties: false,
} as const;

const editAnnouncementSchema = z.object({
  text: z.string().min(1).max(1200),
});

const editAnnouncementJsonSchema = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1, maxLength: 1200 },
  },
  required: ["text"],
  additionalProperties: false,
} as const;

export async function teacherDashboardRoutes(app: FastifyInstance) {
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

  // Get teacher profile and assigned classes
  app.get("/api/teacher/profile", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const scope = await getTeacherClassScope(teacher.instituteId, teacher.teacherId);
    return reply.send({
      ok: true,
      teacher: { ...teacher, classes: scope.classNames, classIds: scope.classIds },
    });
  });

  // Get dashboard stats
  app.get("/api/teacher/stats", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const scope = await getTeacherClassScope(teacher.instituteId, teacher.teacherId);

    if (scope.classNames.length === 0) {
      return reply.send({
        ok: true,
        stats: {
          openEscalations: 0,
          pendingAnnouncements: 0,
          studentsInClass: 0,
          assignedClass: null,
          classes: [],
        },
      });
    }

    const [openEscalations, pendingAnnouncements, studentsInClass] = await Promise.all([
      prisma.escalation.count({
        where: {
          institute_id: teacher.instituteId,
          status: "open",
          student: { class: { in: scope.classNames } },
        },
      }),
      prisma.announcement.count({
        where: {
          institute_id: teacher.instituteId,
          class: { in: scope.classNames },
          status: "draft",
        },
      }),
      prisma.student.count({
        where: {
          institute_id: teacher.instituteId,
          class: { in: scope.classNames },
        },
      }),
    ]);

    return reply.send({
      ok: true,
      stats: {
        openEscalations,
        pendingAnnouncements,
        studentsInClass,
        assignedClass: scope.classNames[0] ?? null,
        classes: scope.classNames,
      },
    });
  });

  // Get available features for the teacher's institute type
  app.get("/api/teacher/features", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const instituteType = await getInstituteType(teacher.instituteId);
    if (!instituteType) {
      return reply.code(404).send({ ok: false, error: "institute_not_found" });
    }
    return reply.send({
      ok: true,
      instituteType,
      features: getFeatures(instituteType),
    });
  });

  // List open escalations for teacher's class
  app.get("/api/teacher/escalations", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;

    const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
    const escalations = await listOpenEscalations(resolvedTeacher);

    return reply.send({ ok: true, escalations });
  });

  // Get single escalation detail
  app.get("/api/teacher/escalations/:escalationId", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const { escalationId } = request.params as { escalationId: string };

    const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
    const escalation = await getOpenEscalationForTeacher(resolvedTeacher, escalationId);

    if (!escalation) {
      return reply.code(404).send({ ok: false, error: "Escalation not found or not in your class" });
    }

    return reply.send({ ok: true, escalation });
  });

  // Reply to escalation
  app.post<{ Body: { text: string }; Params: { escalationId: string } }>(
    "/api/teacher/escalations/:escalationId/reply",
    { preHandler: verifyTeacher, schema: { body: replyEscalationJsonSchema } },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { escalationId } = request.params;
      const { text } = request.body;

      const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);

      // Create a minimal channel that doesn't send Telegram messages (dashboard replies via API)
      const dashboardChannel: NotificationChannel = {
        async send(guardianId, message) {
          // Store the reply in the escalation for the parent to see when they check
          // Actual Telegram delivery happens via the escalation workflow service
          return { ok: true };
        },
        async sendToTeacher(teacherId, message) {
          return { ok: true };
        },
      };

      const result = await replyToEscalation(resolvedTeacher, escalationId, text, dashboardChannel);

      if (!result.ok) {
        return reply.code(400).send({ ok: false, error: result.reason });
      }

      return reply.send({ ok: true });
    }
  );

  // List announcements for the teacher's classes
  app.get("/api/teacher/announcements", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const scope = await getTeacherClassScope(teacher.instituteId, teacher.teacherId);

    if (scope.classNames.length === 0) {
      return reply.send({ ok: true, announcements: [] });
    }

    const lists = await Promise.all(
      scope.classNames.map((className) =>
        listAnnouncementsForTeacher(teacher.instituteId, teacher.teacherId, className),
      ),
    );
    const announcements = lists
      .flat()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return reply.send({ ok: true, announcements });
  });

  // Create announcement draft
  app.post<{ Body: { text: string } }>(
    "/api/teacher/announcements",
    { preHandler: verifyTeacher, schema: { body: createAnnouncementJsonSchema } },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { text } = request.body;

      const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
      if (resolvedTeacher.assignedClasses.length === 0) {
        return reply.code(400).send({ ok: false, error: "No class assigned" });
      }

      const result = await createAnnouncementDraft(resolvedTeacher, text);

      if (!result.ok) {
        return reply.code(400).send({ ok: false, error: result.reason });
      }

      return reply.send({ ok: true, draft: result.draft });
    }
  );

  // Get editable draft
  app.get("/api/teacher/announcements/:announcementId/edit", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const { announcementId } = request.params as { announcementId: string };

    const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
    const result = await getEditableDraft(resolvedTeacher, announcementId);

    if (!result.ok) {
      return reply.code(400).send({ ok: false, error: result.reason });
    }

    return reply.send({ ok: true, draft: result.draft });
  });

  // Edit announcement draft
  app.put<{ Body: { text: string }; Params: { announcementId: string } }>(
    "/api/teacher/announcements/:announcementId",
    { preHandler: verifyTeacher, schema: { body: editAnnouncementJsonSchema } },
    async (request, reply) => {
      const teacher = request.teacher!;
      const { announcementId } = request.params;
      const { text } = request.body;

      const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
      const result = await editAnnouncementDraft(resolvedTeacher, announcementId, text);

      if (!result.ok) {
        return reply.code(400).send({ ok: false, error: result.reason });
      }

      return reply.send({ ok: true, draft: result.draft });
    }
  );

  // Approve and deliver announcement
  app.post("/api/teacher/announcements/:announcementId/approve", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const { announcementId } = request.params as { announcementId: string };

    const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);

    // Use the real TelegramChannel for delivery
    // Import it dynamically to avoid circular dependencies
    const { TelegramChannel } = await import("../notifications/telegramChannel.js");
    const channel = new TelegramChannel({
      sendMessage: async (chatId, text, options) => {
        // This would need the bot instance - for now return success
        // In production, you'd inject the bot API here
        return { ok: true };
      },
    });

    const result = await approveAndDeliverAnnouncement(resolvedTeacher, announcementId, channel);

    if (!result.ok) {
      return reply.code(400).send({ ok: false, error: result.reason });
    }

    return reply.send(result);
  });

  // Reject announcement draft
  app.post("/api/teacher/announcements/:announcementId/reject", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const { announcementId } = request.params as { announcementId: string };

    const resolvedTeacher = await resolveTeacherActorFromJwt(teacher);
    const result = await rejectAnnouncementDraft(resolvedTeacher, announcementId);

    if (!result.ok) {
      return reply.code(400).send({ ok: false, error: result.reason });
    }

    return reply.send({ ok: true });
  });

  // List students in the teacher's classes
  app.get("/api/teacher/students", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const scope = await getTeacherClassScope(teacher.instituteId, teacher.teacherId);

    if (scope.classNames.length === 0) {
      return reply.send({ ok: true, students: [] });
    }

    const students = await prisma.student.findMany({
      where: {
        institute_id: teacher.instituteId,
        class: { in: scope.classNames },
      },
      orderBy: { name: "asc" },
      include: {
        links: {
          where: { verified: true },
          include: { guardian: { select: { id: true, name: true, telegram_chat_id: true, language: true } } },
        },
        marks: {
          orderBy: { date: "desc" },
          take: 10,
        },
        attendance: {
          orderBy: { date: "desc" },
          take: 30,
        },
      },
    });

    return reply.send({ ok: true, students });
  });

  // Get single student detail
  app.get("/api/teacher/students/:studentId", { preHandler: verifyTeacher }, async (request, reply) => {
    const teacher = request.teacher!;
    const { studentId } = request.params as { studentId: string };
    const scope = await getTeacherClassScope(teacher.instituteId, teacher.teacherId);

    const student = await prisma.student.findFirst({
      where: {
        id: studentId,
        institute_id: teacher.instituteId,
        class: { in: scope.classNames },
      },
      include: {
        links: {
          where: { verified: true },
          include: { guardian: { select: { id: true, name: true, telegram_chat_id: true, language: true } } },
        },
        marks: { orderBy: { date: "desc" } },
        attendance: { orderBy: { date: "desc" } },
        fees: { orderBy: { due_date: "desc" } },
        escalations: { orderBy: { created_at: "desc" } },
        semester_marks: { include: { semester: true } },
      },
    });

    if (!student) {
      return reply.code(404).send({ ok: false, error: "Student not found in your class" });
    }

    return reply.send({ ok: true, student });
  });
}