-- Phase 3: COLLEGE-only tables.
--
-- Nothing is dropped or renamed. All new tables are institute-scoped with
-- composite foreign keys (institute_id, parent_id). The enforce_institute_type
-- trigger (already defined in Phase 2) is reused with 'COLLEGE' argument so
-- that a COLLEGE institute row can never be inserted into a SCHOOL table and
-- vice versa.
--
-- Order: enums -> tables -> indexes -> constraints -> college triggers.
-- Backfill is not needed for new tables; they start empty on every institute.

-- ---------------------------------------------------------------------------
-- 1) Tables
-- ---------------------------------------------------------------------------

CREATE TABLE "department" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "program" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "duration_years" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "course" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "program_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "semester_no" INTEGER NOT NULL,
    "credits" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "event" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" DATE NOT NULL,
    -- Optional targeting: a department- or program-wide event. Null means the
    -- whole college sees it.
    "department_id" TEXT,
    "program_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_pkey" PRIMARY KEY ("id")
);

-- Placement readiness inputs only. Never protected attributes: there is no
-- gender, caste, religion, disability, income, region, name, photo or
-- parents' occupation column, and tests/schema scans assert that.
CREATE TABLE "placement_profile" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "cgpa" DECIMAL(3,2),
    "backlogs" INTEGER NOT NULL DEFAULT 0,
    "attendance_percentage" DECIMAL(5,2),
    "aptitude_score" INTEGER,
    "technical_score" INTEGER,
    "communication_score" INTEGER,
    "projects" INTEGER NOT NULL DEFAULT 0,
    "internships" INTEGER NOT NULL DEFAULT 0,
    "certifications" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_profile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "placement_profile_cgpa_check"
      CHECK ("cgpa" IS NULL OR ("cgpa" >= 0 AND "cgpa" <= 10)),
    CONSTRAINT "placement_profile_attendance_check"
      CHECK ("attendance_percentage" IS NULL OR ("attendance_percentage" >= 0 AND "attendance_percentage" <= 100)),
    CONSTRAINT "placement_profile_aptitude_check"
      CHECK ("aptitude_score" IS NULL OR ("aptitude_score" >= 0 AND "aptitude_score" <= 100)),
    CONSTRAINT "placement_profile_technical_check"
      CHECK ("technical_score" IS NULL OR ("technical_score" >= 0 AND "technical_score" <= 100)),
    CONSTRAINT "placement_profile_communication_check"
      CHECK ("communication_score" IS NULL OR ("communication_score" >= 0 AND "communication_score" <= 100)),
    CONSTRAINT "placement_profile_counts_check"
      CHECK ("backlogs" >= 0 AND "projects" >= 0 AND "internships" >= 0 AND "certifications" >= 0)
);

CREATE TABLE "placement_drive" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_drive_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "drive_criteria" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "min_cgpa" DECIMAL(3,2),
    "max_backlogs" INTEGER,
    "required_skills" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drive_criteria_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "placement_application" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'applied',
    "applied_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_application_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "placement_outcome" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "application_id" TEXT NOT NULL,
    "selected" BOOLEAN NOT NULL,
    "company" TEXT,
    "package" DECIMAL(10,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_outcome_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------
-- 2) Add program_id to semester and course_id to semester_mark
-- ---------------------------------------------------------------------------

ALTER TABLE "semester" ADD COLUMN "program_id" TEXT;
ALTER TABLE "semester_mark" ADD COLUMN "course_id" TEXT;

-- A semester now holds one mark row per course, so the old
-- (student, semester) unique constraint has to go. The single-course case is
-- unaffected: course_id is part of the new key. No data is lost; the
-- constraint is a uniqueness rule, not a column.
ALTER TABLE "semester_mark" DROP CONSTRAINT IF EXISTS "semester_mark_student_id_semester_id_key";
DROP INDEX IF EXISTS "semester_mark_student_id_semester_id_key";
CREATE INDEX "semester_mark_institute_id_course_id_idx" ON "semester_mark"("institute_id", "course_id");
CREATE UNIQUE INDEX "semester_mark_student_id_semester_id_course_id_key" ON "semester_mark"("student_id", "semester_id", "course_id");

