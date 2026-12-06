# TDO — Task • Do • Optimize

A full-stack productivity web app to plan tasks, organize work around goals, and track progress with analytics and streaks.

**Live demo:** https://tdo-app.onrender.com
**API docs:** https://tdo-api.onrender.com/api/v1/docs

> The app is hosted on Render's free tier, so the first request after inactivity may take 30–60 seconds to wake up.

![React](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-61DAFB)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688)
![Render](https://img.shields.io/badge/Deployed%20on-Render-46E3B7)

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
| **Goals** | Create goals and link tasks to them |
| **Analytics** | Completion progress over time with readable date labels (e.g. `Oct 8`) and safe handling of empty or zero-progress states |
| **Streaks** | Completion streaks calculated from task completion records |

## Security

- Passwords hashed with bcrypt
- JWT access tokens (PyJWT, HS256)
- Per-user ownership checks on every task, goal and profile request
- Current password required to change email or password
- Rate limiting on login and register (5 requests per minute per IP)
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

> Never commit `.env` files, database passwords, or secret keys.

## API Documentation

With the backend running, interactive docs are available at:

- Swagger UI: http://127.0.0.1:8000/api/v1/docs
- ReDoc: http://127.0.0.1:8000/api/v1/redoc

## Testing

[![CI](https://github.com/Vignesh14007/TDO/actions/workflows/ci.yml/badge.svg)](https://github.com/Vignesh14007/TDO/actions/workflows/ci.yml)

The backend has a pytest suite (37 tests) covering authentication, per-user ownership, tasks, goals, profile changes, streaks and timezone handling. Tests use an in-memory SQLite database, so no PostgreSQL is needed.

```bash
cd backend
pip install -r requirements-dev.txt
pytest -q
```

CI runs on every push and pull request via GitHub Actions (`.github/workflows/ci.yml`): the backend test suite on Python 3.12, and the frontend production build on Node 20.

