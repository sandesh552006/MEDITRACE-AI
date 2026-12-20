from __future__ import annotations

from typing import Any, Optional
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AuditLog


def log_audit_event(
    db: Session,
    action: str,
    *,
    patient_id: Optional[str] = None,
    resource_type: Optional[str] = None,
    resource_id: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
    actor: Optional[str] = None,
) -> AuditLog:
    """Append an immutable audit trail entry."""
    settings = get_settings()
    entry = AuditLog(
        action=action,
        actor=actor or settings.demo_actor,
        patient_id=patient_id,
        resource_type=resource_type,
        resource_id=resource_id,
        metadata_json=metadata or {},
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry
