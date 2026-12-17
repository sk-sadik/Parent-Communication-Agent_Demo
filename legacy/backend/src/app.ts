import Fastify, { type FastifyInstance } from "fastify";
import fastifyCors from "@fastify/cors";
import { healthRoutes } from "./routes/health.js";
import { teacherAuthRoutes } from "./routes/teacherAuth.js";
import { importRoutes } from "./routes/import.js";
import { teacherDashboardRoutes } from "./routes/teacherDashboard.js";

export function buildApp(): FastifyInstance {
  const app = Fastify({
    logger: { level: "info" },
  });

  app.register(fastifyCors, {
    origin: "http://localhost:5173",
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  app.register(healthRoutes);
  app.register(teacherAuthRoutes);
  app.register(importRoutes);
  app.register(teacherDashboardRoutes);

  return app;
}
