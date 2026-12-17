-- Phase 3 follow-up: CGPA precision.
--
-- CGPA and SGPA are on a 10-point scale, so a perfect score is 10.00.
-- DECIMAL(3,2) can only hold up to 9.99 and raised "numeric field overflow"
-- as soon as the college seed wrote a 10.00 SGPA.
--
-- Widening a numeric column is additive: existing values keep their value and
-- no row is rewritten or dropped.

ALTER TABLE "student" ALTER COLUMN "current_cgpa" TYPE DECIMAL(4,2);
ALTER TABLE "semester_mark" ALTER COLUMN "sgpa" TYPE DECIMAL(4,2);
ALTER TABLE "placement_profile" ALTER COLUMN "cgpa" TYPE DECIMAL(4,2);
ALTER TABLE "drive_criteria" ALTER COLUMN "min_cgpa" TYPE DECIMAL(4,2);
