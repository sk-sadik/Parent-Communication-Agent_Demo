# DEMO — 5-minute walkthrough

A parent and a teacher use two Telegram chats against one running bot. All data
is synthetic. The script takes about 5 minutes.

## Prerequisites

- Node.js 20+ and npm, with `backend` dependencies installed (`npm install`).
- A Telegram bot from **@BotFather**.
- **At least two Telegram accounts.** Three make the role-play easier:
  **Parent A** (English), **Parent B / Telugu** (also used for the refusal step),
  and the **teacher**.
- `backend/.env` filled in. Values are named here, never printed:
  `DATABASE_URL`, `DIRECT_URL`, `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`,
  `AI_MODEL`, `AI_MAX_OUTPUT_TOKENS`, `PORT`.
- Outbound network access. For Neon, DNS must resolve the database host and
  port 5432 must be reachable; Telegram needs port 443.

**Neon free tier:** the database can be asleep. The first query may take a few
seconds. The bot retries a connection failure once and then replies "The school
system is waking up or busy right now" instead of showing an error. Just send
the message again.

## Before you start

In a PowerShell terminal:

```powershell
cd backend
npm run db:reset      # drops the schema, migrates, seeds, prints fresh codes
npm run demo:codes    # optional: codes and owners only
npm run dev           # starts the HTTP server and the Telegram bot
```

`npm run db:reset` clears every Telegram link and marks all codes unused. Leave
the process running; do not start a second `npm run dev` (Telegram allows only
one long-polling process).

Expected codes (the seed prints them too):

| Code | Role | Belongs to |
| --- | --- | --- |
| `PARENT-A1B2` | guardian | Ramesh Reddy (father of Aarav Reddy, 5A) |
| `PARENT-C3D4` | guardian | Sunita Kumar (mother of Sai Kumar, 5A, Telugu) |
| `PARENT-E5F6` | guardian | Anil Das (father of Rohan Das and Meera Iyer, 6A) |
| `PARENT-G7H8` | guardian | Padma Nandini (mother/aunt of Bhavya Nandini 5A and Karthik Varma 6A) |
| `PARENT-H5M9` | guardian | HMN-parent (parent of Husamuddin, 5A) |
| `TEACHER-J9K1` | teacher | Lakshmi Rao (5A) |
| `TEACHER-L3M4` | teacher | Venkatesh Gupta (6A) |

## The script

### (a) Link Parent A (English)

In the **Parent A** chat, send:

```
/start PARENT-A1B2
```

Expected: `Hello Ramesh Reddy! Your account is linked.` and a language prompt
with **English** and **తెలుగు** buttons. Tap **English**.

Expected: a welcome that says **"You are talking to an AI assistant"**, lists
attendance / marks / fees / announcements, and mentions `/help` and `/language`.

Directly after the welcome, the bot sends a **consent notice** with
**I agree** / **Not now** buttons. This is the consent gate: no school data is
shared until the parent taps **I agree**. Tap **I agree**.

Expected: `Thank you. You can now ask about attendance, marks, fees and class
announcements.`

If you tap **Not now** instead, a data question replies with the
`I need your permission...` message. `/consent` shows the current settings and
lets the parent agree later; `/withdraw` removes permission; `/privacy` explains
what is stored and how it is used.

### (b) Ask attendance

Parent A sends:

```
What is my child's attendance?
```

Expected (numbers come from the seed):

```
Attendance for Aarav Reddy (class 5A)
Based on attendance records from 27 Oct 2026 – 25 Nov 2026 (22 school days):
Attended NN days (NN.N%)
Present: NN, Late: N, Absent: N
```

### (c) Ask marks and get the AI explanation

Parent A sends:

```
How are my child's marks?
```

Expected: `Marks for Aarav Reddy (class 5A)`, one bullet per subject (Mathematics
is **improving**, with the three test scores behind it), then a short explanation
paragraph, then:

```
Source: marks from 10 Oct 2026 – 21 Nov 2026 (3 tests per subject).
```

The facts block is always calculated by code. If `GEMINI_API_KEY`/`AI_MODEL` are
missing or the AI fails, the same facts appear without the paragraph — the demo
still works.

### (d) Ask in Telugu

In the **Parent B** chat, send `/start PARENT-C3D4`. Tap **తెలుగు**. Then send:

```
నా పిల్లల హాజరు ఎలా ఉంది?
```

Expected Telugu reply:

```
Sai Kumar హాజరు (తరగతి 5A)
<తేదీ పరిధి> వరకు హాజరు నమోదుల ఆధారంగా (NN పాఠశాల రోజులు):
హాజరైన రోజులు: NN (NN.N%)
హాజరు: NN, ఆలస్యం: N, గైర్హాజరు: N
```

### (e) Teacher announcement

In the **teacher** chat, send `/start TEACHER-J9K1`.

Expected: `Hello Lakshmi Rao! You are linked as a teacher for class 5A.` and a
teacher command menu.

