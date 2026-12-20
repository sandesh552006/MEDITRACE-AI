from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import ClinicalSummary, Patient, SummaryVersion
from ..schemas import SummaryGenerateRequest, SummaryOut, SummaryUpdateRequest
from ..services.audit_service import log_audit_event
from ..services.pdf_export import build_summary_pdf
from ..services.summary_service import generate_clinical_summary

router = APIRouter(prefix="/api/summaries", tags=["Clinical Summaries"])


def _to_out(s: ClinicalSummary, p_map: dict[str, str]) -> SummaryOut:
    return SummaryOut(
        id=s.id,
        patient_id=s.patient_id,
        patient_name=p_map.get(s.patient_id),
        title=s.title,
        format_type=s.format_type,
        generation_mode=s.generation_mode,
        status=s.status,
        current_version=s.current_version,
        sections_json=s.sections_json or {},
        sources_json=s.sources_json or [],
        missing_fields_json=s.missing_fields_json or [],
        model_name=s.model_name,
        reviewed_by=s.reviewed_by,
        reviewed_at=s.reviewed_at,
        created_at=s.created_at,
        updated_at=s.updated_at,
        versions=s.versions or [],
    )


@router.get("", response_model=list[SummaryOut])
def list_summaries(
    patient_id: str | None = Query(None),
    status: str | None = Query(None),
    format_type: str | None = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(ClinicalSummary)
    if patient_id:
        q = q.filter(ClinicalSummary.patient_id == patient_id)
    if status and status != "all":
        q = q.filter(ClinicalSummary.status == status)
    if format_type and format_type != "all":
        q = q.filter(ClinicalSummary.format_type == format_type)
    items = q.order_by(ClinicalSummary.updated_at.desc()).all()
    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return [_to_out(s, p_map) for s in items]


@router.post("/generate", response_model=SummaryOut, status_code=201)
def create_summary(payload: SummaryGenerateRequest, db: Session = Depends(get_db)):
    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    summary = generate_clinical_summary(
        db,
        patient,
        format_type=payload.format_type,
        title=payload.title,
        use_llm=payload.use_llm,
    )
    log_audit_event(
        db,
        "SUMMARY_GENERATED",
        patient_id=patient.id,
        resource_type="summary",
        resource_id=summary.id,
        metadata={"format_type": summary.format_type, "generation_mode": summary.generation_mode},
    )
    return _to_out(summary, {patient.id: patient.full_name})


@router.get("/{summary_id}", response_model=SummaryOut)
def get_summary(summary_id: str, db: Session = Depends(get_db)):
    s = db.query(ClinicalSummary).filter(ClinicalSummary.id == summary_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Clinical summary not found.")
    p = db.query(Patient).filter(Patient.id == s.patient_id).first()
    return _to_out(s, {p.id: p.full_name} if p else {})


@router.put("/{summary_id}", response_model=SummaryOut)
def update_summary(summary_id: str, payload: SummaryUpdateRequest, db: Session = Depends(get_db)):
    s = db.query(ClinicalSummary).filter(ClinicalSummary.id == summary_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Clinical summary not found.")
    settings = get_settings()
    if payload.title:
        s.title = payload.title
    s.sections_json = payload.sections_json
    s.current_version = (s.current_version or 1) + 1
    s.status = "reviewed"
    s.reviewed_by = settings.demo_actor
    s.reviewed_at = datetime.now(timezone.utc)
    db.add(SummaryVersion(
        summary_id=s.id,
        version_number=s.current_version,
        sections_json=payload.sections_json,
        change_note=payload.change_note or "Clinician edit",
        created_by=settings.demo_actor,
    ))
    db.commit()
    db.refresh(s)

    log_audit_event(
        db,
        "SUMMARY_EDITED",
        patient_id=s.patient_id,
        resource_type="summary",
        resource_id=s.id,
        metadata={"version": s.current_version, "change_note": payload.change_note},
    )
    p = db.query(Patient).filter(Patient.id == s.patient_id).first()
    return _to_out(s, {p.id: p.full_name} if p else {})


@router.post("/{summary_id}/approve", response_model=SummaryOut)
def approve_summary(summary_id: str, db: Session = Depends(get_db)):
    s = db.query(ClinicalSummary).filter(ClinicalSummary.id == summary_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Clinical summary not found.")
    settings = get_settings()
    s.status = "approved"
    s.reviewed_by = settings.demo_actor
    s.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(s)

    log_audit_event(
        db,
        "SUMMARY_APPROVED",
        patient_id=s.patient_id,
        resource_type="summary",
        resource_id=s.id,
        metadata={"version": s.current_version},
    )
    p = db.query(Patient).filter(Patient.id == s.patient_id).first()
    return _to_out(s, {p.id: p.full_name} if p else {})


@router.get("/{summary_id}/export-pdf")
def export_summary_pdf(summary_id: str, db: Session = Depends(get_db)):
    s = db.query(ClinicalSummary).filter(ClinicalSummary.id == summary_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Clinical summary not found.")
    patient = db.query(Patient).filter(Patient.id == s.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Associated patient not found.")

    pdf_bytes = build_summary_pdf(s, patient)
    safe_name = f"MediTrace_Summary_{patient.mrn}_v{s.current_version}.pdf"
    log_audit_event(
        db,
        "SUMMARY_EXPORTED_PDF",
        patient_id=patient.id,
        resource_type="summary",
        resource_id=s.id,
        metadata={"filename": safe_name},
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )
