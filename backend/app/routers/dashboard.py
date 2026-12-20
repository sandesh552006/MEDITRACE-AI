from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    ClinicalSummary,
    ConflictingInformation,
    Document,
    EvaluationResult,
    MissingInformation,
    Patient,
)
from ..services.llm_service import get_llm_status
from ..services.summary_service import calculate_age
from ..services.vector_store import get_retrieval_backend_name

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/overview")
def get_dashboard_overview(db: Session = Depends(get_db)):
    patients = db.query(Patient).order_by(Patient.updated_at.desc()).all()
    documents = db.query(Document).order_by(Document.uploaded_at.desc()).all()
    summaries = db.query(ClinicalSummary).order_by(ClinicalSummary.updated_at.desc()).all()
    missing_open = (
        db.query(MissingInformation)
        .filter(MissingInformation.status != "resolved")
        .order_by(MissingInformation.created_at.desc())
        .all()
    )
    conflicts_open = (
        db.query(ConflictingInformation)
        .filter(ConflictingInformation.status != "resolved")
        .order_by(ConflictingInformation.created_at.desc())
        .all()
    )
    latest_eval = db.query(EvaluationResult).order_by(EvaluationResult.created_at.desc()).first()

    patient_map = {p.id: p for p in patients}
    doc_counts: dict[str, int] = defaultdict(int)
    for d in documents:
        doc_counts[d.patient_id] += 1

    processed_docs = sum(1 for d in documents if d.processing_status == "processed")
    pending_reviews = (
        sum(1 for s in summaries if s.status == "draft")
        + len(missing_open)
        + len(conflicts_open)
    )

    # Build genuine document-type distribution and timeline activity from actual DB rows
    type_counts: dict[str, int] = defaultdict(int)
    for d in documents:
        type_counts[d.document_type] += 1
    doc_type_breakdown = [{"name": k, "count": v} for k, v in sorted(type_counts.items(), key=lambda x: -x[1])]

    # Monthly activity computed strictly from actual timestamps (Jan–Mar / last 6 months)
    activity_buckets: dict[str, dict[str, int | str]] = {}
    now = datetime.now(timezone.utc)
    for i in range(5, -1, -1):
        dt = now - timedelta(days=30 * i)
        key = dt.strftime("%Y-%m")
        activity_buckets[key] = {
            "month": dt.strftime("%b %Y"),
            "documents": 0,
            "summaries": 0,
            "patients": 0,
        }
    for d in documents:
        k = (d.document_date or d.uploaded_at.strftime("%Y-%m-%d"))[:7]
        if k in activity_buckets:
            activity_buckets[k]["documents"] = int(activity_buckets[k]["documents"]) + 1
    for s in summaries:
        k = s.created_at.strftime("%Y-%m")
        if k in activity_buckets:
            activity_buckets[k]["summaries"] = int(activity_buckets[k]["summaries"]) + 1
    for p in patients:
        k = p.created_at.strftime("%Y-%m")
        if k in activity_buckets:
            activity_buckets[k]["patients"] = int(activity_buckets[k]["patients"]) + 1

    recent_patients = [
        {
            "id": p.id,
            "mrn": p.mrn,
            "full_name": p.full_name,
            "age": calculate_age(p.date_of_birth),
            "gender": p.gender,
            "status": p.status,
            "document_count": doc_counts[p.id],
            "updated_at": p.updated_at.isoformat(),
            "is_synthetic": p.is_synthetic,
        }
        for p in patients[:8]
    ]

    recent_documents = [
        {
            "id": d.id,
            "patient_id": d.patient_id,
            "patient_mrn": patient_map[d.patient_id].mrn if d.patient_id in patient_map else "",
            "filename": d.filename,
            "document_type": d.document_type,
            "processing_status": d.processing_status,
            "uploaded_at": d.uploaded_at.isoformat(),
            "document_date": d.document_date,
        }
        for d in documents[:6]
    ]

    missing_alerts = [
        {
            "id": m.id,
            "patient_id": m.patient_id,
            "patient_name": patient_map[m.patient_id].full_name if m.patient_id in patient_map else "Unknown",
            "patient_mrn": patient_map[m.patient_id].mrn if m.patient_id in patient_map else "",
            "missing_field": m.missing_field,
            "description": m.description,
            "severity": m.severity,
            "related_document": m.related_document,
            "status": m.status,
        }
        for m in sorted(missing_open, key=lambda x: 0 if x.severity == "critical" else 1)[:6]
    ]

    ai_performance = None
    if latest_eval:
        ai_performance = {
            "id": latest_eval.id,
            "run_label": latest_eval.run_label,
            "dataset_size": latest_eval.dataset_size,
            "grounded_answer_rate": latest_eval.grounded_answer_rate,
            "extraction_accuracy": latest_eval.extraction_accuracy,
            "citation_accuracy": latest_eval.citation_accuracy,
            "unsupported_claim_rate": latest_eval.unsupported_claim_rate,
            "hallucination_rate": latest_eval.hallucination_rate,
            "avg_latency_ms": latest_eval.avg_latency_ms,
            "missing_info_accuracy": latest_eval.missing_info_accuracy,
            "created_at": latest_eval.created_at.isoformat(),
        }

    return {
        "metrics": {
            "total_patients": len(patients),
            "documents_processed": processed_docs,
            "total_documents": len(documents),
            "summaries_generated": len(summaries),
            "approved_summaries": sum(1 for s in summaries if s.status == "approved"),
            "pending_reviews": pending_reviews,
            "open_missing_alerts": len(missing_open),
            "open_conflicts": len(conflicts_open),
        },
        "recent_patients": recent_patients,
        "recent_documents": recent_documents,
        "missing_alerts": missing_alerts,
        "activity_series": list(activity_buckets.values()),
        "document_type_breakdown": doc_type_breakdown,
        "ai_performance": ai_performance,
        "system_status": {
            "llm": get_llm_status(),
            "retrieval_backend": get_retrieval_backend_name(),
            "synthetic_demo_workspace": True,
        },
    }
