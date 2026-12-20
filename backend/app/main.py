from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .database import SessionLocal, init_db
from .routers import (
    audit_logs,
    chat,
    conflicts,
    dashboard,
    documents,
    evaluation,
    medications,
    missing_info,
    patients,
    problems,
    search,
    settings as settings_router,
    summaries,
    timeline,
)
from .services.seed_service import seed_demo_data_if_empty

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("meditrace")


@asynccontextmanager
async def lifespan(app: FastAPI):
    cfg = get_settings()
    cfg.ensure_dirs()
    init_db()
    db = SessionLocal()
    try:
        res = seed_demo_data_if_empty(db)
        logger.info("MediTrace AI startup ready. Seed status: %s", res)
    finally:
        db.close()
    yield


cfg = get_settings()

app = FastAPI(
    title="MediTrace AI API",
    description="Intelligent Clinical Documentation & Patient-Summary Copilot (Synthetic Development/Demo Workspace)",
    version=cfg.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cfg.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Check backend logs for details."},
    )


@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "service": "MediTrace AI Backend",
        "version": cfg.app_version,
        "environment": cfg.environment,
    }


app.include_router(dashboard.router)
app.include_router(patients.router)
app.include_router(documents.router)
app.include_router(summaries.router)
app.include_router(timeline.router)
app.include_router(problems.router)
app.include_router(medications.router)
app.include_router(chat.router)
app.include_router(missing_info.router)
app.include_router(conflicts.router)
app.include_router(evaluation.router)
app.include_router(audit_logs.router)
app.include_router(settings_router.router)
app.include_router(search.router)
