# Schema drift (known, pre-existing, intentionally not fixed yet)

This file records the difference between `backend/prisma/schema.prisma` and the
live **dev-split** database that is **not** caused by Phase 1/2/3 work.

Nothing here is fixed by a feature migration. It is cleaned up in one dedicated
migration before the production deploy (Phase 11), after rehearsing the whole
chain on a fresh branch copied from production.

## How to reproduce

```powershell
cd backend
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

`--from-config-datasource` uses `DIRECT_URL` from `prisma.config.ts`, so this
prints real DDL. It never prints a connection string, but check the host first
(`npm run db:status`) and never point it at production. Expected output: the
items below, and **no** `CREATE TABLE`/`ADD COLUMN` for Phase 1/2/3 objects — if
those appear, a migration and the schema have diverged and that must be fixed
before continuing.

## Items

| # | Object | Drift | Direction | Notes |
|---|--------|-------|-----------|-------|
| 1 | `teacher.telegram_chat_id` | column + unique index exist in DB, not in schema | DB has extra | Column is `NOT NULL`-free and unused since teachers moved to web login. Dropping it in a feature migration could break the bot's old code path, so it stays until the release cleanup. |
| 2 | `teacher.assigned_class` | DB is `NOT NULL`, schema is `String?` | DB stricter | Phase 2 keeps the legacy label as a fallback. The college seed therefore writes `""` for a college teacher (documented in `prisma/seed.ts`) instead of `null`. |
| 3 | `marks_student_id_subject_test_name_key` | unique index exists in DB, not in schema | DB has extra | Replaced logically by the Phase 2/3 uniqueness (`student_id, subject, test_name, semester_id`); the old index still enforces its own rule. |
| 4 | `marks.credits` | DB `NOT NULL`, schema `Int?` | DB stricter | Reused for CGPA; every seeded row sets it. |
| 5 | `escalation.viewed_at`, `escalation.replied_at` | DB `TIMESTAMP(3)`, schema `TIMESTAMPTZ(3)` | type | Older migration created these without time zone. |
| 6 | `import_batch.approved_at` | DB `TIMESTAMP(3)`, schema `TIMESTAMPTZ(3)` | type | Same cause. |
| 7 | `import_batch.type` | DB has a default, schema has none | DB has extra default | Enum default left over from the initial migration. |
| 8 | `import_row.data` | DB has a default, schema has none | DB has extra default | Same cause. |
| 9 | `attendance_import_batch_id_fkey` | exists in DB without `ON UPDATE CASCADE` (schema declares it) | DB weaker | `pg_get_constraintdef` shows `ON DELETE SET NULL` only, so Prisma re-emits a drop + add. Referential behaviour for deletes already matches. |
| 10 | `marks_semester_id_fkey` | exists in DB without `ON UPDATE CASCADE` | DB weaker | Same as 9. |
| 11 | `marks_import_batch_id_fkey` | exists in DB without `ON UPDATE CASCADE` | DB weaker | Same as 9. |
| 12 | `escalation_assigned_teacher_id_fkey`, `escalation_created_by_teacher_id_fkey`, `escalation_replied_by_teacher_id_fkey` | exist in DB without `ON UPDATE CASCADE` | DB weaker | Same as 9. |

## Why not fixed now

- Every item predates the school/college split and is unrelated to a phase.
- Several are *stricter* in the DB than in the schema (`NOT NULL`), so "fixing"
  them would require deciding whether to relax the DB or backfill values. That
  is a product decision, not a side effect of adding college tables.
- The rules for this project: migrations are additive, hand-written and scoped
  to the phase; existing data is never dropped or rewritten as a side effect.

## Release cleanup (Phase 11)

One migration must decide each row above, in this order (FKs last):

1. Add the missing FKs, after checking for orphan rows.
2. Align `TIMESTAMP(3)` columns to `TIMESTAMPTZ(3)` (`AT TIME ZONE 'UTC'` is
   explicit; no silent reinterpretation).
3. Reconcile `NOT NULL`: either backfill (`assigned_class = ''`, `credits = 0`)
   and keep the DB strict, or relax the DB to match the schema.
4. Drop `teacher.telegram_chat_id` and
   `marks_student_id_subject_test_name_key` only after the application no
   longer reads them.
5. Rehearse on a fresh Neon branch copied from production, then `migrate deploy`
   with the direct URL, with `backup-pre-split` as the rollback point.
