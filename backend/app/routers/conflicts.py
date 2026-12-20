from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import ConflictingInformation, Patient
from ..schemas import ConflictOut, StatusUpdateRequest
from ..services.audit_service import log_audit_event

router = APIRouter(prefix="/api/conflicts", tags=["Conflict Detection"])


@router.get("", response_model=list[ConflictOut])
def list_conflicts(
    patient_id: str | None = Query(None),
    status: str | None = Query(None),
    category: str | None = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(ConflictingInformation)
    if patient_id:
        q = q.filter(ConflictingInformation.patient_id == patient_id)
    if status and status != "all":
        q = q.filter(ConflictingInformation.status == status)
    if category and category != "all":
        q = q.filter(ConflictingInformation.category == category)

    items = q.order_by(ConflictingInformation.created_at.desc()).all()
    p_map = {p.id: p for p in db.query(Patient).all()}
    return [
        ConflictOut(
            id=c.id,
            patient_id=c.patient_id,
            patient_name=p_map[c.patient_id].full_name if c.patient_id in p_map else None,
            patient_mrn=p_map[c.patient_id].mrn if c.patient_id in p_map else None,
            field_name=c.field_name,
            category=c.category,
            first_value=c.first_value,
            first_source=c.first_source,
            first_page=c.first_page,
            first_date=c.first_date,
            second_value=c.second_value,
            second_source=c.second_source,
            second_page=c.second_page,
            second_date=c.second_date,
            severity=c.severity,
            status=c.status,
            resolution_note=c.resolution_note,
            reviewed_by=c.reviewed_by,
            created_at=c.created_at,
            resolved_at=c.resolved_at,
        )
        for c in items
    ]


@router.patch("/{conflict_id}", response_model=ConflictOut)
def review_conflict(conflict_id: str, payload: StatusUpdateRequest, db: Session = Depends(get_db)):
    c = db.query(ConflictingInformation).filter(ConflictingInformation.id == conflict_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Conflict record not found.")
    if payload.status not in {"open", "under_review", "resolved"}:
        raise HTTPException(status_code=400, detail="Status must be open, under_review, or resolved.")
    settings = get_settings()
    c.status = payload.status
    c.reviewed_by = settings.demo_actor
    if payload.resolution_note is not None:
        c.resolution_note = payload.resolution_note
    if payload.status == "resolved":
        c.resolved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(c)

    log_audit_event(
        db,
        "CONFLICT_REVIEWED",
        patient_id=c.patient_id,
        resource_type="conflict",
        resource_id=c.id,
        metadata={"field_name": c.field_name, "status": c.status, "resolution_note": c.resolution_note},
    )
    p = db.query(Patient).filter(Patient.id == c.patient_id).first()
    return ConflictOut(
        id=c.id,
        patient_id=c.patient_id,
        patient_name=p.full_name if p else None,
        patient_mrn=p.mrn if p else None,
        field_name=c.field_name,
        category=c.category,
        first_value=c.first_value,
        first_source=c.first_source,
        first_page=c.first_page,
        first_date=c.first_date,
        second_value=c.second_value,
        second_source=c.second_source,
        second_page=c.second_page,
        second_date=c.second_date,
        severity=c.severity,
        status=c.status,
        resolution_note=c.resolution_note,
        reviewed_by=c.reviewed_by,
        created_at=c.created_at,
        resolved_at=c.resolved_at,
    )
