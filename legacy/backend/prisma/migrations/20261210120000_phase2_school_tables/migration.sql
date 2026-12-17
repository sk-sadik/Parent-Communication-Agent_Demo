-- Phase 2: SCHOOL-only tables + TeacherClass.
--
-- Nothing is dropped or renamed. The legacy columns Student.class,
-- Teacher.assigned_class and Mark.subject are kept and are backfilled from.
-- Every new table is institute-scoped and every parent link is a composite
-- foreign key (institute_id, parent_id), so a row can never reference another
-- institute's record.
--
-- Order: tables -> indexes -> constraints -> backfill -> school-only triggers.
-- Backfilling before the triggers exist keeps legacy rows in place; the
-- triggers then guarantee that no COLLEGE institute can gain rows afterwards.

-- ---------------------------------------------------------------------------
-- 1) Tables
-- ---------------------------------------------------------------------------

CREATE TABLE "class" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade_level" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "section" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "subject" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subject_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "teacher_class" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "section_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_class_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assessment" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "subject_id" TEXT,
    "name" TEXT NOT NULL,
    "assessment_type" TEXT,
    "max_score" INTEGER NOT NULL DEFAULT 100,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assessment_result" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "score" DECIMAL(6,2),
    "percentage" DECIMAL(5,2),
    "grade" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_result_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "homework" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "subject_id" TEXT,
    "teacher_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "due_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homework_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "classroom_report" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "student_id" TEXT,
    "teacher_id" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "classroom_report_pkey" PRIMARY KEY ("id")
);

-- Phase 2 link from marks to the school subject row (legacy `subject` string stays).
ALTER TABLE "marks" ADD COLUMN "subject_id" TEXT;

-- ---------------------------------------------------------------------------
-- 2) Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX "class_institute_id_idx" ON "class"("institute_id");
CREATE UNIQUE INDEX "class_institute_id_name_key" ON "class"("institute_id", "name");
CREATE UNIQUE INDEX "class_id_institute_id_key" ON "class"("id", "institute_id");

CREATE INDEX "section_institute_id_idx" ON "section"("institute_id");
CREATE INDEX "section_institute_id_class_id_idx" ON "section"("institute_id", "class_id");
CREATE UNIQUE INDEX "section_institute_id_class_id_name_key" ON "section"("institute_id", "class_id", "name");
CREATE UNIQUE INDEX "section_id_institute_id_key" ON "section"("id", "institute_id");

CREATE INDEX "subject_institute_id_idx" ON "subject"("institute_id");
CREATE INDEX "subject_institute_id_class_id_idx" ON "subject"("institute_id", "class_id");
CREATE UNIQUE INDEX "subject_institute_id_class_id_name_key" ON "subject"("institute_id", "class_id", "name");
CREATE UNIQUE INDEX "subject_id_institute_id_key" ON "subject"("id", "institute_id");

CREATE INDEX "teacher_class_institute_id_idx" ON "teacher_class"("institute_id");
CREATE INDEX "teacher_class_institute_id_class_id_idx" ON "teacher_class"("institute_id", "class_id");
CREATE INDEX "teacher_class_institute_id_teacher_id_idx" ON "teacher_class"("institute_id", "teacher_id");
CREATE UNIQUE INDEX "teacher_class_institute_id_teacher_id_class_id_section_id_key" ON "teacher_class"("institute_id", "teacher_id", "class_id", "section_id");

CREATE INDEX "assessment_institute_id_idx" ON "assessment"("institute_id");
CREATE INDEX "assessment_institute_id_class_id_date_idx" ON "assessment"("institute_id", "class_id", "date");
CREATE UNIQUE INDEX "assessment_institute_id_class_id_subject_id_name_date_key" ON "assessment"("institute_id", "class_id", "subject_id", "name", "date");
CREATE UNIQUE INDEX "assessment_id_institute_id_key" ON "assessment"("id", "institute_id");

CREATE INDEX "assessment_result_institute_id_idx" ON "assessment_result"("institute_id");
CREATE INDEX "assessment_result_institute_id_student_id_idx" ON "assessment_result"("institute_id", "student_id");
CREATE UNIQUE INDEX "assessment_result_assessment_id_student_id_key" ON "assessment_result"("assessment_id", "student_id");

CREATE INDEX "homework_institute_id_idx" ON "homework"("institute_id");
CREATE INDEX "homework_institute_id_class_id_due_date_idx" ON "homework"("institute_id", "class_id", "due_date");

CREATE INDEX "classroom_report_institute_id_idx" ON "classroom_report"("institute_id");
CREATE INDEX "classroom_report_institute_id_class_id_created_at_idx" ON "classroom_report"("institute_id", "class_id", "created_at");
CREATE INDEX "classroom_report_institute_id_student_id_idx" ON "classroom_report"("institute_id", "student_id");

