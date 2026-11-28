-- CreateEnum
CREATE TYPE "consent_category" AS ENUM ('data_processing', 'announcements', 'fee_alerts');

-- CreateEnum
CREATE TYPE "consent_status" AS ENUM ('granted', 'withdrawn');

-- CreateEnum
CREATE TYPE "consent_source" AS ENUM ('telegram_activation', 'telegram_command');

-- CreateTable
CREATE TABLE "consent_record" (
    "id" TEXT NOT NULL,
    "institute_id" TEXT NOT NULL,
    "guardian_id" TEXT NOT NULL,
    "category" "consent_category" NOT NULL,
    "status" "consent_status" NOT NULL,
    "consent_version" TEXT NOT NULL,
    "source" "consent_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "consent_record_institute_id_guardian_id_category_created_at_idx" ON "consent_record"("institute_id", "guardian_id", "category", "created_at");

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "guardian"("id") ON DELETE CASCADE ON UPDATE CASCADE;
