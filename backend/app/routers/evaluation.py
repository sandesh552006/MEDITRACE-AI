from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import EvaluationResult
from ..schemas import EvaluationOut
from ..services.audit_service import log_audit_event
from ..services.evaluation_service import run_evaluation_suite

router = APIRouter(prefix="/api/evaluation", tags=["AI Evaluation"])


@router.get("", response_model=list[EvaluationOut])
def list_evaluations(db: Session = Depends(get_db)):
    return db.query(EvaluationResult).order_by(EvaluationResult.created_at.desc()).limit(20).all()


@router.post("/run", response_model=EvaluationOut, status_code=201)
def trigger_evaluation(
    run_label: str = Query("Manual Evaluation Run"),
    db: Session = Depends(get_db),
):
    ev = run_evaluation_suite(db, run_label=run_label)
    log_audit_event(
        db,
        "EVALUATION_RUN",
        resource_type="evaluation",
        resource_id=ev.id,
        metadata={
            "run_label": ev.run_label,
            "dataset_size": ev.dataset_size,
            "grounded_answer_rate": ev.grounded_answer_rate,
            "hallucination_rate": ev.hallucination_rate,
        },
    )
    return ev
