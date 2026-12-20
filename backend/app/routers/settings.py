from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import ClinicalSummary, Document, DocumentChunk, Patient
from ..services.document_processor import get_ocr_status
from ..services.llm_service import get_llm_status
from ..services.vector_store import get_retrieval_backend_name

router = APIRouter(prefix="/api/settings", tags=["Settings"])


@router.get("/status")
def get_system_status(db: Session = Depends(get_db)):
    settings = get_settings()
    db_type = "PostgreSQL" if "postgres" in settings.database_url.lower() else "SQLite (PostgreSQL-compatible schema)"
    return {
        "application": {
            "name": "MediTrace AI",
            "tagline": "Every Patient Story. One Intelligent Summary.",
            "version": settings.app_version,
            "environment": settings.environment,
            "demo_actor": settings.demo_actor,
            "authentication_enabled": False,
        },
        "database": {
            "engine": db_type,
            "connected": True,
            "patient_count": db.query(Patient).count(),
            "document_count": db.query(Document).count(),
            "chunk_count": db.query(DocumentChunk).count(),
            "summary_count": db.query(ClinicalSummary).count(),
        },
        "ai": get_llm_status(),
        "retrieval": {
            "backend": get_retrieval_backend_name(),
            "patient_isolation": "Strict patient_id filter enforced on every retrieval query",
        },
        "document_processing": {
            **get_ocr_status(),
            "max_upload_size_mb": settings.max_upload_size_mb,
            "supported_formats": ["PDF", "DOCX", "TXT"],
        },
    }
