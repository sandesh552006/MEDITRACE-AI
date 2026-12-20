from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import MissingInformation, Patient
from ..schemas import MissingInfoOut, StatusUpdateRequest
from ..services.audit_service import log_audit_event

router = APIRouter(prefix="/api/missing-info", tags=["Missing Information"])


@router.get("", response_model=list[MissingInfoOut])
def list_missing_info(
    patient_id: str | None = Query(None),
    filter_by: str = Query("all"),  # all, critical, incomplete, resolved
    db: Session = Depends(get_db),
):
    q = db.query(MissingInformation)
    if patient_id:
        q = q.filter(MissingInformation.patient_id == patient_id)
    if filter_by == "critical":
        q = q.filter(MissingInformation.severity == "critical", MissingInformation.status != "resolved")
    elif filter_by == "incomplete":
        q = q.filter(MissingInformation.severity == "incomplete", MissingInformation.status != "resolved")
    elif filter_by == "resolved":
        q = q.filter(MissingInformation.status == "resolved")

    items = q.order_by(MissingInformation.created_at.desc()).all()
    p_map = {p.id: p for p in db.query(Patient).all()}
    return [
        MissingInfoOut(
            id=m.id,
            patient_id=m.patient_id,
            patient_name=p_map[m.patient_id].full_name if m.patient_id in p_map else None,
            patient_mrn=p_map[m.patient_id].mrn if m.patient_id in p_map else None,
            document_id=m.document_id,
            missing_field=m.missing_field,
            description=m.description,
            related_document=m.related_document,
            severity=m.severity,
            status=m.status,
            resolution_note=m.resolution_note,
            created_at=m.created_at,
            resolved_at=m.resolved_at,
        )
        for m in items
    ]


@router.patch("/{item_id}", response_model=MissingInfoOut)
def update_missing_item(item_id: str, payload: StatusUpdateRequest, db: Session = Depends(get_db)):
    item = db.query(MissingInformation).filter(MissingInformation.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Missing information alert not found.")
    if payload.status not in {"open", "reviewed", "resolved"}:
        raise HTTPException(status_code=400, detail="Status must be open, reviewed, or resolved.")
    item.status = payload.status
    if payload.resolution_note is not None:
        item.resolution_note = payload.resolution_note
    if payload.status == "resolved":
        item.resolved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(item)

    log_audit_event(
        db,
        "MISSING_INFO_REVIEWED",
        patient_id=item.patient_id,
        resource_type="missing_information",
        resource_id=item.id,
        metadata={"field": item.missing_field, "status": item.status},
    )
    p = db.query(Patient).filter(Patient.id == item.patient_id).first()
    return MissingInfoOut(
        id=item.id,
        patient_id=item.patient_id,
        patient_name=p.full_name if p else None,
        patient_mrn=p.mrn if p else None,
        document_id=item.document_id,
        missing_field=item.missing_field,
        description=item.description,
        related_document=item.related_document,
        severity=item.severity,
        status=item.status,
        resolution_note=item.resolution_note,
        created_at=item.created_at,
        resolved_at=item.resolved_at,
    )
