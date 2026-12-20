from __future__ import annotations

import re
from typing import Any, Optional
from sqlalchemy.orm import Session

from ..models import (
    Allergy,
    Document,
    MedicalEvent,
    Medication,
    MissingInformation,
    Patient,
    Problem,
)
from .document_processor import normalize_date_str

# Curated dictionary of common clinical medications for deterministic extraction
KNOWN_MEDICATIONS = [
    "metformin", "lisinopril", "amlodipine", "atorvastatin", "rosuvastatin", "simvastatin",
    "insulin glargine", "insulin lispro", "insulin", "losartan", "valsartan", "enalapril",
    "metoprolol", "carvedilol", "bisoprolol", "furosemide", "hydrochlorothiazide", "spironolactone",
    "aspirin", "clopidogrel", "apixaban", "rivaroxaban", "warfarin", "heparin",
    "omeprazole", "pantoprazole", "esomeprazole", "levothyroxine", "albuterol", "salbutamol",
    "fluticasone", "budesonide", "montelukast", "tiotropium", "prednisone", "dexamethasone",
    "amoxicillin", "azithromycin", "ceftriaxone", "ciprofloxacin", "doxycycline", "vancomycin",
    "piperacillin-tazobactam", "acetaminophen", "paracetamol", "ibuprofen", "naproxen",
    "gabapentin", "pregabalin", "sertraline", "escitalopram", "fluoxetine", "duloxetine",
    "empagliflozin", "dapagliflozin", "semaglutide", "sitagliptin", "glipizide", "glimepiride",
    "diclofenac", "tramadol", "morphine", "oxycodone", "ondansetron", "lorazepam", "alprazolam",
    "donepezil", "vitamin d3", "cholecalciferol", "ferrous sulfate", "folic acid", "cyanocobalamin",
]

# Known medical conditions vs symptoms
KNOWN_CONDITIONS = [
    "type 2 diabetes mellitus", "type 2 diabetes", "type 1 diabetes", "diabetes mellitus",
    "essential hypertension", "hypertension", "hyperlipidemia", "dyslipidemia",
    "coronary artery disease", "atrial fibrillation", "heart failure", "congestive heart failure",
    "chronic kidney disease", "stage 3 ckd", "stage 2 ckd", "asthma", "copd",
    "chronic obstructive pulmonary disease", "community-acquired pneumonia", "pneumonia",
    "hypothyroidism", "hyperthyroidism", "osteoarthritis", "rheumatoid arthritis",
    "gastroesophageal reflux disease", "gerd", "migraine", "major depressive disorder",
    "generalized anxiety disorder", "anemia", "iron deficiency anemia", "sleep apnea",
    "obstructive sleep apnea", "stroke", "ischemic stroke", "deep vein thrombosis",
    "pulmonary embolism", "urinary tract infection", "sepsis", "acute kidney injury",
    "myocardial infarction", "angina", "obesity", "fatty liver disease", "steatosis",
    "diabetic neuropathy", "peripheral neuropathy", "retinopathy",
]

KNOWN_SYMPTOMS = [
    "shortness of breath", "dyspnea", "chest pain", "chest tightness", "palpitations",
    "fatigue", "dizziness", "lightheadedness", "syncope", "productive cough", "cough",
    "fever", "chills", "nausea", "vomiting", "diarrhea", "abdominal pain", "headache",
    "blurred vision", "tingling", "numbness", "peripheral edema", "leg swelling",
    "joint pain", "back pain", "insomnia", "weight loss", "weight gain", "wheezing",
    "sore throat", "polydipsia", "polyuria", "orthopnea",
]

DOSE_PATTERN = re.compile(r"\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|units?|iu|meq|%|tablets?|tabs?)(?:\s*\/\s*\d+(?:\.\d+)?\s*(?:mg|ml))?)\b", re.IGNORECASE)
FREQ_PATTERN = re.compile(
    r"\b(once daily|twice daily|three times daily|four times daily|every \d+ hours?|every morning|every evening|at bedtime|nightly|as needed|prn|q\.?d\.?|b\.?i\.?d\.?|t\.?i\.?d\.?|q\.?i\.?d\.?|q\d+h|qhs|od|bd|tds|weekly|once weekly|monthly)\b",
    re.IGNORECASE,
)
ROUTE_PATTERN = re.compile(r"\b(oral(?:ly)?|po|iv|intravenous|im|intramuscular|subcutaneous|subq|sc|inhaled|inhalation|topical|sublingual|sl|nasal|rectal)\b", re.IGNORECASE)
DATE_PATTERN = re.compile(r"\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b", re.IGNORECASE)


def _extract_medications_from_page(text: str, page_num: int, doc: Document) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen_on_page: set[str] = set()
    lines = text.splitlines()

    med_list_sorted = sorted(KNOWN_MEDICATIONS, key=len, reverse=True)
    for line in lines:
        stripped = line.strip()
        if not stripped or len(stripped) < 4:
            continue
        low = stripped.lower()
        # Avoid false positives on allergy lines
        if re.search(r"allerg(?:y|ies|ic)\s+to|allergy:|anaphylaxis|hives after|rash after", low):
            continue

        for med_name in med_list_sorted:
            if not re.search(rf"\b{re.escape(med_name)}\b", low):
                continue
            # Avoid duplicate shorter substring matches (e.g., 'insulin' when 'insulin glargine' matched)
            if any(med_name in s for s in seen_on_page):
                continue

            dose_m = DOSE_PATTERN.search(stripped)
            freq_m = FREQ_PATTERN.search(stripped)
            route_m = ROUTE_PATTERN.search(stripped)

            # Determine status strictly from wording
            status = "documented"
            if re.search(r"\b(discontinued|stopped|held|completed|former|previously)\b", low):
                status = "discontinued"
            elif re.search(r"\b(start(?:ed)?|continue|current|active|prescribed|take|resume|discharge med)\b", low):
                status = "active"

            missing: list[str] = []
            if not dose_m:
                missing.append("dosage")
            if not freq_m:
                missing.append("frequency")

            results.append({
                "name": med_name.title(),
                "dosage": dose_m.group(1).strip() if dose_m else None,
                "frequency": freq_m.group(1).strip() if freq_m else None,
                "route": route_m.group(1).strip() if route_m else None,
                "start_date": doc.document_date,
                "end_date": None,
                "status": status,
                "source_filename": doc.filename,
                "source_page": page_num,
                "source_excerpt": stripped[:320],
                "missing_fields_json": missing,
            })
            seen_on_page.add(med_name)

    return results


def _extract_problems_from_page(text: str, page_num: int, doc: Document) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    lines = text.splitlines()

    cond_sorted = sorted(KNOWN_CONDITIONS, key=len, reverse=True)
    sym_sorted = sorted(KNOWN_SYMPTOMS, key=len, reverse=True)

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        low = stripped.lower()

        # Skip pure negated lines like "denies chest pain", "no shortness of breath"
        for items, default_cat in ((cond_sorted, "Condition"), (sym_sorted, "Symptom")):
            for term in items:
                if not re.search(rf"\b{re.escape(term)}\b", low):
                    continue
                # Check negation immediately preceding the term
                neg_check = re.search(rf"(?:denies|no history of|negative for|without|no)\s+(?:\w+\s+){{0,2}}{re.escape(term)}", low)
                if neg_check:
                    continue
                if any(term in s or s in term for s in seen_names if term != s and term in s):
                    continue
                canonical = term.title().replace("Ckd", "CKD").replace("Copd", "COPD").replace("Gerd", "GERD")
                if canonical.lower() in seen_names:
                    continue

                # Determine status & category carefully (never promote symptoms or unconfirmed to confirmed diagnosis)
                category = default_cat
                status = "documented"
                if re.search(r"\b(rule out|r/o|suspected|possible|unconfirmed|query|questionable|evaluate for)\b", low):
                    category = "Unconfirmed"
                    status = "unconfirmed"
                elif re.search(r"\b(resolved|prior|former|history of|past medical history|remote)\b", low):
                    if "resolved" in low:
                        status = "resolved"
                    else:
                        status = "historical"
                        if default_cat == "Condition":
                            category = "Historical"
                elif default_cat == "Condition" and re.search(r"\b(active|ongoing|chronic|current|uncontrolled|acute|diagnosed with)\b", low):
                    status = "active"

                results.append({
                    "name": canonical,
                    "category": category,
                    "status": status,
                    "first_documented_date": doc.document_date,
                    "last_documented_date": doc.document_date,
                    "source_filename": doc.filename,
                    "source_page": page_num,
                    "source_excerpt": stripped[:320],
                })
                seen_names.add(canonical.lower())
    return results


