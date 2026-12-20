from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Patient, Problem
from ..schemas import ProblemOut, ProblemUpdateRequest
from ..services.audit_service import log_audit_event

router = APIRouter(prefix="/api/problems", tags=["Problem Lists"])


@router.get("", response_model=list[ProblemOut])
def list_problems(
    patient_id: str | None = Query(None),
    category: str | None = Query(None),
    status: str | None = Query(None),
    search: str | None = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(Problem)
    if patient_id:
        q = q.filter(Problem.patient_id == patient_id)
    if category and category != "all":
        q = q.filter(Problem.category == category)
    if status and status != "all":
        q = q.filter(Problem.status == status)
    if search and search.strip():
        q = q.filter(Problem.name.ilike(f"%{search.strip()}%"))

    items = q.order_by(Problem.updated_at.desc()).all()
    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return [
        ProblemOut(
            id=pr.id,
            patient_id=pr.patient_id,
            patient_name=p_map.get(pr.patient_id),
            document_id=pr.document_id,
            name=pr.name,
            category=pr.category,
            status=pr.status,
            first_documented_date=pr.first_documented_date,
            last_documented_date=pr.last_documented_date,
            source_filename=pr.source_filename,
            source_page=pr.source_page,
            source_excerpt=pr.source_excerpt,
            verification_status=pr.verification_status,
            notes=pr.notes,
            created_at=pr.created_at,
            updated_at=pr.updated_at,
        )
        for pr in items
    ]


@router.patch("/{problem_id}", response_model=ProblemOut)
def update_problem(problem_id: str, payload: ProblemUpdateRequest, db: Session = Depends(get_db)):
    pr = db.query(Problem).filter(Problem.id == problem_id).first()
    if not pr:
        raise HTTPException(status_code=404, detail="Problem entry not found.")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(pr, k, v)
    db.commit()
    db.refresh(pr)

    log_audit_event(
        db,
        "PROBLEM_REVIEWED",
        patient_id=pr.patient_id,
        resource_type="problem",
        resource_id=pr.id,
        metadata={"updated_fields": list(updates.keys()), "name": pr.name},
    )
    p = db.query(Patient).filter(Patient.id == pr.patient_id).first()
    return ProblemOut(
        id=pr.id,
        patient_id=pr.patient_id,
        patient_name=p.full_name if p else None,
        document_id=pr.document_id,
        name=pr.name,
        category=pr.category,
        status=pr.status,
        first_documented_date=pr.first_documented_date,
        last_documented_date=pr.last_documented_date,
        source_filename=pr.source_filename,
        source_page=pr.source_page,
        source_excerpt=pr.source_excerpt,
        verification_status=pr.verification_status,
        notes=pr.notes,
        created_at=pr.created_at,
        updated_at=pr.updated_at,
    )
