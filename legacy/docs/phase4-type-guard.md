# Phase 4 — Institute-type guard and feature flags

No migration: this phase only adds application-level checks on top of the
database triggers from Phases 2 and 3.

## What was added

- `backend/src/services/instituteTypeService.ts`
  - `getInstituteType(instituteId)` returns `SCHOOL`, `COLLEGE` or `null`.
  - `assertInstituteType(instituteId, expected)` / `requireType(...)` throw
    `InstituteTypeError` unless the institute exists and has the expected type.
  - `isInstituteType(instituteId, expected)` boolean helper.
  - `FEATURES` / `getFeatures(type)` list the dashboard capabilities per type:

    | Feature | SCHOOL | COLLEGE |
    | --- | --- | --- |
    | announcements, attendance, marks, fees, escalations | yes | yes |
    | subjects, assessments, homework, classroomReports | yes | no |
    | cgpa, semesters, events, placement | no | yes |

  - `typeGuard("SCHOOL" | "COLLEGE")` is a Fastify `preHandler` that must run
    after the JWT check. It answers `401 unauthorized` when `request.teacher` is
    missing and `403 school_only` / `403 college_only` when the teacher's
    institute has the other type. Errors are short codes, never stack traces.

- `GET /api/teacher/features` (`backend/src/routes/teacherDashboard.ts`)
  - Requires a teacher JWT.
  - Returns `{ ok: true, instituteType, features: [...] }`.
  - `404 institute_not_found` if the institute row is missing.

- `backend/src/routes/import.ts`
  - Every CSV import route now runs `[verifyTeacher, typeGuard("SCHOOL")]`.
  - College teachers get `403 { ok: false, error: "school_only" }`.

## What was intentionally not changed

- `/api/teacher/profile`, `/stats`, `/escalations`, `/announcements`, `/students`
  keep working for both types (shared features). College-specific dashboards
  arrive in Phase 6.
- The database triggers remain the hard guarantee; this layer only produces
  clean HTTP errors earlier.

## Verification

```powershell
cd backend
npx vitest run phase4        # 20 tests
npx tsc -p tsconfig.check.json
```

The test file (`backend/tests/phase4.test.ts`) creates two throwaway institutes
(`inst-p4-school`, `inst-p4-college`) with one teacher each, logs in through
`POST /api/teacher/login`, exercises `assertInstituteType`, `requireType`,
`getInstituteType`, `getFeatures`, the `typeGuard` preHandler directly, and the
`/api/teacher/features` + `POST /api/teacher/import/upload` HTTP routes. Fixtures
are deleted in `afterAll`.
