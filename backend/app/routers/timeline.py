from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import MedicalEvent, Patient
from ..schemas import EventVerifyRequest, MedicalEventOut

router = APIRouter(prefix="/api/timeline", tags=["Patient Timeline"])


@router.get("", response_model=list[MedicalEventOut])
def list_events(
    patient_id: str | None = Query(None),
    event_type: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    sort_dir: str = Query("desc"),
    db: Session = Depends(get_db),
):
    q = db.query(MedicalEvent)
    if patient_id:
        q = q.filter(MedicalEvent.patient_id == patient_id)
    if event_type and event_type != "all":
        q = q.filter(MedicalEvent.event_type == event_type)
    if date_from:
        q = q.filter(MedicalEvent.event_date >= date_from)
    if date_to:
        q = q.filter(MedicalEvent.event_date <= date_to)

    if sort_dir == "asc":
        q = q.order_by(MedicalEvent.event_date.asc().nullslast(), MedicalEvent.created_at.asc())
    else:
        q = q.order_by(MedicalEvent.event_date.desc().nullslast(), MedicalEvent.created_at.desc())

    items = q.all()
    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return [
        MedicalEventOut(
            id=e.id,
            patient_id=e.patient_id,
            patient_name=p_map.get(e.patient_id),
            document_id=e.document_id,
            event_date=e.event_date,
            date_raw=e.date_raw,
            event_type=e.event_type,
            title=e.title,
            description=e.description,
            source_filename=e.source_filename,
            source_page=e.source_page,
            source_excerpt=e.source_excerpt,
            verification_status=e.verification_status,
            date_conflict=e.date_conflict,
            created_at=e.created_at,
        )
        for e in items
    ]


@router.patch("/{event_id}/verify", response_model=MedicalEventOut)
def verify_event(event_id: str, payload: EventVerifyRequest, db: Session = Depends(get_db)):
    ev = db.query(MedicalEvent).filter(MedicalEvent.id == event_id).first()
    if not ev:
        raise HTTPException(status_code=404, detail="Timeline event not found.")
    ev.verification_status = payload.verification_status
    db.commit()
    db.refresh(ev)
    p = db.query(Patient).filter(Patient.id == ev.patient_id).first()
    return MedicalEventOut(
        id=ev.id,
        patient_id=ev.patient_id,
        patient_name=p.full_name if p else None,
        document_id=ev.document_id,
        event_date=ev.event_date,
        date_raw=ev.date_raw,
        event_type=ev.event_type,
        title=ev.title,
        description=ev.description,
        source_filename=ev.source_filename,
        source_page=ev.source_page,
        source_excerpt=ev.source_excerpt,
        verification_status=ev.verification_status,
        date_conflict=ev.date_conflict,
        created_at=ev.created_at,
    )
