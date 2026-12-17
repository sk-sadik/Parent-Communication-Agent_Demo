# Student Records Portal

A web portal where teachers sign in, upload student records from CSV or text-based PDF files, review inferred column mappings and unmatched students, and query dynamic student parameters through a tool-calling assistant.

## Quick Start (4 commands)

1. **Set up environment & backend dependencies:**
   ```powershell
   Copy-Item .env.example .env; cd backend; python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt
   ```
2. **Run migrations & seed demo data (`teacher@school.edu` / `password123`, 1 class, 20 students):**
   ```powershell
   .\.venv\Scripts\alembic upgrade head; .\.venv\Scripts\python -m app.seed
   ```
3. **Start the backend API (`http://127.0.0.1:8000`):**
   ```powershell
   .\.venv\Scripts\uvicorn app.main:app --reload
   ```
4. **In a second terminal, install frontend dependencies and start Vite (`http://localhost:5173`):**
   ```powershell
   cd frontend; npm install; npm run dev
   ```

## Tests

Run the full backend test suite (ingestion unit tests, API acceptance scenarios A–G, auth, and assistant tests):

```powershell
cd backend; .\.venv\Scripts\pytest -v
```

## Sample Files (`/samples`)

- `samples/full.csv` — all 4 core parameters (`attendance`, `fees`, `remarks`, `marks`) for 20 students
- `samples/partial.csv` — variant headers (`Marks Obtained`, `Att %`) updating only `marks` and `attendance`
- `samples/extended.csv` — adds two new parameters (`Library Fine`, `Sports Grade`)
- `samples/messy.csv` — percentages, currency formatting, blanks, duplicate row (last row wins), formula escaping, out-of-range attendance warning, and an unknown student
- `samples/marks_table.pdf` — ReportLab-generated table PDF matching equivalent CSV output

Regenerate samples anytime with:

```powershell
.\backend\.venv\Scripts\python .\samples\generate_samples.py
```

## Configuration

- `DATABASE_URL` defaults to `sqlite:///./student_records.db`. Set any PostgreSQL connection string to run against Postgres unchanged.
- `GEMINI_API_KEY` is optional. Without it, file ingestion works using rule-based parsing and fuzzy matching, and the Assistant panel displays `Assistant needs an API key`.
- Prior repository files are preserved under `/legacy`.
