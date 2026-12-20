from __future__ import annotations

import re
from collections import defaultdict
from sqlalchemy.orm import Session

from ..models import Allergy, ConflictingInformation, Document, Medication, Patient


def _norm_dose(dose: str | None) -> str:
    if not dose:
        return ""
    return re.sub(r"\s+", "", dose.lower())


def recompute_conflicts(db: Session, patient: Patient) -> int:
    """Detect contradictory clinical data across a patient's documents without overwriting originals."""
    existing_resolved = {
        (c.field_name.lower(), c.first_value.lower(), c.second_value.lower())
        for c in db.query(ConflictingInformation)
        .filter(
            ConflictingInformation.patient_id == patient.id,
            ConflictingInformation.status == "resolved",
        )
        .all()
    }
    db.query(ConflictingInformation).filter(
        ConflictingInformation.patient_id == patient.id,
        ConflictingInformation.status != "resolved",
    ).delete()
    db.flush()

    # Reset medication conflict flags
    meds = db.query(Medication).filter(Medication.patient_id == patient.id).all()
    for m in meds:
        m.has_conflict = False

    created = 0

    def _add_conflict(**kwargs) -> None:
        nonlocal created
        sig = (kwargs["field_name"].lower(), kwargs["first_value"].lower(), kwargs["second_value"].lower())
        rev_sig = (kwargs["field_name"].lower(), kwargs["second_value"].lower(), kwargs["first_value"].lower())
        if sig in existing_resolved or rev_sig in existing_resolved:
            return
        db.add(ConflictingInformation(patient_id=patient.id, **kwargs))
        created += 1

    # 1. Medication dosage inconsistencies across documents
    by_med: dict[str, list[Medication]] = defaultdict(list)
    for m in meds:
        by_med[m.name.lower()].append(m)

    for med_name, entries in by_med.items():
        with_dose = [e for e in entries if e.dosage]
        distinct_doses: dict[str, Medication] = {}
        for e in with_dose:
            nd = _norm_dose(e.dosage)
            if nd and nd not in distinct_doses:
                distinct_doses[nd] = e
        if len(distinct_doses) >= 2:
            pair = list(distinct_doses.values())
            first, second = pair[0], pair[1]
            # Only flag if from different docs/pages or different excerpt values
            if first.source_filename != second.source_filename or first.source_page != second.source_page or _norm_dose(first.dosage) != _norm_dose(second.dosage):
                for e in entries:
                    e.has_conflict = True
                _add_conflict(
                    field_name=f"{first.name} Dosage",
                    category="Medication Dosage",
                    first_value=f"{first.dosage} {first.frequency or ''}".strip(),
                    first_source=first.source_filename or "Unknown document",
                    first_page=first.source_page,
                    first_date=first.start_date,
                    second_value=f"{second.dosage} {second.frequency or ''}".strip(),
                    second_source=second.source_filename or "Unknown document",
                    second_page=second.source_page,
                    second_date=second.start_date,
                    severity="high",
                    status="open",
                )

    # 2. Allergy contradictions (NKDA vs documented allergy)
    allergies = db.query(Allergy).filter(Allergy.patient_id == patient.id).all()
    nkda_entries = [a for a in allergies if a.status == "nkda_documented"]
    pos_entries = [a for a in allergies if a.status == "documented"]
    if nkda_entries and pos_entries:
        first = nkda_entries[0]
        second = pos_entries[0]
        _add_conflict(
            field_name="Allergy Status",
            category="Allergy",
            first_value=first.substance,
            first_source=first.source_filename or "Unknown document",
            first_page=first.source_page,
            first_date=None,
            second_value=f"{second.substance}" + (f" ({second.reaction})" if second.reaction else ""),
            second_source=second.source_filename or "Unknown document",
            second_page=second.source_page,
            second_date=None,
            severity="high",
            status="open",
        )

    # 3. Date of Birth discrepancy between patient record and uploaded documents
    if patient.date_of_birth:
        docs = db.query(Document).filter(Document.patient_id == patient.id, Document.processing_status == "processed").all()
        for d in docs:
            text = d.extracted_text or ""
            for m in re.finditer(r"(?:DOB|Date of Birth)\s*[:\-]\s*(\d{4}-\d{2}-\d{2})", text, re.IGNORECASE):
                found_dob = m.group(1)
                if found_dob != patient.date_of_birth:
                    _add_conflict(
                        field_name="Date of Birth",
                        category="Date of Birth",
                        first_value=patient.date_of_birth,
                        first_source="Patient Profile",
                        first_page=None,
                        first_date=None,
                        second_value=found_dob,
                        second_source=d.filename,
                        second_page=1,
                        second_date=d.document_date,
                        severity="high",
                        status="open",
                    )
                    break

    db.commit()
    return created
