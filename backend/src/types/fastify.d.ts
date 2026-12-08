// Fastify type augmentation for teacher authentication

import type { TeacherSessionPayload } from "../services/teacherAuthService.js";

declare module "fastify" {
  interface FastifyRequest {
    teacher?: TeacherSessionPayload;
  }
}