def _extract_allergies_from_page(text: str, page_num: int, doc: Document) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        low = stripped.lower()

        if "allerg" in low or "nkda" in low or "no known drug allergies" in low:
            # Check explicit NKDA
            if re.search(r"\b(nkda|no known drug allergies|no known allergies)\b", low):
                results.append({
                    "substance": "No Known Drug Allergies (documented)",
                    "reaction": None,
                    "severity": None,
                    "status": "nkda_documented",
                    "source_filename": doc.filename,
                    "source_page": page_num,
                    "source_excerpt": stripped[:300],
                })
                continue

            # Check unknown / not documented wording
            if re.search(r"\b(unknown|not documented|not assessed|pending|unverified|none documented)\b", low):
                continue

            m = re.search(r"allerg(?:y|ies)\s*[:\-]\s*(.+)", stripped, re.IGNORECASE)
            if m:
                val = m.group(1).strip()
                if not val or val.lower() in {"none", "n/a", "unknown", "tbd"}:
                    continue
                # Extract substance & reaction in parentheses
                parts = re.split(r"[;]", val)
                for part in parts:
                    part = part.strip()
                    if not part:
                        continue
                    react_m = re.search(r"\(([^)]+)\)", part)
                    substance = re.sub(r"\([^)]+\)", "", part).strip(" ,.-")
                    reaction = react_m.group(1).strip() if react_m else None
                    severity = None
                    if re.search(r"\b(anaphylaxis|severe|life-threatening)\b", part, re.IGNORECASE):
                        severity = "severe"
                    elif re.search(r"\b(moderate|hives|swelling|rash)\b", part, re.IGNORECASE):
                        severity = "moderate"
                    elif re.search(r"\b(mild|itch|intolerance)\b", part, re.IGNORECASE):
                        severity = "mild"
                    if substance and len(substance) <= 100:
                        results.append({
                            "substance": substance,
                            "reaction": reaction,
                            "severity": severity,
                            "status": "documented",
                            "source_filename": doc.filename,
                            "source_page": page_num,
                            "source_excerpt": stripped[:300],
                        })
    return results