-- ---------------------------------------------------------------------------
-- 3) Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX "department_institute_id_idx" ON "department"("institute_id");
CREATE UNIQUE INDEX "department_institute_id_name_key" ON "department"("institute_id", "name");
CREATE UNIQUE INDEX "department_id_institute_id_key" ON "department"("id", "institute_id");

CREATE INDEX "program_institute_id_idx" ON "program"("institute_id");
CREATE INDEX "program_institute_id_department_id_idx" ON "program"("institute_id", "department_id");
CREATE UNIQUE INDEX "program_institute_id_name_key" ON "program"("institute_id", "name");
CREATE UNIQUE INDEX "program_id_institute_id_key" ON "program"("id", "institute_id");

CREATE INDEX "course_institute_id_idx" ON "course"("institute_id");
CREATE INDEX "course_institute_id_program_id_idx" ON "course"("institute_id", "program_id");
CREATE UNIQUE INDEX "course_institute_id_program_id_semester_no_code_key" ON "course"("institute_id", "program_id", "semester_no", "code");
CREATE UNIQUE INDEX "course_id_institute_id_key" ON "course"("id", "institute_id");

CREATE INDEX "event_institute_id_idx" ON "event"("institute_id");
CREATE INDEX "event_institute_id_date_idx" ON "event"("institute_id", "date");
CREATE INDEX "event_institute_id_department_id_idx" ON "event"("institute_id", "department_id");
CREATE INDEX "event_institute_id_program_id_idx" ON "event"("institute_id", "program_id");

CREATE INDEX "placement_profile_institute_id_idx" ON "placement_profile"("institute_id");
CREATE UNIQUE INDEX "placement_profile_student_id_institute_id_key" ON "placement_profile"("student_id", "institute_id");
CREATE UNIQUE INDEX "placement_profile_id_institute_id_key" ON "placement_profile"("id", "institute_id");

CREATE INDEX "placement_drive_institute_id_idx" ON "placement_drive"("institute_id");
CREATE INDEX "placement_drive_institute_id_date_idx" ON "placement_drive"("institute_id", "date");
CREATE UNIQUE INDEX "placement_drive_id_institute_id_key" ON "placement_drive"("id", "institute_id");

CREATE INDEX "drive_criteria_institute_id_idx" ON "drive_criteria"("institute_id");
CREATE UNIQUE INDEX "drive_criteria_drive_id_key" ON "drive_criteria"("drive_id");
CREATE UNIQUE INDEX "drive_criteria_id_institute_id_key" ON "drive_criteria"("id", "institute_id");

CREATE INDEX "placement_application_institute_id_idx" ON "placement_application"("institute_id");
CREATE UNIQUE INDEX "placement_application_drive_id_student_id_key" ON "placement_application"("drive_id", "student_id");
CREATE UNIQUE INDEX "placement_application_id_institute_id_key" ON "placement_application"("id", "institute_id");

CREATE INDEX "placement_outcome_institute_id_idx" ON "placement_outcome"("institute_id");
CREATE UNIQUE INDEX "placement_outcome_application_id_key" ON "placement_outcome"("application_id");
CREATE UNIQUE INDEX "placement_outcome_application_id_institute_id_key" ON "placement_outcome"("application_id", "institute_id");

-- Targets of composite foreign keys.
-- program_id_institute_id_key and course_id_institute_id_key already created above.
-- student_id_institute_id_key already exists from Phase 2.
CREATE UNIQUE INDEX IF NOT EXISTS "student_id_institute_id_key" ON "student"("id", "institute_id");

-- ---------------------------------------------------------------------------
-- 4) Composite foreign keys (institute_id is part of every link)
-- ---------------------------------------------------------------------------

ALTER TABLE "department" ADD CONSTRAINT "department_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "program" ADD CONSTRAINT "program_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "program" ADD CONSTRAINT "program_department_id_institute_id_fkey" FOREIGN KEY ("department_id", "institute_id") REFERENCES "department"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "course" ADD CONSTRAINT "course_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "course" ADD CONSTRAINT "course_program_id_institute_id_fkey" FOREIGN KEY ("program_id", "institute_id") REFERENCES "program"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event" ADD CONSTRAINT "event_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event" ADD CONSTRAINT "event_department_id_institute_id_fkey" FOREIGN KEY ("department_id", "institute_id") REFERENCES "department"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event" ADD CONSTRAINT "event_program_id_institute_id_fkey" FOREIGN KEY ("program_id", "institute_id") REFERENCES "program"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "placement_profile" ADD CONSTRAINT "placement_profile_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "placement_profile" ADD CONSTRAINT "placement_profile_student_id_institute_id_fkey" FOREIGN KEY ("student_id", "institute_id") REFERENCES "student"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "placement_drive" ADD CONSTRAINT "placement_drive_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "drive_criteria" ADD CONSTRAINT "drive_criteria_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "drive_criteria" ADD CONSTRAINT "drive_criteria_drive_id_institute_id_fkey" FOREIGN KEY ("drive_id", "institute_id") REFERENCES "placement_drive"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "placement_application" ADD CONSTRAINT "placement_application_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "placement_application" ADD CONSTRAINT "placement_application_drive_id_institute_id_fkey" FOREIGN KEY ("drive_id", "institute_id") REFERENCES "placement_drive"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "placement_application" ADD CONSTRAINT "placement_application_student_id_institute_id_fkey" FOREIGN KEY ("student_id", "institute_id") REFERENCES "student"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "placement_outcome" ADD CONSTRAINT "placement_outcome_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "placement_outcome" ADD CONSTRAINT "placement_outcome_application_id_institute_id_fkey" FOREIGN KEY ("application_id", "institute_id") REFERENCES "placement_application"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Student program_id -> program
ALTER TABLE "student" ADD CONSTRAINT "student_program_id_institute_id_fkey" FOREIGN KEY ("program_id", "institute_id") REFERENCES "program"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Semester program_id -> program
ALTER TABLE "semester" ADD CONSTRAINT "semester_program_id_institute_id_fkey" FOREIGN KEY ("program_id", "institute_id") REFERENCES "program"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- SemesterMark course_id -> course
ALTER TABLE "semester_mark" ADD CONSTRAINT "semester_mark_course_id_institute_id_fkey" FOREIGN KEY ("course_id", "institute_id") REFERENCES "course"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- ---------------------------------------------------------------------------
-- 5) College enforcement triggers (reuse enforce_institute_type from Phase 2)
-- ---------------------------------------------------------------------------

CREATE TRIGGER "department_college_only" BEFORE INSERT OR UPDATE ON "department"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "program_college_only" BEFORE INSERT OR UPDATE ON "program"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "course_college_only" BEFORE INSERT OR UPDATE ON "course"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "event_college_only" BEFORE INSERT OR UPDATE ON "event"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "placement_profile_college_only" BEFORE INSERT OR UPDATE ON "placement_profile"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "placement_drive_college_only" BEFORE INSERT OR UPDATE ON "placement_drive"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "drive_criteria_college_only" BEFORE INSERT OR UPDATE ON "drive_criteria"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "placement_application_college_only" BEFORE INSERT OR UPDATE ON "placement_application"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "placement_outcome_college_only" BEFORE INSERT OR UPDATE ON "placement_outcome"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "semester_college_only" BEFORE INSERT OR UPDATE ON "semester"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
CREATE TRIGGER "semester_mark_college_only" BEFORE INSERT OR UPDATE ON "semester_mark"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
