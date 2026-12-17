-- CreateEnum
CREATE TYPE "import_type" AS ENUM ('attendance', 'marks');

-- CreateEnum
CREATE TYPE "import_status" AS ENUM ('pending', 'approved', 'rejected');

-- Add email and password_hash to teacher
ALTER TABLE "teacher" ADD COLUMN     "email" TEXT;
ALTER TABLE "teacher" ADD COLUMN     "password_hash" TEXT;
CREATE UNIQUE INDEX "teacher_email_key" ON "teacher"("email");
CREATE UNIQUE INDEX "teacher_institute_id_email_key" ON "teacher"("institute_id", "email");

-- Add CGPA fields to student
ALTER TABLE "student" ADD COLUMN     "current_cgpa" DECIMAL(3,2);
ALTER TABLE "student" ADD COLUMN     "total_credits" INTEGER;
ALTER TABLE "student" ADD COLUMN     "current_semester" INTEGER;

-- Add credits, grade, semester_id, import_batch_id to marks
ALTER TABLE "marks" ADD COLUMN     "credits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "marks" ADD COLUMN     "grade" TEXT;
ALTER TABLE "marks" ADD COLUMN     "semester_id" TEXT;
ALTER TABLE "marks" ADD COLUMN     "import_batch_id" TEXT;

-- Add import_batch_id to attendance
ALTER TABLE "attendance" ADD COLUMN     "import_batch_id" TEXT;

-- Add fields to escalation
ALTER TABLE "escalation" ADD COLUMN     "assigned_teacher_id" TEXT;
ALTER TABLE "escalation" ADD COLUMN     "viewed_at" TIMESTAMPTZ(3);
ALTER TABLE "escalation" ADD COLUMN     "replied_at" TIMESTAMPTZ(3);
ALTER TABLE "escalation" ADD COLUMN     "created_by_teacher_id" TEXT;
ALTER TABLE "escalation" ADD COLUMN     "replied_by_teacher_id" TEXT;

-- Create semester table
CREATE TABLE "semester" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "semester_pkey" PRIMARY KEY ("id")
);

-- Create semester_mark table
CREATE TABLE "semester_mark" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "semester_id" TEXT NOT NULL,
    "sgpa" DECIMAL(3,2) NOT NULL,
    "total_credits" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "semester_mark_pkey" PRIMARY KEY ("id")
);

-- Create import_batch table
CREATE TABLE "import_batch" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "type" "import_type" NOT NULL DEFAULT 'attendance',
    "status" "import_status" NOT NULL DEFAULT 'pending',
    "file_name" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" TEXT,
    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- Create import_row table
CREATE TABLE "import_row" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "row_number" INTEGER NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "import_row_pkey" PRIMARY KEY ("id")
);

-- Create teacher_session table
CREATE TABLE "teacher_session" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "teacher_session_pkey" PRIMARY KEY ("id")
);

-- Foreign keys and indexes for semester
ALTER TABLE "semester" ADD CONSTRAINT "semester_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "semester_institute_id_number_key" ON "semester"("institute_id", "number");
CREATE INDEX "semester_institute_id_is_active_idx" ON "semester"("institute_id", "is_active");

-- Foreign keys and indexes for semester_mark
ALTER TABLE "semester_mark" ADD CONSTRAINT "semester_mark_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "semester_mark" ADD CONSTRAINT "semester_mark_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "semester_mark" ADD CONSTRAINT "semester_mark_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semester"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "semester_mark_student_id_semester_id_key" ON "semester_mark"("student_id", "semester_id");
CREATE INDEX "semester_mark_institute_id_student_id_idx" ON "semester_mark"("institute_id", "student_id");

-- Foreign keys and indexes for import_batch
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "import_batch_institute_id_status_idx" ON "import_batch"("institute_id", "status");
CREATE INDEX "import_batch_teacher_id_idx" ON "import_batch"("teacher_id");

-- Foreign keys and indexes for import_row
ALTER TABLE "import_row" ADD CONSTRAINT "import_row_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "import_row_batch_id_idx" ON "import_row"("batch_id");

-- Foreign keys and indexes for teacher_session
ALTER TABLE "teacher_session" ADD CONSTRAINT "teacher_session_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teacher_session" ADD CONSTRAINT "teacher_session_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "teacher_session_token_key" ON "teacher_session"("token");
CREATE INDEX "teacher_session_institute_id_teacher_id_idx" ON "teacher_session"("institute_id", "teacher_id");
CREATE INDEX "teacher_session_expires_at_idx" ON "teacher_session"("expires_at");

-- Foreign keys for new columns on existing tables
ALTER TABLE "marks" ADD CONSTRAINT "marks_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semester"("id") ON DELETE SET NULL;
ALTER TABLE "marks" ADD CONSTRAINT "marks_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batch"("id") ON DELETE SET NULL;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batch"("id") ON DELETE SET NULL;
ALTER TABLE "escalation" ADD CONSTRAINT "escalation_assigned_teacher_id_fkey" FOREIGN KEY ("assigned_teacher_id") REFERENCES "teacher"("id") ON DELETE SET NULL;
ALTER TABLE "escalation" ADD CONSTRAINT "escalation_created_by_teacher_id_fkey" FOREIGN KEY ("created_by_teacher_id") REFERENCES "teacher"("id") ON DELETE SET NULL;
ALTER TABLE "escalation" ADD CONSTRAINT "escalation_replied_by_teacher_id_fkey" FOREIGN KEY ("replied_by_teacher_id") REFERENCES "teacher"("id") ON DELETE SET NULL;

-- Indexes for new columns
CREATE INDEX "marks_semester_id_idx" ON "marks"("semester_id");
CREATE INDEX "marks_import_batch_id_idx" ON "marks"("import_batch_id");
CREATE INDEX "attendance_import_batch_id_idx" ON "attendance"("import_batch_id");
CREATE UNIQUE INDEX "marks_student_id_subject_test_name_semester_id_key" ON "marks"("student_id", "subject", "test_name", "semester_id");
CREATE INDEX "escalation_assigned_teacher_id_idx" ON "escalation"("assigned_teacher_id");
