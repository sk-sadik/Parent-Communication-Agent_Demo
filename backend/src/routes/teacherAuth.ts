// Teacher authentication routes (login, logout, me)

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loginTeacher, verifyTeacherToken, logoutTeacher } from "../services/teacherAuthService.js";
import { recordAudit } from "../services/auditService.js";

const loginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function teacherAuthRoutes(app: FastifyInstance) {
  // Teacher login
  app.post<{ Body: z.infer<typeof loginBodySchema> }>(
    "/api/teacher/login",
    { schema: { body: loginBodySchema } },
    async (request, reply) => {
      const { email, password } = request.body;

      const result = await loginTeacher(email, password);
      if (!result.ok) {
        return reply.code(401).send({
          ok: false,
          error: "invalid_credentials",
          message: "Invalid email or password",
        });
      }

      return reply.send({
        ok: true,
        token: result.token,
        teacher: result.teacher,
        expiresAt: result.expiresAt.toISOString(),
      });
    }
  );

  // Teacher logout
  app.post("/api/teacher/logout", async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ ok: false, error: "unauthorized" });
    }

    const token = authHeader.slice(7);
    await logoutTeacher(token);

    return reply.send({ ok: true });
  });

  // Get current teacher profile (verify token)
  app.get("/api/teacher/me", async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ ok: false, error: "unauthorized" });
    }

    const token = authHeader.slice(7);
    const teacher = await verifyTeacherToken(token);

    if (!teacher) {
      return reply.code(401).send({ ok: false, error: "invalid_or_expired_token" });
    }

    return reply.send({ ok: true, teacher });
  });
}