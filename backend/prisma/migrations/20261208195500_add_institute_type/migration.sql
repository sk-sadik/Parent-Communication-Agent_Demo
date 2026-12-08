-- CreateEnum
CREATE TYPE "institute_type" AS ENUM ('SCHOOL', 'COLLEGE');

-- AlterTable
ALTER TABLE "institute" ADD COLUMN     "type" "institute_type" NOT NULL DEFAULT 'SCHOOL';