def _extract_events_from_page(text: str, page_num: int, doc: Document) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    # Map document type to a primary event if document has an explicit date
    doc_type_map = {
        "Consultation Report": "Consultation",
        "Discharge Summary": "Discharge",
        "Laboratory Report": "Lab Report",
        "Prescription": "Medication",
        "Clinical Notes": "Consultation",
    }

    for line in text.splitlines():
        stripped = line.strip()
        if len(stripped) < 12:
            continue
        low = stripped.lower()

        date_m = DATE_PATTERN.search(stripped)
        ev_date = normalize_date_str(date_m.group(1)) if date_m else None
        raw_date = date_m.group(1) if date_m else None

        ev_type: Optional[str] = None
        if re.search(r"\b(admitted|admission|hospitalized|inpatient stay)\b", low):
            ev_type = "Hospitalization"
        elif re.search(r"\b(surgery|appendectomy|cholecystectomy|bypass|angioplasty|stent|arthroplasty|procedure performed)\b", low):
            ev_type = "Surgery"
        elif re.search(r"\b(discharged|discharge date|discharge summary)\b", low):
            ev_type = "Discharge"
        elif re.search(r"\b(follow-?up|scheduled return|re-evaluate)\b", low):
            ev_type = "Follow-up"
        elif re.search(r"\b(diagnosed with|diagnosis:|impression:)\b", low):
            ev_type = "Diagnosis"
        elif re.search(r"\b(lab(?:oratory)?|hba1c|creatinine|hemoglobin|egfr|lipid panel|glucose|troponin|wbc)\b", low) and ev_date:
            ev_type = "Lab Report"
        elif re.search(r"\b(consultation|consult|referred to|visit date|progress note)\b", low) and ev_date:
            ev_type = "Consultation"

        if ev_type and (ev_date or ev_type in {"Surgery", "Hospitalization", "Diagnosis"}):
            title = f"{ev_type}: {stripped[:72].rstrip('.,:')}"
            events.append({
                "event_date": ev_date,
                "date_raw": raw_date,
                "event_type": ev_type,
                "title": title,
                "description": stripped[:360],
                "source_filename": doc.filename,
                "source_page": page_num,
                "source_excerpt": stripped[:360],
            })

    # Always add a document-level milestone when document_date exists and no identical primary event exists
    if doc.document_date and doc.document_type in doc_type_map and page_num == 1:
        primary_type = doc_type_map[doc.document_type]
        events.insert(0, {
            "event_date": doc.document_date,
            "date_raw": doc.document_date,
            "event_type": primary_type,
            "title": f"{doc.document_type} recorded ({doc.filename})",
            "description": text[:280].replace("\n", " ").strip(),
            "source_filename": doc.filename,
            "source_page": 1,
            "source_excerpt": text[:300].strip(),
        })

    return events[:8]


def run_document_extraction(db: Session, doc: Document, patient: Patient) -> dict[str, int]:
    """Extract medications, problems, allergies, and timeline events from a processed document."""
    # Clear previous extractions tied specifically to this document so reprocessing is idempotent
    db.query(Medication).filter(Medication.document_id == doc.id).delete()
    db.query(Problem).filter(Problem.document_id == doc.id).delete()
    db.query(Allergy).filter(Allergy.document_id == doc.id).delete()
    db.query(MedicalEvent).filter(MedicalEvent.document_id == doc.id).delete()
    db.flush()

    pages = doc.pages_json or []
    counts = {"medications": 0, "problems": 0, "allergies": 0, "events": 0}
    seen_event_keys: set[tuple[Optional[str], str, str]] = set()
    seen_prob_keys: set[str] = set()
    seen_allergy_keys: set[str] = set()

    for page_obj in pages:
        page_num = int(page_obj.get("page", 1))
        text = page_obj.get("text") or ""
        if not text.strip():
            continue

        for m_data in _extract_medications_from_page(text, page_num, doc):
            db.add(Medication(patient_id=patient.id, document_id=doc.id, **m_data))
            counts["medications"] += 1

        for p_data in _extract_problems_from_page(text, page_num, doc):
            key = p_data["name"].lower()
            if key in seen_prob_keys:
                continue
            seen_prob_keys.add(key)
            db.add(Problem(patient_id=patient.id, document_id=doc.id, **p_data))
            counts["problems"] += 1

        for a_data in _extract_allergies_from_page(text, page_num, doc):
            key = a_data["substance"].lower()
            if key in seen_allergy_keys:
                continue
            seen_allergy_keys.add(key)
            db.add(Allergy(patient_id=patient.id, document_id=doc.id, **a_data))
            counts["allergies"] += 1

        for e_data in _extract_events_from_page(text, page_num, doc):
            key = (e_data["event_date"], e_data["event_type"], e_data["description"][:48].lower())
            if key in seen_event_keys:
                continue
            seen_event_keys.add(key)
            db.add(MedicalEvent(patient_id=patient.id, document_id=doc.id, **e_data))
            counts["events"] += 1

    db.commit()
    return counts


