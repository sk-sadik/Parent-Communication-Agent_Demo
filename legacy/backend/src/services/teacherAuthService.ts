// Teacher authentication service.
// Handles JWT token creation, verification, and session management.

import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import { recordAudit } from "./auditService.js";

const JWT_SECRET = new TextEncoder().encode(
  env.JWT_SECRET ?? "dev-secret-change-in-production-at-least-32-chars"
);

export interface TeacherSessionPayload {
  teacherId: string;
  instituteId: string;
  email: string;
  name: string;
  assignedClass?: string;
}

export interface TeacherLoginResult {
  ok: true;
  token: string;
  teacher: TeacherSessionPayload;
  expiresAt: Date;
}

export interface TeacherLoginError {
  ok: false;
  reason: "invalid_credentials" | "not_found" | "inactive";
}

/**
 * Verifies a teacher's email and password, creates a session, and returns a JWT.
 */
export async function loginTeacher(
  email: string,
  password: string
): Promise<TeacherLoginResult | TeacherLoginError> {
  const teacher = await prisma.teacher.findUnique({
    where: { email: email.toLowerCase().trim() },
    include: { institute: true },
  });

  if (!teacher) {
    return { ok: false, reason: "not_found" };
  }

  if (!teacher.password_hash) {
    // Legacy teacher without password hash - should set one via activation flow
    return { ok: false, reason: "invalid_credentials" };
  }

  const isValid = await verifyPassword(password, teacher.password_hash);
  if (!isValid) {
    return { ok: false, reason: "invalid_credentials" };
  }

  // Create session in database
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + env.JWT_EXPIRES_IN * 1000);

  await prisma.teacherSession.create({
    data: {
      id: randomUUID(),
      institute_id: teacher.institute_id,
      teacher_id: teacher.id,
      token,
      expires_at: expiresAt,
    },
  });

  // Create JWT
  const payload: TeacherSessionPayload = {
    teacherId: teacher.id,
    instituteId: teacher.institute_id,
    email: teacher.email ?? "",
    name: teacher.name ?? "",
    assignedClass: teacher.assigned_class ?? undefined,
  };

  const jwt = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${env.JWT_EXPIRES_IN}s`)
    .setJti(token)
    .sign(JWT_SECRET);

  await recordAudit({
    instituteId: teacher.institute_id,
    actorType: "teacher",
    actorId: teacher.id,
    action: "teacher.login",
    details: { email: teacher.email },
  });

  return {
    ok: true,
    token: jwt,
    teacher: payload,
    expiresAt,
  };
}

/**
 * Verifies a JWT token and returns the teacher payload.
 * Also checks the session exists in the database and is not expired.
 */
export async function verifyTeacherToken(
  token: string
): Promise<TeacherSessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, {
      algorithms: ["HS256"],
    });

    const sessionToken = payload.jti as string;
    if (!sessionToken) return null;

    // Verify session exists in DB and is not expired
    const session = await prisma.teacherSession.findUnique({
      where: { token: sessionToken },
      include: { teacher: true },
    });

    if (!session || session.expires_at < new Date()) {
      return null;
    }

    return {
      teacherId: session.teacher_id,
      instituteId: session.institute_id,
      email: session.teacher.email ?? "",
      name: session.teacher.name ?? "",
      assignedClass: session.teacher.assigned_class ?? undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Logs out a teacher by deleting their session.
 */
export async function logoutTeacher(token: string): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, {
      algorithms: ["HS256"],
    });

    const sessionToken = payload.jti as string;
    if (!sessionToken) return false;

    const result = await prisma.teacherSession.deleteMany({
      where: { token: sessionToken },
    });

    if (result.count > 0) {
      await recordAudit({
        instituteId: payload.instituteId as string,
        actorType: "teacher",
        actorId: payload.teacherId as string,
        action: "teacher.logout",
        details: {},
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Cleans up expired sessions.
 */
export async function cleanupExpiredSessions(): Promise<number> {
  const result = await prisma.teacherSession.deleteMany({
    where: { expires_at: { lt: new Date() } },
  });
  return result.count;
}

// Password hashing using bcrypt-like approach (using crypto.subtle for zero deps)
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const computedHash = await hashPassword(password);
  return computedHash === hash;
}

/**
 * Sets or updates a teacher's password hash.
 * Used during activation code redemption for teachers.
 */
export async function setTeacherPassword(
  teacherId: string,
  password: string
): Promise<void> {
  const hash = await hashPassword(password);
  await prisma.teacher.update({
    where: { id: teacherId },
    data: { password_hash: hash },
  });
}