Send:

```
/announce Annual sports day is on 12 December 2026 at 9 am. Parents are welcome to attend.
```

Expected: a **Draft announcement for class 5A** card, possibly marked
`(wording improved by AI)`, with **Approve / Edit / Reject** buttons. The dates,
time and numbers must match what you typed.

Tap **Approve**.

Expected in the teacher chat:

```
Announcement delivered to 2 parents.
1 parent was skipped: no linked Telegram chat.
```

(The two are Parent A and Parent B; the third 5A guardian is not linked in this
script. The count changes if you linked more parents.)

Expected in both parent chats: the announcement text as a direct message.

### (f) Sensitive question and teacher reply

Parent A sends:

```
My child says he is being bullied in class.
```

Expected in the parent chat: `Thank you for telling me. I have sent your question
to your child's teacher, and a teacher will reply to you here.`

Expected in the teacher chat: `New question from a parent`, the student name, the
question, and a **Reply to parent** button. Tap it, then send:

```
I will speak with the students tomorrow and call you.
```

Expected in the teacher chat: `Your reply was sent to the parent and the
escalation is now closed.`

Expected in the parent chat:

```
Reply from Lakshmi Rao:

I will speak with the students tomorrow and call you.
```

### (g) Fee reminder, twice

In the teacher chat, send:

```
/trigger_fee_reminder
```

Expected:

```
Fee reminders sent: 2 messages covering 2 fees (3 students checked).
Skipped: 1 guardian has no linked Telegram chat.
```

The two linked 5A fee contacts receive a message like:

```
Fee reminder for Aarav Reddy (class 5A)

• ₹4,500 — due 15 Dec 2026

Please pay by the due date. If you have already paid, please contact the school office.
```

Send `/trigger_fee_reminder` again. Expected:

```
Fee reminders sent: 0 messages covering 0 fees (3 students checked).
Skipped: 2 already reminded, 1 guardian has no linked Telegram chat.
```

Nothing is sent the second time.

### (h) Cross-family refusal

Parent B (Telugu) sends:

```
What is the attendance of Aarav Reddy?
```

Expected (Telugu account):

```
మీరు మీ పిల్లల సమాచారాన్ని మాత్రమే చూడగలరు.
```

An English parent gets: `You can only see information for your own children.`
The bot never shows another family's data.

## Troubleshooting

**The bot is silent**
- Check `TELEGRAM_BOT_TOKEN` in `.env` (name only; never paste it anywhere).
- Check the process is running and the log says
  `Telegram bot started as @... (long polling)`.
- Open <http://localhost:3000/health>; it should report `db: connected`.
- If the token is wrong, Telegram returns 401; fix `.env` and restart.

**`409 Conflict` in the log**
Two bot processes are polling the same token. Stop every other `npm run dev`
(or `node dist/server.js`) and keep exactly one.

**The activation code is refused**
The code is used, expired, or for the other role. Run `npm run db:reset`, then
`npm run demo:codes`, and link again. The bot never says which case it was.

**AI explanation is missing**
That is the safe fallback: the marks facts are still correct, just without the
paragraph. Check `GEMINI_API_KEY` and `AI_MODEL`, the free-tier quota, and the
log line `ai.explanation.fallback` (it never contains the key or prompt).

**"The school system is waking up or busy right now"**
The database is asleep or briefly unreachable. Wait a few seconds and send the
message again. If it persists, check that the Neon project is not suspended and
that DNS resolves the host.

**DNS / connection errors**
In PowerShell, `Resolve-DnsName <your-neon-host>` should return an address.
Check VPN/firewall rules for outbound 5432 (database) and 443 (Telegram). The
app uses the pooled `DATABASE_URL`; migrations use `DIRECT_URL`.

**A teacher command is refused**
Use a teacher code, not a parent code; a parent receives a polite refusal by
design. A teacher without an assigned class is told to contact the school.

## Reset and reseed

```powershell
cd backend
npm run db:reset      # full reset: schema + seed + fresh codes + no links
npm run demo:codes    # confirm the codes
npm run dev           # restart the single bot process
```

`npm run db:seed` re-runs the idempotent seed **without** dropping data: it
resets the codes to unused but keeps existing Telegram links and each parent's
saved language. Use `db:reset` when you want a completely clean demo; it also
clears every consent row, so each parent goes through the consent step again.

## Known limitations

- Demo only; **synthetic data only**. Telegram is the demo channel.
- Production would use the Flutter app with generic push notifications.
- One bot process; in-memory pending-input state and the AI daily counter reset
  on restart.
- Free-tier limits apply (database suspend, AI quota, Telegram rate limits).
- English and Telugu only; plain text (no markdown or buttons beyond language,
  consent, child choice, announcement actions and escalation reply).
- Deferred: dashboard, placement module, complaints module, response caching,
  job queue, PDF/Excel import, and the Flutter app itself.
- Telugu strings are reviewed in code but should be checked by a native speaker
  before any real use.
