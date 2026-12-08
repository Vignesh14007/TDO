# TDO — Task • Do • Optimize

A full-stack productivity web app to plan tasks, organize work around goals, and track progress with analytics and streaks.

**Live demo:** https://tdo-app.onrender.com
**API docs:** https://tdo-api.onrender.com/api/v1/docs

> The app is hosted on Render's free tier, so the first request after inactivity may take 30–60 seconds to wake up.

![React](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-61DAFB)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688)
![Render](https://img.shields.io/badge/Deployed%20on-Render-46E3B7)

## Why TDO is different

Adding tasks is easy; seeing that the day can't hold them is not. People plan more than fits and underestimate how long tasks take (the planning fallacy). TDO is built around that problem:

1. **Will today fit?** Today compares the work you have planned with the time left in your day, adjusted by your own history, and suggests which tasks to move to tomorrow when it doesn't fit.
2. **It learns your estimation error.** After you tick a task you can record how long it really took. TDO uses the median of actual ÷ estimate per category (once a category has 5 samples, otherwise your overall median, otherwise no adjustment).
3. **Morning triage.** Unfinished tasks from earlier days aren't left as an overdue pile: each one gets a decision (do it today, pick a date, shrink it, or drop it), and you see the effect on today's fit.
4. **Type tasks in plain language.** "gym mon wed fri, DBMS assignment friday high 2h" becomes structured drafts. An LLM (Gemini) drafts them, the server validates every field, and nothing is saved until you confirm. When the AI is unavailable, an offline parser takes over.

## Highlights

- Decoupled architecture: React + TypeScript SPA talking to a FastAPI REST API
- User authentication with per-user ownership checks on all task and goal data
- Goal-based task organization, analytics, and completion streaks
- Schema migrations with Alembic, request validation with Pydantic
- Deployed live: frontend and backend on Render, PostgreSQL on Neon (serverless PostgreSQL)

## Features

| Area | What it does |
|---|---|
| **Authentication** | Account-based access; users can only read and modify their own tasks and goals |
| **Tasks** | Create, edit, complete, and reopen tasks |
| **Recurring tasks** | Recurring tasks (daily, or weekly on chosen days, with an optional end date); each day is completed on its own |
| **Goals** | Create goals and link tasks to them |
| **Planner** | "Will today fit?": planned work vs. the time left in your day (your day start and end are set in Profile), adjusted by how long your tasks usually take; suggestions to move tasks to tomorrow, with undo |
| **Actual time** | After ticking a task, record how long it took; estimate accuracy per category on the Insights page |
| **Morning triage** | Leftover tasks from earlier days: do today, pick a date, shrink, or drop, with undo |
| **Natural-language capture** | Type several tasks in one sentence and review the drafts before anything is saved |
| **Analytics** | Completion progress over time with readable date labels (e.g. `Oct 8`) and safe handling of empty or zero-progress states |
| **Streaks** | Completion streaks calculated from task completion records |

## Security

- Passwords hashed with bcrypt
- JWT access tokens (PyJWT, HS256)
- Per-user ownership checks on every task, goal and profile request
- Current password required to change email or password
- Rate limiting on login and register (5 requests per minute per IP) and on natural-language capture (10 per minute per user)
- The client IP for rate limiting comes from the socket address only, unless `TRUST_PROXY_HEADERS=true` (set in `render.yaml` for production behind Cloudflare). Then it is `CF-Connecting-IP`, which Cloudflare overwrites, falling back to the last `X-Forwarded-For` entry. `True-Client-IP` is never trusted, so clients can't reset their limit by spoofing headers
- `RATE_LIMIT_ENABLED=false` turns the limiter off for local end-to-end runs only; the server refuses to start with it in production
- LLM output is treated as untrusted input: every draft is validated with the same schema as a manual task, and the parse endpoint never writes to the database
- The Gemini key is sent in a request header, never in a URL, and is never logged
- Security headers on every response (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`)
- CORS restricted to an allow-list of frontend origins

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Python, FastAPI, Uvicorn |
| Data access | SQLAlchemy, Pydantic |
| Database | PostgreSQL (hosted on Neon, serverless PostgreSQL) |
| Migrations | Alembic |
| Deployment | Render |

### How recurring tasks work

- The repeat rule (`recurrence`, `recurrence_days`, `recurrence_end_date`) is stored once on the task; its `task_date` is the day it starts.
- The days it occurs on are calculated when tasks are read, so list endpoints return one item per day.
- Completing a day stores a row in `task_completions` for that date; the task itself is not marked done.
- Streaks and insights count each day of a recurring task as its own task.

## Design decisions

- **Recurring tasks: the rule is stored once, completions per day.** Days are computed on read; completing a day adds one `task_completions` row, so the actual time for that day lives on that row.
- **Median, not mean.** One forgotten timer (a 20-minute task logged as 8 hours) would drag a mean for weeks; the median ignores it. Factors are clamped to 0.5–3.0.
- **All-or-nothing writes.** Moving tasks and applying triage decisions validate everything first and commit in one transaction; one invalid item changes nothing and the error lists every problem.
- **The LLM output is untrusted input.** The prompt says the user's text is data only; weekday names are converted to the bitmask on the server; each draft is checked with the regular task schema, capped (10 drafts, dates at most a year ahead, durations 1–1440 minutes), and dropped with a warning if invalid. Drafts are only saved through the normal create endpoint after the user confirms.

## Architecture

```text
React + TypeScript (Vite)
        |
        | HTTP / REST
        v
FastAPI backend ── business logic, auth, validation, analytics
        |
        | SQLAlchemy
        v
PostgreSQL
```

## Project Structure

```text
TDO/
├── backend/
│   ├── app/
│   │   ├── api/        # route handlers
│   │   ├── models/     # SQLAlchemy models
│   │   ├── schemas/    # Pydantic schemas
│   │   └── services/   # business logic
│   ├── alembic/        # database migrations
│   └── tests/
└── frontend/
    └── src/
        ├── pages/
        ├── types/
        └── utils/
```

## Local Setup

**Prerequisites:** Python 3.12+, Node.js with npm, and a PostgreSQL database.

### 1. Clone

```bash
git clone https://github.com/Vignesh14007/TDO.git
cd TDO
```

### 2. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Create a `.env` file in `backend/` (see `backend/.env.example`) with your own values:

| Variable | Description |
|---|---|
| `SECRET_KEY` | Token signing key. Generate one with `openssl rand -hex 32` (must be 32+ characters in production) |
| `DATABASE_URL` | PostgreSQL connection string, e.g. `postgresql://user:password@localhost:5432/tdo` |
| `BACKEND_CORS_ORIGINS` | Allowed frontend origins, as a JSON list (`["http://localhost:5173"]`) or comma-separated (`http://localhost:5173,http://127.0.0.1:5173`) |
| `ENVIRONMENT` | `development` (default) or `production` |
| `GEMINI_API_KEY` | Optional. Google AI Studio key for natural-language capture; without it the offline parser is used |
| `GEMINI_MODEL` | Optional. Defaults to `gemini-3.5-flash-lite` |
| `TRUST_PROXY_HEADERS` | `false` (default). Set to `true` only behind Cloudflare, to rate-limit by `CF-Connecting-IP` |
| `RATE_LIMIT_ENABLED` | `true` (default). Set `false` only on the uvicorn command for e2e runs, never in `.env`; refused in production |

```text
SECRET_KEY=<output of openssl rand -hex 32>
DATABASE_URL=postgresql://user:password@localhost:5432/tdo
BACKEND_CORS_ORIGINS=http://localhost:5173
ENVIRONMENT=development
```

Apply migrations and start the server:

```bash
alembic upgrade head
uvicorn app.main:app --reload
```

Backend runs at http://127.0.0.1:8000

### 3. Frontend

In a new terminal:

```bash
cd TDO/frontend
npm install
npm run dev
```

Frontend runs at http://localhost:5173

Optional: set `VITE_API_URL` (e.g. in `frontend/.env`) to point the frontend at a different backend. It defaults to `http://127.0.0.1:8000/api/v1`.

### End-to-end tests

The Playwright suite registers a fresh account per test, far more than the 5/min register limit allows, so run its backend with the limiter off. Set the variable on the command only, never in `.env`:

```bash
cd TDO/frontend
npm run e2e:backend   # = cd ../backend && RATE_LIMIT_ENABLED=false uvicorn app.main:app --port 8000 (venv active)
npm run dev           # second terminal
npm run e2e           # third terminal
```

The check that natural capture really uses Gemini (not the offline parser) is skipped by default, because it fails whenever Gemini is overloaded or unreachable. To include it, set `E2E_LIVE_AI=1` (the backend needs a working `GEMINI_API_KEY`):

```bash
npm run e2e:live-ai   # = E2E_LIVE_AI=1 playwright test -c e2e
```

The rate limit itself is tested in `backend/tests/test_rate_limit.py`.

> Never commit `.env` files, database passwords, or secret keys.

## API Documentation

With the backend running, interactive docs are available at:

- Swagger UI: http://127.0.0.1:8000/api/v1/docs
- ReDoc: http://127.0.0.1:8000/api/v1/redoc

Task endpoints for recurring tasks:

- `GET /api/v1/tasks/series` lists every recurring task once, whatever its dates, with `next_occurrence` (the first day on or after today, or `null` once it has ended or is cancelled). Supports `search`, `priority`, `category` and `goal_id`.
- `POST /api/v1/tasks/{id}/complete?date=YYYY-MM-DD` and `POST /api/v1/tasks/{id}/uncomplete?date=YYYY-MM-DD` complete or reopen one day of a recurring task. `date` is required for recurring tasks and ignored for one-off tasks.
- `PUT /api/v1/tasks/{id}/actual-time` with `{ "actual_minutes": 45, "date": "YYYY-MM-DD" }` records how long a completed task took (1–1440, or `null` to clear). `date` is required for recurring tasks.

Planner endpoints:

- `GET /api/v1/planner/today`: minutes left in your day, planned and adjusted minutes, whether it fits, the overflow, suggestions to move, and your estimation factors (overall and per category).
- `POST /api/v1/planner/move` with `{ "task_ids": [1, 2], "to_date": "YYYY-MM-DD" }`: moves your pending one-off tasks to today or a later day, all or nothing. Due dates are not changed.
- `GET /api/v1/planner/triage`: pending one-off tasks dated before today, oldest first (up to 20), with `total_count`.
- `POST /api/v1/planner/triage` with `{ "decisions": [{ "task_id": 1, "action": "today" | "move" | "shrink" | "drop", "to_date"?, "duration"? }] }`: applies the decisions all or nothing and returns the updated tasks plus the new `planner/today` result.

Capture:

- `POST /api/v1/capture/parse` with `{ "text": "..." }` (1–500 characters): returns `{ drafts, warnings, source: "llm" | "fallback" }`. Saves nothing; create the drafts with `POST /api/v1/tasks`.

## Testing

[![CI](https://github.com/Vignesh14007/TDO/actions/workflows/ci.yml/badge.svg)](https://github.com/Vignesh14007/TDO/actions/workflows/ci.yml)

The backend has a pytest suite (144 tests) covering authentication, per-user ownership, tasks, recurring tasks, goals, profile changes, streaks, timezone handling, actual time, the planner, triage and natural-language capture (with the LLM mocked, so tests never call the network). Tests use an in-memory SQLite database, so no PostgreSQL is needed.

```bash
cd backend
pip install -r requirements-dev.txt
pytest -q
```

CI runs on every push and pull request via GitHub Actions (`.github/workflows/ci.yml`): the backend test suite on Python 3.12, and the frontend production build on Node 20.

