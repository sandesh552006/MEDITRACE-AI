from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import ClinicalSummary, Document, Patient

router = APIRouter(prefix="/api/search", tags=["Global Search"])


@router.get("")
def global_search(q: str = Query(..., min_length=1), db: Session = Depends(get_db)):
    term = q.strip()
    like = f"%{term}%"

    patients = (
        db.query(Patient)
        .filter((Patient.full_name.ilike(like)) | (Patient.mrn.ilike(like)) | (Patient.medical_history.ilike(like)))
        .limit(8)
        .all()
    )
    documents = (
        db.query(Document)
        .filter((Document.filename.ilike(like)) | (Document.document_type.ilike(like)) | (Document.extracted_text.ilike(like)))
        .limit(8)
        .all()
    )
    summaries = (
        db.query(ClinicalSummary)
        .filter(ClinicalSummary.title.ilike(like))
        .limit(6)
        .all()
    )

    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return {
        "query": term,
        "patients": [
            {"id": p.id, "mrn": p.mrn, "full_name": p.full_name, "status": p.status}
            for p in patients
        ],
        "documents": [
            {
                "id": d.id,
                "patient_id": d.patient_id,
                "patient_name": p_map.get(d.patient_id),
                "filename": d.filename,
                "document_type": d.document_type,
            }
            for d in documents
        ],
        "summaries": [
            {
                "id": s.id,
                "patient_id": s.patient_id,
                "patient_name": p_map.get(s.patient_id),
                "title": s.title,
                "status": s.status,
            }
            for s in summaries
        ],
    }
