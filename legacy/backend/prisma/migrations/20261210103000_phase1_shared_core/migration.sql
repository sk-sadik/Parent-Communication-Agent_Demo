-- Phase 1: shared core.
-- Nothing is dropped. Every change backfills existing rows first.

-- 1) institute.type becomes a required enum with no default. The type is
--    locked once the institute exists; new rows must state it explicitly.
UPDATE "institute" SET "type" = 'SCHOOL' WHERE "type" IS NULL;
ALTER TABLE "institute" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "institute" ALTER COLUMN "type" DROP DEFAULT;

-- 2) Student gains optional placement ids for the type-specific models that
--    arrive in Phase 2 (class/section) and Phase 3 (program/semester).
--    The legacy `class` string is kept until Phase 2 backfills it.
ALTER TABLE "student" ADD COLUMN "class_id" TEXT;
ALTER TABLE "student" ADD COLUMN "section_id" TEXT;
ALTER TABLE "student" ADD COLUMN "program_id" TEXT;
ALTER TABLE "student" ADD COLUMN "semester_no" INTEGER;

-- 3) A student belongs to a school class or a college program, never both.
ALTER TABLE "student"
  ADD CONSTRAINT "student_class_or_program_check"
  CHECK (NOT ("class_id" IS NOT NULL AND "program_id" IS NOT NULL));
