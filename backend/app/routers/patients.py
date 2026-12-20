from __future__ import annotations

import uuid
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    Allergy,
    ClinicalSummary,
    ConflictingInformation,
    Document,
    MedicalEvent,
    Medication,
    MissingInformation,
    Patient,
    Problem,
)
from ..schemas import PatientCreate, PatientOut, PatientUpdate
from ..services.audit_service import log_audit_event
from ..services.extraction_service import recompute_missing_information
from ..services.summary_service import calculate_age

router = APIRouter(prefix="/api/patients", tags=["Patients"])


def _serialize_patient(db: Session, p: Patient) -> PatientOut:
    doc_count = db.query(Document).filter(Document.patient_id == p.id).count()
    sum_count = db.query(ClinicalSummary).filter(ClinicalSummary.patient_id == p.id).count()
    miss_count = db.query(MissingInformation).filter(MissingInformation.patient_id == p.id, MissingInformation.status != "resolved").count()
    conf_count = db.query(ConflictingInformation).filter(ConflictingInformation.patient_id == p.id, ConflictingInformation.status != "resolved").count()
    return PatientOut(
        id=p.id,
        mrn=p.mrn,
        full_name=p.full_name,
        date_of_birth=p.date_of_birth,
        gender=p.gender,
        contact_phone=p.contact_phone,
        contact_email=p.contact_email,
        address=p.address,
        medical_history=p.medical_history,
        allergies_text=p.allergies_text,
        current_medications_text=p.current_medications_text,
        previous_surgeries=p.previous_surgeries,
        family_history=p.family_history,
        notes=p.notes,
        status=p.status,
        age=calculate_age(p.date_of_birth),
        document_count=doc_count,
        summary_count=sum_count,
        open_missing_count=miss_count,
        open_conflict_count=conf_count,
        is_synthetic=p.is_synthetic,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


@router.get("", response_model=list[PatientOut])
def list_patients(
    search: str | None = Query(None),
    status: str | None = Query(None),
    sort_by: str = Query("updated_at"),
    sort_dir: str = Query("desc"),
    db: Session = Depends(get_db),
):
    q = db.query(Patient)
    if search and search.strip():
        like = f"%{search.strip()}%"
        q = q.filter(
            (Patient.full_name.ilike(like))
            | (Patient.mrn.ilike(like))
            | (Patient.medical_history.ilike(like))
        )
    if status and status != "all":
        q = q.filter(Patient.status == status)

    sort_col = {
        "full_name": Patient.full_name,
        "mrn": Patient.mrn,
        "created_at": Patient.created_at,
        "updated_at": Patient.updated_at,
        "status": Patient.status,
    }.get(sort_by, Patient.updated_at)

    q = q.order_by(sort_col.asc() if sort_dir == "asc" else sort_col.desc())
    patients = q.all()
    return [_serialize_patient(db, p) for p in patients]


@router.post("", response_model=PatientOut, status_code=201)
def create_patient(payload: PatientCreate, db: Session = Depends(get_db)):
    mrn = payload.mrn.strip() if payload.mrn and payload.mrn.strip() else f"MT-2026-{uuid.uuid4().hex[:4].upper()}"
    if db.query(Patient).filter(Patient.mrn == mrn).first():
        raise HTTPException(status_code=409, detail=f"Patient with MRN '{mrn}' already exists.")

    data = payload.model_dump(exclude={"mrn"})
    patient = Patient(**data, mrn=mrn, is_synthetic=True)
    db.add(patient)
    db.commit()
    db.refresh(patient)

    recompute_missing_information(db, patient)
    log_audit_event(
        db,
        "PATIENT_CREATED",
        patient_id=patient.id,
        resource_type="patient",
        resource_id=patient.id,
        metadata={"mrn": patient.mrn, "full_name": patient.full_name},
    )
    return _serialize_patient(db, patient)


@router.get("/{patient_id}", response_model=PatientOut)
def get_patient(patient_id: str, db: Session = Depends(get_db)):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    return _serialize_patient(db, patient)


@router.get("/{patient_id}/bundle")
def get_patient_bundle(patient_id: str, db: Session = Depends(get_db)):
    """Return patient-isolated profile bundle for tabbed patient detail view."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    allergies = db.query(Allergy).filter(Allergy.patient_id == patient.id).all()
    missing = db.query(MissingInformation).filter(MissingInformation.patient_id == patient.id).order_by(MissingInformation.created_at.desc()).all()
    conflicts = db.query(ConflictingInformation).filter(ConflictingInformation.patient_id == patient.id).order_by(ConflictingInformation.created_at.desc()).all()
    return {
        "patient": _serialize_patient(db, patient),
        "allergies": [
            {
                "id": a.id,
                "substance": a.substance,
                "reaction": a.reaction,
                "severity": a.severity,
                "status": a.status,
                "source_filename": a.source_filename,
                "source_page": a.source_page,
                "source_excerpt": a.source_excerpt,
            }
            for a in allergies
        ],
        "missing_information": [
            {
                "id": m.id,
                "missing_field": m.missing_field,
                "description": m.description,
                "severity": m.severity,
                "status": m.status,
                "related_document": m.related_document,
            }
            for m in missing
        ],
        "conflicts": [
            {
                "id": c.id,
                "field_name": c.field_name,
                "category": c.category,
                "first_value": c.first_value,
                "first_source": c.first_source,
                "first_page": c.first_page,
                "second_value": c.second_value,
                "second_source": c.second_source,
                "second_page": c.second_page,
                "severity": c.severity,
                "status": c.status,
            }
            for c in conflicts
        ],
        "counts": {
            "documents": db.query(Document).filter(Document.patient_id == patient.id).count(),
            "summaries": db.query(ClinicalSummary).filter(ClinicalSummary.patient_id == patient.id).count(),
            "events": db.query(MedicalEvent).filter(MedicalEvent.patient_id == patient.id).count(),
            "problems": db.query(Problem).filter(Problem.patient_id == patient.id).count(),
            "medications": db.query(Medication).filter(Medication.patient_id == patient.id).count(),
        },
    }


@router.put("/{patient_id}", response_model=PatientOut)
def update_patient(patient_id: str, payload: PatientUpdate, db: Session = Depends(get_db)):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(patient, k, v)
    db.commit()
    db.refresh(patient)

    recompute_missing_information(db, patient)
    log_audit_event(
        db,
        "PATIENT_UPDATED",
        patient_id=patient.id,
        resource_type="patient",
        resource_id=patient.id,
        metadata={"updated_fields": list(updates.keys())},
    )
    return _serialize_patient(db, patient)


@router.delete("/{patient_id}")
def delete_patient(patient_id: str, db: Session = Depends(get_db)):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    mrn = patient.mrn
    name = patient.full_name
    db.delete(patient)
    db.commit()
    log_audit_event(
        db,
        "PATIENT_DELETED",
        patient_id=None,
        resource_type="patient",
        resource_id=patient_id,
        metadata={"mrn": mrn, "full_name": name},
    )
    return {"deleted": True, "id": patient_id}
