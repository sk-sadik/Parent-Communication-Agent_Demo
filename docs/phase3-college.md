# Phase 3: college support (departments, programs, courses, CGPA, placement)

Phase 3 adds the college side of the split. Schools keep the Phase 2 structure
(`class`, `section`, `subject`, `homework`). Colleges get departments, programs,
courses, semesters, events and a placement module. Nothing from earlier phases is
dropped or renamed.

## Migrations

| Migration | What it does |
|-----------|--------------|
| `202612101544_phase3_college_tables` | Creates the college-only tables, adds nullable `semester.program_id` and `semester_mark.course_id`, recreates the `semester_mark` unique key, installs the `COLLEGE` triggers. |
| `20261214120000_phase3_cgpa_precision` | Widens CGPA/SGPA columns from `DECIMAL(3,2)` to `DECIMAL(4,2)` so a perfect 10.00 fits. |

The second migration exists because `DECIMAL(3,2)` tops out at `9.99`; the first
college seed with a 10.00 SGPA failed with "numeric field overflow". Widening a
numeric column is additive (no row is rewritten or dropped).

## Decisions

### `Course.credits` instead of a `CourseCredit` table

A `CourseCredit` table would hold one row per course with the same credit number
as the course itself, i.e. a 1:1 duplicate. Credits are a property of the course,
so they live on `course.credits`. `semester_mark.total_credits` and
`marks.credits` still store the credits actually counted for a result, so the
CGPA calculation never has to join through a lookup table.

### One `SemesterMark` row per (student, semester, course)

The original Phase 1 key was `(student_id, semester_id)`, i.e. one cached row per
semester. Colleges need per-course rows (a semester has several courses), so the
key became `(student_id, semester_id, course_id)`.

- No data is lost: the old constraint was a uniqueness rule, not a column, and
  `semester_mark` was empty in every environment when it changed.
- `course_id` is nullable, so a semester-level aggregate row is still possible.
- `cgpaService.updateStudentCGPA` writes the aggregate row (`course_id = null`)
  with `findFirst` + `update`/`create`, because a nullable column cannot be part
  of an upsert key. It caches one row per semester (idempotent across re-runs).

### Placement profile only holds readiness inputs

`PlacementProfile` stores CGPA, backlogs, attendance percentage, aptitude /
technical / communication scores, and project, internship and certification
counts. It deliberately has **no** gender, caste, religion, disability, family
income, region, name, photo or parents' occupation column.
`tests/phase3-college.test.ts` scans the Prisma model and fails if any of those
appear. Range CHECK constraints in the database back up the scores.

The readiness band/score model itself is not built in this phase.

### Events are optional department/program targets

`event.department_id` and `event.program_id` are nullable with composite
`(id, institute_id)` foreign keys, so an event can target a whole college, one
department or one program, and can never point at another institute's row.

## Seeded college demo data

Institute `inst-college-001` ("Sunrise Institute of Technology", type `COLLEGE`):

- 1 department (CSE), 1 program (B.Tech CSE), 8 semesters, 6 courses with credits
- 4 students, 1 teacher, 1 guardian linked to all four students, 1 activation code each
- 2 events (one whole-college, one CSE/placement), 1 placement drive with criteria,
  3 applications, 1 outcome, 4 placement profiles
- 5 final-semester marks, chosen so the CGPA can be checked by hand:

| Student | Semester | Course | Credits | Score | Grade points | SGPA |
|---------|----------|--------|---------|-------|--------------|------|
| `stu-cse-001` | 3 | CS201 | 4 | 76 | 8 | 8.00 |
| `stu-cse-001` | 7 | CS301 | 3 | 92 | 10 | 10.00 |

`CGPA = (8×4 + 10×3) / 7 = 62/7 = 8.86`. The test asserts exactly these numbers.

College demo logins are printed by `npm run db:seed` (teacher email/password and
the parent activation code); they are intentionally not documented here.

## Verification

```powershell
cd backend
npm run db:status     # prints the host, then migrate status (must be up to date)
npm run db:seed       # idempotent; prints college demo logins
npm run db:summary    # school + college row counts
npm test              # Vitest on the test branch (TEST_DATABASE_URL)
```

Known pre-existing schema drift is listed in `docs/drift.md`.
