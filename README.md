# MediTrace AI

**Every Patient Story. One Intelligent Summary.**

MediTrace AI is an evidence-based clinical documentation and patient-summary copilot built with **Next.js (TypeScript)**, **Tailwind CSS**, **Framer Motion**, **Recharts**, **FastAPI**, **SQLAlchemy** (SQLite out-of-the-box, PostgreSQL/Supabase-compatible), **PyMuPDF**, **python-docx**, **ReportLab**, **ChromaDB + BM25 Hybrid Patient-Isolated Retrieval**, and **Google Gemini API** (optional, with transparent Extractive Retrieval Mode when unconfigured).

> **Important Workspace Note:** This hackathon workspace opens **directly to the main dashboard** using a clearly labeled **synthetic demo dataset** (no login/auth gate yet). All generated facts link to their source documents and page numbers. Missing information is explicitly flagged and never assumed to be negative.

---

## Project Structure

```text
MediTrace AI/
├── backend/
│   ├── app/
│   │   ├── main.py                # FastAPI entrypoint + CORS + startup seed
│   │   ├── config.py              # Environment configuration
│   │   ├── database.py            # SQLAlchemy engine (SQLite / PostgreSQL)
│   │   ├── models.py              # 15 relational tables
│   │   ├── schemas.py             # Pydantic request/response schemas
│   │   ├── routers/               # 14 modular API routers
│   │   └── services/              # Extraction, conflict, RAG, LLM, summary, PDF, eval, audit, seed
│   ├── tests/test_api.py          # End-to-end workflow pytest suite
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── src/app/                   # All 13 working App Router pages
    ├── src/components/            # AppShell, providers (theme/i18n/toast/confirm), UI primitives
    ├── src/lib/                   # API client, TypeScript types, i18n (EN/HI/MR)
    ├── package.json
    └── .env.example
```

---

## Completed Modules

1. **Overview Dashboard (`/`)** — Real metrics, activity & doc-type Recharts charts, missing-information alerts, searchable/sortable/paginated patient table, recent documents, actual evaluation metrics, quick actions.
2. **Patient Management (`/patients` & `/patients/[id]`)** — Full CRUD, delete confirmation, voice-to-clinical-notes dictation (Web Speech API), and 7 isolated profile tabs (Overview, Documents, Clinical Summary, Timeline, Problem List, Medication History, AI Assistant).
3. **Document Management (`/documents`)** — Single/multi upload (PDF, DOCX, TXT), validation, PyMuPDF / python-docx / optional Tesseract OCR extraction, automatic classification, page-preserving preview, download, delete, and side-by-side Document Comparison.
4. **Clinical Summaries (`/summaries`)** — Quick, Detailed, and Structured 11-section summaries, clinician edit with full version history, approve workflow, and ReportLab **PDF Export** with source references.
5. **Patient Timeline (`/timeline`)** — Chronological events strictly from source dates, filtering, expandable excerpts, verification status.
6. **Problem Lists (`/problems`)** — Conditions, symptoms, historical, and unconfirmed entries (never auto-promoting symptoms to confirmed diagnoses), clinician review.
7. **Medication & Allergy History (`/medications`)** — Dosage, frequency, route, dates, missing-field flags, cross-document conflict highlighting, allergies card.
8. **AI Clinical Assistant (`/assistant`)** — Patient-isolated RAG chat, conversation history, suggested questions, EN/HI/MR support, copy response, expandable verbatim source citation cards.
9. **Missing Information Detection (`/missing-information`)** — Critical Review, Incomplete, and Resolved filters; enforces that missing data never means confirmed negative.
10. **Conflict Detection Engine (`/conflicts`)** — Flags contradictory medication dosages, allergy status, and DOBs across records without overwriting original sources.
11. **AI Evaluation Dashboard (`/evaluation`)** — Runs real benchmark tests measuring Extraction Accuracy, Retrieval Precision, Citation Accuracy, Grounded Answer Rate, Unsupported Claim Rate, Hallucination Rate, Avg Latency, and Missing Information Detection.
12. **Audit Logs (`/audit-logs`)** — Protected append-only trail of patient, document, summary, AI query, and review events.
13. **Settings (`/settings`)** — Theme, EN/HI/MR language, notification preferences, live AI/OCR/DB status without exposing secrets.

---

## Features Requiring External Credentials / Binaries

- **Generative LLM Answers & Prose Refinement (`GEMINI_API_KEY`)**: Set `GEMINI_API_KEY` in `backend/.env`. Without it, MediTrace AI operates honestly in **Extractive Retrieval Mode** (returning verbatim patient-isolated passages and structured deterministic extraction — never fabricated LLM text).
- **Scanned PDF OCR (`tesseract`)**: Install Tesseract OCR on the host OS and ensure `tesseract` is on `PATH` to extract text from image-only scanned PDFs.
- **PostgreSQL / Supabase (Optional)**: Set `DATABASE_URL` in `backend/.env` (e.g., `postgresql+psycopg2://user:pass@host:5432/meditrace`). SQLite works automatically with zero setup.

---

## Quick Start

### 1. Backend (FastAPI)

```powershell
cd backend
Copy-Item .env.example .env   # Optional: add GEMINI_API_KEY
pip install -r requirements-full.txt   # Local/Render full deps (ChromaDB, PyMuPDF, OCR, pytest)
# Note: requirements.txt is slimmed for Vercel serverless deployment (< 500 MB)
uvicorn app.main:app --reload --port 8000
```

API Docs: `http://127.0.0.1:8000/docs`

On first start, MediTrace AI automatically initializes the database schema, seeds **5 synthetic demo patients** with **8 realistic clinical documents**, extracts entities, detects intentional conflicts (Metformin dosage mismatch, NKDA vs Sulfa allergy) & missing fields (Priya Sharma missing DOB/Allergies/Surgeries), generates initial summaries, and runs a real baseline evaluation benchmark.

### 2. Frontend (Next.js)

```powershell
cd frontend
Copy-Item .env.example .env.local   # Optional: override backend URL
npm install
npm run dev
```

Open: `http://localhost:3000` (opens directly into the MediTrace AI dashboard).

### 3. Run Backend Tests

```powershell
cd backend
python -m pytest -v
```