CREATE INDEX "marks_institute_id_subject_id_idx" ON "marks"("institute_id", "subject_id");

-- Target of the composite (institute-scoped) foreign keys below.
CREATE UNIQUE INDEX "student_id_institute_id_key" ON "student"("id", "institute_id");
CREATE UNIQUE INDEX "teacher_id_institute_id_key" ON "teacher"("id", "institute_id");

-- ---------------------------------------------------------------------------
-- 3) Composite foreign keys (institute_id is part of every link)
-- ---------------------------------------------------------------------------

ALTER TABLE "student" ADD CONSTRAINT "student_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "student" ADD CONSTRAINT "student_section_id_institute_id_fkey" FOREIGN KEY ("section_id", "institute_id") REFERENCES "section"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "marks" ADD CONSTRAINT "marks_subject_id_institute_id_fkey" FOREIGN KEY ("subject_id", "institute_id") REFERENCES "subject"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "class" ADD CONSTRAINT "class_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "section" ADD CONSTRAINT "section_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "section" ADD CONSTRAINT "section_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "subject" ADD CONSTRAINT "subject_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "subject" ADD CONSTRAINT "subject_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "teacher_class" ADD CONSTRAINT "teacher_class_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teacher_class" ADD CONSTRAINT "teacher_class_teacher_id_institute_id_fkey" FOREIGN KEY ("teacher_id", "institute_id") REFERENCES "teacher"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teacher_class" ADD CONSTRAINT "teacher_class_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teacher_class" ADD CONSTRAINT "teacher_class_section_id_institute_id_fkey" FOREIGN KEY ("section_id", "institute_id") REFERENCES "section"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "assessment" ADD CONSTRAINT "assessment_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment" ADD CONSTRAINT "assessment_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment" ADD CONSTRAINT "assessment_subject_id_institute_id_fkey" FOREIGN KEY ("subject_id", "institute_id") REFERENCES "subject"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "assessment_result" ADD CONSTRAINT "assessment_result_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_result" ADD CONSTRAINT "assessment_result_assessment_id_institute_id_fkey" FOREIGN KEY ("assessment_id", "institute_id") REFERENCES "assessment"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_result" ADD CONSTRAINT "assessment_result_student_id_institute_id_fkey" FOREIGN KEY ("student_id", "institute_id") REFERENCES "student"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "homework" ADD CONSTRAINT "homework_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "homework" ADD CONSTRAINT "homework_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "homework" ADD CONSTRAINT "homework_subject_id_institute_id_fkey" FOREIGN KEY ("subject_id", "institute_id") REFERENCES "subject"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "homework" ADD CONSTRAINT "homework_teacher_id_institute_id_fkey" FOREIGN KEY ("teacher_id", "institute_id") REFERENCES "teacher"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "classroom_report" ADD CONSTRAINT "classroom_report_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "classroom_report" ADD CONSTRAINT "classroom_report_class_id_institute_id_fkey" FOREIGN KEY ("class_id", "institute_id") REFERENCES "class"("id", "institute_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "classroom_report" ADD CONSTRAINT "classroom_report_student_id_institute_id_fkey" FOREIGN KEY ("student_id", "institute_id") REFERENCES "student"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "classroom_report" ADD CONSTRAINT "classroom_report_teacher_id_institute_id_fkey" FOREIGN KEY ("teacher_id", "institute_id") REFERENCES "teacher"("id", "institute_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- An assessment result carries a score, a percentage or a grade (at least one).
ALTER TABLE "assessment_result"
  ADD CONSTRAINT "assessment_result_value_check"
  CHECK ("score" IS NOT NULL OR "percentage" IS NOT NULL OR "grade" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 4) Backfill from the legacy string columns. SCHOOL institutes only.
-- ---------------------------------------------------------------------------

-- 4.1 One class per distinct Student.class value (e.g. "5A", "6A").
INSERT INTO "class" ("id", "institute_id", "name", "grade_level", "created_at")
SELECT
  'cls-' || lower(regexp_replace(d.class, '[^A-Za-z0-9]+', '-', 'g')) || '-' || substr(md5(d.institute_id || ':' || d.class), 1, 6),
  d.institute_id,
  d.class,
  CASE WHEN d.class ~ '^[0-9]+' THEN substring(d.class from '^[0-9]+')::int ELSE NULL END,
  now()
FROM (
  SELECT DISTINCT s.institute_id, s.class
  FROM "student" s
  JOIN "institute" i ON i.id = s.institute_id AND i.type = 'SCHOOL'
  WHERE s.class IS NOT NULL AND btrim(s.class) <> ''
) d
ON CONFLICT ("id") DO NOTHING;

-- 4.2 One section per class, named from the trailing letter ("5A" -> "A"),
--     defaulting to "A".
INSERT INTO "section" ("id", "institute_id", "class_id", "name", "created_at")
SELECT
  'sec-' || substr(md5(c.id || ':' || n.name), 1, 16),
  c.institute_id,
  c.id,
  n.name,
  now()
FROM "class" c
JOIN "institute" i ON i.id = c.institute_id AND i.type = 'SCHOOL'
CROSS JOIN LATERAL (
  SELECT COALESCE(NULLIF(substring(c.name from '([A-Za-z]+)$'), ''), 'A') AS name
) n
ON CONFLICT ("id") DO NOTHING;

-- 4.3 Point students at their class and section.
UPDATE "student" st
SET "class_id" = c.id,
    "section_id" = sec.id
FROM "class" c
JOIN "institute" i ON i.id = c.institute_id AND i.type = 'SCHOOL'
LEFT JOIN "section" sec
  ON sec.class_id = c.id
 AND sec.name = COALESCE(NULLIF(substring(c.name from '([A-Za-z]+)$'), ''), 'A')
WHERE c.institute_id = st.institute_id AND c.name = st.class;

-- 4.4 TeacherClass rows from Teacher.assigned_class.
INSERT INTO "teacher_class" ("id", "institute_id", "teacher_id", "class_id", "section_id", "created_at")
SELECT
  'tc-' || substr(md5(t.id || ':' || c.id), 1, 16),
  t.institute_id,
  t.id,
  c.id,
  sec.id,
  now()
FROM "teacher" t
JOIN "institute" i ON i.id = t.institute_id AND i.type = 'SCHOOL'
JOIN "class" c ON c.institute_id = t.institute_id AND c.name = t.assigned_class
LEFT JOIN "section" sec
  ON sec.class_id = c.id
 AND sec.name = COALESCE(NULLIF(substring(c.name from '([A-Za-z]+)$'), ''), 'A')
WHERE t.assigned_class IS NOT NULL AND btrim(t.assigned_class) <> ''
ON CONFLICT ("id") DO NOTHING;

-- 4.5 One subject per distinct (class, Mark.subject).
INSERT INTO "subject" ("id", "institute_id", "class_id", "name", "created_at")
SELECT
  'sub-' || substr(md5(c.id || ':' || d.subject), 1, 16),
  c.institute_id,
  c.id,
  d.subject,
  now()
FROM (
  SELECT DISTINCT st.institute_id, st.class_id, m.subject
  FROM "marks" m
  JOIN "student" st ON st.id = m.student_id
  WHERE st.class_id IS NOT NULL AND m.subject IS NOT NULL AND btrim(m.subject) <> ''
) d
JOIN "institute" i ON i.id = d.institute_id AND i.type = 'SCHOOL'
JOIN "class" c ON c.id = d.class_id
ON CONFLICT ("id") DO NOTHING;

-- 4.6 Link existing marks to their subject row. The `subject` string stays.
UPDATE "marks" m
SET "subject_id" = sub.id
FROM "student" st, "subject" sub
WHERE st.id = m.student_id
  AND sub.class_id = st.class_id
  AND sub.name = m.subject
  AND m.subject_id IS NULL;

-- ---------------------------------------------------------------------------
-- 5) Reusable school/college enforcement.
--
-- A CHECK constraint cannot read another table, so a validating trigger is
-- used. The expected type is the trigger argument, so Phase 3 can reuse the
-- same function with 'COLLEGE':
--   CREATE TRIGGER program_college_only BEFORE INSERT OR UPDATE ON "program"
--     FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('COLLEGE');
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION enforce_institute_type() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actual_type "institute_type";
BEGIN
  SELECT "type" INTO actual_type FROM "institute" WHERE "id" = NEW."institute_id";

  IF actual_type IS NULL THEN
    RAISE EXCEPTION 'institute % does not exist', NEW."institute_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF actual_type::text <> TG_ARGV[0] THEN
    RAISE EXCEPTION '% rows require a % institute, but institute % is %',
      TG_TABLE_NAME, TG_ARGV[0], NEW."institute_id", actual_type
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "class_school_only" BEFORE INSERT OR UPDATE ON "class"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "section_school_only" BEFORE INSERT OR UPDATE ON "section"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "subject_school_only" BEFORE INSERT OR UPDATE ON "subject"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "teacher_class_school_only" BEFORE INSERT OR UPDATE ON "teacher_class"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "assessment_school_only" BEFORE INSERT OR UPDATE ON "assessment"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "assessment_result_school_only" BEFORE INSERT OR UPDATE ON "assessment_result"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "homework_school_only" BEFORE INSERT OR UPDATE ON "homework"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
CREATE TRIGGER "classroom_report_school_only" BEFORE INSERT OR UPDATE ON "classroom_report"
  FOR EACH ROW EXECUTE FUNCTION enforce_institute_type('SCHOOL');
