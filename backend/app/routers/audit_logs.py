from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AuditLog
from ..schemas import AuditLogOut

router = APIRouter(prefix="/api/audit-logs", tags=["Audit Logs"])


@router.get("", response_model=list[AuditLogOut])
def list_audit_logs(
    action: str | None = Query(None),
    patient_id: str | None = Query(None),
    limit: int = Query(150, ge=1, le=500),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if action and action != "all":
        q = q.filter(AuditLog.action == action)
    if patient_id:
        q = q.filter(AuditLog.patient_id == patient_id)
    return q.order_by(AuditLog.created_at.desc()).limit(limit).all()
