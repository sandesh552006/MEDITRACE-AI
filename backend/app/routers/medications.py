from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Allergy, Medication, Patient
from ..schemas import AllergyOut, MedicationOut, MedicationUpdateRequest
from ..services.audit_service import log_audit_event
from ..services.conflict_service import recompute_conflicts
from ..services.extraction_service import recompute_missing_information

router = APIRouter(prefix="/api/medications", tags=["Medications"])


@router.get("", response_model=list[MedicationOut])
def list_medications(
    patient_id: str | None = Query(None),
    status: str | None = Query(None),
    conflicts_only: bool = Query(False),
    search: str | None = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(Medication)
    if patient_id:
        q = q.filter(Medication.patient_id == patient_id)
    if status and status != "all":
        q = q.filter(Medication.status == status)
    if conflicts_only:
        q = q.filter(Medication.has_conflict.is_(True))
    if search and search.strip():
        q = q.filter(Medication.name.ilike(f"%{search.strip()}%"))

    items = q.order_by(Medication.has_conflict.desc(), Medication.name.asc()).all()
    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return [
        MedicationOut(
            id=m.id,
            patient_id=m.patient_id,
            patient_name=p_map.get(m.patient_id),
            document_id=m.document_id,
            name=m.name,
            dosage=m.dosage,
            frequency=m.frequency,
            route=m.route,
            start_date=m.start_date,
            end_date=m.end_date,
            status=m.status,
            source_filename=m.source_filename,
            source_page=m.source_page,
            source_excerpt=m.source_excerpt,
            has_conflict=m.has_conflict,
            missing_fields_json=m.missing_fields_json or [],
            verification_status=m.verification_status,
            created_at=m.created_at,
        )
        for m in items
    ]


@router.get("/allergies", response_model=list[AllergyOut])
def list_allergies(patient_id: str | None = Query(None), db: Session = Depends(get_db)):
    q = db.query(Allergy)
    if patient_id:
        q = q.filter(Allergy.patient_id == patient_id)
    return q.order_by(Allergy.created_at.desc()).all()


@router.patch("/{medication_id}", response_model=MedicationOut)
def update_medication(medication_id: str, payload: MedicationUpdateRequest, db: Session = Depends(get_db)):
    m = db.query(Medication).filter(Medication.id == medication_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Medication entry not found.")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(m, k, v)
    missing = []
    if not m.dosage:
        missing.append("dosage")
    if not m.frequency:
        missing.append("frequency")
    m.missing_fields_json = missing
    db.commit()
    db.refresh(m)

    patient = db.query(Patient).filter(Patient.id == m.patient_id).first()
    if patient:
        recompute_conflicts(db, patient)
        recompute_missing_information(db, patient)
        db.refresh(m)

    log_audit_event(
        db,
        "MEDICATION_REVIEWED",
        patient_id=m.patient_id,
        resource_type="medication",
        resource_id=m.id,
        metadata={"name": m.name, "updated_fields": list(updates.keys())},
    )
    return MedicationOut(
        id=m.id,
        patient_id=m.patient_id,
        patient_name=patient.full_name if patient else None,
        document_id=m.document_id,
        name=m.name,
        dosage=m.dosage,
        frequency=m.frequency,
        route=m.route,
        start_date=m.start_date,
        end_date=m.end_date,
        status=m.status,
        source_filename=m.source_filename,
        source_page=m.source_page,
        source_excerpt=m.source_excerpt,
        has_conflict=m.has_conflict,
        missing_fields_json=m.missing_fields_json or [],
        verification_status=m.verification_status,
        created_at=m.created_at,
    )
