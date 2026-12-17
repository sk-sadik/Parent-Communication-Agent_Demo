# Parent Communication Agent (Demo)

A school-to-parent communication demo. Parents and teachers talk to an AI
assistant on **Telegram** instead of a mobile app. The backend is a Fastify +
TypeScript service with PostgreSQL (Prisma), a grammY long-polling bot, and
Google Gemini behind a small `AiProvider` interface.

> **Demo only.** Telegram is a demo channel. Use **synthetic data only** — never
> real students, parents, phone numbers or addresses. Secrets stay in `.env`,
> which is gitignored.

## What the demo does

- Links guardians and teachers with one-time activation codes.
- Answers parents about **attendance, marks, fees and class announcements**.
- Calculates every number in backend code; the AI only explains (marks/progress)
  and its reply is validated against the calculated facts.
- Forwards sensitive or unsupported questions to the class teacher, then relays
  the teacher's reply back to the parent in the parent's language.
- Lets a teacher draft an announcement (AI improves wording without changing
  facts), approve it, and deliver it to the linked guardians of the class.
- Sends factual fee reminders to the fee-contact guardian only, once per
  student + fee + due date.
- Asks for **consent** before sharing school data, and lets a parent review or
  withdraw it at any time with `/privacy`, `/consent` and `/withdraw`.
- Supports **English and Telugu** per guardian.

`DEMO.md` has the 5-minute walkthrough. `Agents.md` records the project rules.

## Stack (fixed)

Node.js + TypeScript, Fastify, Zod, Prisma, PostgreSQL, grammY (long polling
only), `@google/genai`, Vitest. No other frameworks are used.

## Quick start

Requirements: Node.js 20+ (developed on Node 24), npm, a PostgreSQL database
(local or hosted such as Neon), and a Telegram bot token from BotFather.

```powershell
cd backend
npm install
Copy-Item .env.example .env   # then fill in the values
npm run db:reset              # create schema, seed synthetic data, print codes
npm run dev                   # HTTP server + Telegram long polling
```

`.env` values (names only — never commit values):

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled runtime connection |
| `DIRECT_URL` | Direct connection for migrations |
| `TEST_DATABASE_URL` | Dedicated test branch used by Vitest (never the demo branch) |
| `TELEGRAM_BOT_TOKEN` | BotFather token |
| `GEMINI_API_KEY` | Google Gen AI key (optional) |
| `AI_MODEL` | Gemini model name (optional) |
| `AI_MAX_OUTPUT_TOKENS` | Reply cap (default 600) |
| `PORT` | HTTP port (default 3000) |
| `JWT_SECRET` | Signs teacher dashboard tokens |
| `JWT_EXPIRES_IN` | Teacher token lifetime in seconds (default 86400) |

Check the API: <http://localhost:3000/health>. The teacher dashboard endpoints
(`/api/teacher/*`) require a teacher JWT from `POST /api/teacher/login`.
`GET /api/teacher/features` tells the dashboard which features the teacher's
institute type supports (`SCHOOL` or `COLLEGE`); school-only routes such as CSV
import return `403 school_only` for college teachers.

Important commands (run in `backend/`):

```powershell
npm run db:reset       # drop, migrate, seed; prints fresh activation codes
npm run db:seed        # reseed without dropping (keeps links and saved language)
npm run demo:codes     # print codes and owners only
npm run db:summary     # row counts (school + college structure), guardians, codes
npm test               # Vitest, against TEST_DATABASE_URL
npm run db:migrate     # print the target host, refuse production, migrate deploy
npm run db:status      # same guard, then `prisma migrate status`
npm run db:test:migrate # apply migrations to the test branch (safe)
npm run db:test:reset   # drop + rebuild the test branch, then reseed (destructive)
npm run ai:eval        # mock AI evaluation
npm run ai:eval:real   # real Gemini evaluation (needs the key)
npm run build          # production build
```

Branch policy: the app runs from `DATABASE_URL` (the dev-split branch) and Prisma
CLI migrations use `DIRECT_URL` on that same branch. Migrations are hand-written
and applied with `npm run db:migrate`, which prints the `DIRECT_URL` host, refuses
the production host and refuses any host outside the dev-split allow-list before
running `prisma migrate deploy` (never `prisma migrate dev`). The Vitest suite
uses `TEST_DATABASE_URL` only and refuses to start if it equals the app database.
A migration is never applied to the production branch; `db:test:reset` drops the
test schema, so run it yourself or consent explicitly. Known schema drift that
predates the school/college split is listed in `docs/drift.md` and is cleaned up
in one dedicated migration before the production deploy.

## Security and demo boundaries

- **Telegram is a DEMO-ONLY channel.** Production would use the Flutter app with
  generic push notifications, not a consumer chat app.
- **Synthetic data only.** The seed contains invented names and records.
- The bot process is single-instance (Telegram long polling; two processes cause
  a 409 conflict).
- Every parent request is authorized: chat id → guardian → verified children →
  data, always scoped to one institute.
- The AI receives only pseudonymized, pre-calculated facts. Numbers, dates and
  names in its reply are validated; on failure the deterministic template is
  used.
- Important actions are written to an append-only `audit_log`. Audit rows keep
  outcomes and reference ids, never activation codes or the parent's question
  text (a question forwarded to a teacher is stored on the escalation itself so
  the teacher can answer it).
- **Consent is an append-only log.** Each grant or withdrawal appends one row per
  category (`data_processing`, `announcements`, `fee_alerts`); the latest row is
  the current state. Answers, announcements, fee reminders and teacher replies
  all check the same `hasConsent` function immediately before data is used or a
  message is sent. `/withdraw` stops all three categories.
- Errors shown to users are short and friendly; logs redact tokens, connection
  strings and SQL text.

## Deferred (not in this demo)

- Flutter app and push notifications (Telegram replaces them here).
- A staff/analytics dashboard.
- Placement readiness scoring (college data tables exist since Phase 3; the
  readiness band is planned for a later phase).
- Complaints module.
- Response caching.
- Background job queue (pg-boss/Redis).
- PDF/Excel import.

## Repository layout

```
backend/
  prisma/            schema, migrations, seed, summary, demo codes
  src/
    ai/              provider interface, Gemini + mock, prompt, validator
    db/              Prisma client and DB retry helper
    logging/         secret redaction and safe log text
    notifications/   NotificationChannel + TelegramChannel
    routes/          health endpoint
    services/        authorization, answers, announcements, escalations, fees
    telegram/        bot wiring and all user-facing messages
  tests/             Vitest suites and the AI evaluation set
DEMO.md              step-by-step demo script
Agents.md            project rules
```