def recompute_missing_information(db: Session, patient: Patient) -> int:
    """Detect missing clinical documentation for a patient WITHOUT assuming negative history."""
    # Preserve already-resolved alerts; rebuild open auto-detected items
    existing_resolved = {
        (row.missing_field, row.related_document or "")
        for row in db.query(MissingInformation)
        .filter(MissingInformation.patient_id == patient.id, MissingInformation.status == "resolved")
        .all()
    }
    db.query(MissingInformation).filter(
        MissingInformation.patient_id == patient.id,
        MissingInformation.status != "resolved",
    ).delete()
    db.flush()

    created = 0

    def _add(field: str, desc: str, severity: str, doc_name: Optional[str] = None, doc_id: Optional[str] = None) -> None:
        nonlocal created
        if (field, doc_name or "") in existing_resolved:
            return
        db.add(MissingInformation(
            patient_id=patient.id,
            document_id=doc_id,
            missing_field=field,
            description=desc,
            related_document=doc_name,
            severity=severity,
            status="open",
        ))
        created += 1

    # 1. Age / DOB
    if not patient.date_of_birth:
        _add(
            "Date of Birth / Age",
            "Patient date of birth is not documented. Age cannot be safely calculated.",
            "incomplete",
        )

    # 2. Allergy status — never infer "No allergies"
    allergies = db.query(Allergy).filter(Allergy.patient_id == patient.id).all()
    has_profile_allergy = bool(
        patient.allergies_text
        and patient.allergies_text.strip()
        and patient.allergies_text.strip().lower() not in {"unknown", "not documented", "n/a"}
    )
    if not allergies and not has_profile_allergy:
        _add(
            "Allergy Information",
            "Allergy information not documented in patient profile or uploaded records. Do not interpret as 'No known allergies'.",
            "critical",
        )

    # 3. Previous surgeries
    if not patient.previous_surgeries or patient.previous_surgeries.strip().lower() in {"unknown", "not documented", "n/a"}:
        docs = db.query(Document).filter(Document.patient_id == patient.id, Document.processing_status == "processed").all()
        has_surg_doc = any("surg" in (d.extracted_text or "").lower() for d in docs)
        if not has_surg_doc:
            _add(
                "Previous Surgery History",
                "Previous surgical history is not documented. Absence of record does not confirm no prior surgeries.",
                "incomplete",
            )

    # 4. Medical history
    if not patient.medical_history or not patient.medical_history.strip():
        _add(
            "Baseline Medical History",
            "Patient baseline medical history field is incomplete in the structured chart.",
            "incomplete",
        )

    # 5. Medication missing dosage / frequency
    meds = db.query(Medication).filter(Medication.patient_id == patient.id).all()
    seen_med_alerts: set[tuple[str, str]] = set()
    for med in meds:
        missing = med.missing_fields_json or []
        if "dosage" in missing:
            key = (med.name.lower(), "dosage")
            if key not in seen_med_alerts:
                _add(
                    f"Medication Dosage ({med.name})",
                    f"{med.name} is documented in {med.source_filename or 'records'} without an explicit dosage.",
                    "critical",
                    med.source_filename,
                    med.document_id,
                )
                seen_med_alerts.add(key)
        if "frequency" in missing:
            key = (med.name.lower(), "frequency")
            if key not in seen_med_alerts:
                _add(
                    f"Medication Frequency ({med.name})",
                    f"{med.name} is documented in {med.source_filename or 'records'} without dosing frequency.",
                    "incomplete",
                    med.source_filename,
                    med.document_id,
                )
                seen_med_alerts.add(key)

    # 6. Documents missing explicit clinical date
    docs = db.query(Document).filter(Document.patient_id == patient.id, Document.processing_status == "processed").all()
    for d in docs:
        if not d.document_date:
            _add(
                "Document / Consultation Date",
                f"No explicit date could be identified inside {d.filename}. Timeline placement may be incomplete.",
                "incomplete",
                d.filename,
                d.id,
            )

    db.commit()
    return created
