# TechScreen Assess

**TechScreen Assess** is a zero-cost-tier ($0/month), production-ready AI technical screening and coding evaluation platform built with **FastAPI**, **PostgreSQL (Supabase)**, **React 18 + TypeScript + Vite**, **Monaco Editor**, **Google Gemini API (`gemini-2.5-flash`)**, **OnlineCompiler.io**, and the **Web Speech API (`en-IN`)**.

---

## Architecture & Two-Portal Workflow

1. **Candidate Portal (`/assess/:inviteToken`)**
   - Single-use tokenized invite links with zero-install browser access.
   - Branded strictly as **TechScreen Assessment** (neutral corporate evaluation portal).
   - **Pre-Flight Check:** Camera/mic permissions, Chrome/Edge compatibility notice, Indian English neural voice check (`Microsoft Prabhat Online (Natural)` / `Microsoft Ravi` / `Google English (India)` / fallback selector).
   - **Live AI Panelist:** Conducted by *Karthik Rao, Principal Engineer (15+ yrs exp.)* with adaptive difficulty (1–5), `en-IN` SpeechRecognition + optional text input, and markdown-stripped `speechSynthesis` (`rate: 0.96`, `pitch: 0.92`).
   - **Integrated Coding Round:** Split-screen Monaco IDE supporting **Python 3**, **C++ 17**, and **Java 17** with custom stdin runner and hidden test-case grading.
   - **Completion Lock:** Once submitted, the single-use invite token locks and presents a neutral corporate confirmation.

2. **Admin / Assessor Portal (`/admin`)**
   - Protected by JWT authentication seeded from `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).
   - **Dynamic Syllabus Engine:** Choose preset CS tracks (DSA, OS, DBMS, Computer Networks, OOP, System Design) or upload/paste custom syllabi & job descriptions (PDF/Text) parsed by Gemini into structured competencies.
   - **Resume Extraction:** Upload candidate PDF resumes (`pypdf` + Gemini) to tailor live follow-up probing.
   - **Company Calibration:** Pre-seeded with Google, Microsoft, Amazon, Goldman Sachs, Nvidia, Meta, Uber, and General SWE weightings.
   - **Analytics & Reports:** Placement Readiness Score (0–100), Recharts competency radar/bar charts, strong vs. weak topic breakdown, code submissions, and full timestamped transcript.

---

## Local Development Setup

### 1. Backend (`/backend`)
```bash
cd techscreen-assess/backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp ../.env.example .env
# Edit .env with your GEMINI_API_KEY (optional for offline fallback) and DATABASE_URL
# For zero-setup local dev, you can use: DATABASE_URL=sqlite+aiosqlite:///./techscreen.db

uvicorn app.main:app --reload --port 8000
```
Health check: `http://localhost:8000/api/health`

### 2. Frontend (`/frontend`)
```bash
cd techscreen-assess/frontend
npm install
# Create frontend/.env if using a non-default backend URL:
# echo "VITE_API_BASE_URL=http://localhost:8000" > .env

npm run dev
```
Open:
- Admin Console: `http://localhost:5173/admin/login`
- Candidate Invite: `http://localhost:5173/assess/<inviteToken>`

---

## $0/Month Cloud Deployment Guide

### Step 1: PostgreSQL on Supabase (Free Tier)
1. Create a free Supabase project at [supabase.com](https://supabase.com).
2. Run `backend/schema.sql` in the **SQL Editor** (or let FastAPI auto-create tables on startup).
3. Copy the **Transaction Pooler** connection URI (`postgresql+asyncpg://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`).

### Step 2: Backend API on Render (Free Tier)
1. Push `techscreen-assess/` to GitHub and create a new **Web Service** on [render.com](https://render.com) pointing to `backend/` (uses `backend/render.yaml`).
2. Set environment variables in Render:
   - `DATABASE_URL` (Supabase URI with `postgresql+asyncpg://`)
   - `GEMINI_API_KEY` (from Google AI Studio)
   - `GEMINI_MODEL=gemini-2.5-flash`
   - `ADMIN_EMAIL` & `ADMIN_PASSWORD`
   - `JWT_SECRET`
   - `ONLINECOMPILER_API_KEY` (optional free-tier key from OnlineCompiler.io for C++/Java/Python)
   - `CORS_ORIGINS=https://your-vercel-domain.vercel.app`
3. Render automatically pings `/api/health`.

### Step 3: Frontend on Vercel (Free Tier)
1. Import `techscreen-assess/frontend` in [vercel.com](https://vercel.com) (`vercel.json` handles SPA routing).
2. Set `VITE_API_BASE_URL=https://your-render-service.onrender.com`.
3. Deploy.
