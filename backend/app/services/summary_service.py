from __future__ import annotations

import json
import re
from datetime import date
from typing import Any
from sqlalchemy.orm import Session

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
    SummaryVersion,
)
from .llm_service import generate_grounded_text, get_llm_status


def calculate_age(dob_str: str | None) -> int | None:
    if not dob_str:
        return None
    try:
        parts = [int(p) for p in dob_str.split("-")]
        born = date(parts[0], parts[1], parts[2])
        today = date.today()
        return today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    except Exception:
        return None


def _extract_section_snippets(docs: list[Document], patterns: list[str], max_items: int = 4) -> tuple[list[str], list[dict[str, Any]]]:
    lines_out: list[str] = []
    sources: list[dict[str, Any]] = []
    rx = re.compile("|".join(patterns), re.IGNORECASE)

    for d in docs:
        for page in (d.pages_json or []):
            pnum = int(page.get("page", 1))
            text = page.get("text") or ""
            for line in text.splitlines():
                stripped = line.strip()
                if len(stripped) < 6:
                    continue
                if rx.search(stripped):
                    if stripped not in lines_out:
                        lines_out.append(stripped)
                        sources.append({
                            "filename": d.filename,
                            "document_id": d.id,
                            "page_number": pnum,
                            "excerpt": stripped[:240],
                        })
                    if len(lines_out) >= max_items:
                        return lines_out, sources
    return lines_out, sources


def _build_extractive_sections(db: Session, patient: Patient, format_type: str) -> tuple[dict[str, Any], list[dict[str, Any]], list[str]]:
    docs = (
        db.query(Document)
        .filter(Document.patient_id == patient.id, Document.processing_status == "processed")
        .order_by(Document.document_date.desc().nullslast(), Document.uploaded_at.desc())
        .all()
    )
    problems = db.query(Problem).filter(Problem.patient_id == patient.id).all()
    meds = db.query(Medication).filter(Medication.patient_id == patient.id).all()
    allergies = db.query(Allergy).filter(Allergy.patient_id == patient.id).all()
    events = db.query(MedicalEvent).filter(MedicalEvent.patient_id == patient.id).order_by(MedicalEvent.event_date.desc().nullslast()).all()
    missing = db.query(MissingInformation).filter(MissingInformation.patient_id == patient.id, MissingInformation.status != "resolved").all()
    conflicts = db.query(ConflictingInformation).filter(ConflictingInformation.patient_id == patient.id).all()

    all_sources: list[dict[str, Any]] = []

    def _dedup_add(items: list[dict[str, Any]]) -> None:
        seen = {(s.get("filename"), s.get("page_number"), (s.get("excerpt") or "")[:40]) for s in all_sources}
        for s in items:
            key = (s.get("filename"), s.get("page_number"), (s.get("excerpt") or "")[:40])
            if key not in seen:
                all_sources.append(s)
                seen.add(key)

    age = calculate_age(patient.date_of_birth)
    patient_info_text = (
        f"Name: {patient.full_name} | MRN: {patient.mrn} | "
        f"DOB: {patient.date_of_birth or 'Not documented'} | "
        f"Age: {f'{age} years' if age is not None else 'Not documented'} | "
        f"Gender: {patient.gender or 'Not documented'} | "
        f"Documents analyzed: {len(docs)}"
    )

    cc_lines, cc_src = _extract_section_snippets(docs, [r"chief complaint", r"presenting with", r"presented with", r"reason for (?:visit|referral)"])
    _dedup_add(cc_src)

    hpi_lines, hpi_src = _extract_section_snippets(docs, [r"history of present illness", r"hpi:", r"hospital course", r"onset", r"symptoms include", r"reports .* for"], max_items=5)
    _dedup_add(hpi_src)

    lab_lines, lab_src = _extract_section_snippets(docs, [r"hba1c", r"creatinine", r"egfr", r"hemoglobin", r"glucose", r"lipid", r"ldl", r"hdl", r"wbc", r"platelet", r"troponin", r"potassium", r"sodium", r"bnp", r"blood pressure"], max_items=6)
    _dedup_add(lab_src)

    consult_lines, consult_src = _extract_section_snippets(docs, [r"consult", r"follow-?up", r"referred to", r"specialist", r"cardiology", r"endocrinology", r"pulmonology"], max_items=5)
    _dedup_add(consult_src)

    # Medical history
    mh_parts = []
    if patient.medical_history:
        mh_parts.append(f"Profile: {patient.medical_history}")
    cond_probs = [p for p in problems if p.category in {"Condition", "Historical", "Unconfirmed"}]
    if cond_probs:
        for p in cond_probs:
            tag = f"[{p.source_filename}, p.{p.source_page}]" if p.source_filename else ""
            mh_parts.append(f"- {p.name} ({p.category}, {p.status}) {tag}".strip())
            if p.source_filename:
                _dedup_add([{"filename": p.source_filename, "document_id": p.document_id, "page_number": p.source_page or 1, "excerpt": p.source_excerpt or p.name}])

    # Surgeries
    surg_lines, surg_src = _extract_section_snippets(docs, [r"surger", r"appendectomy", r"cholecystectomy", r"bypass", r"stent", r"arthroplasty", r"surgical history"], max_items=4)
    _dedup_add(surg_src)
    surg_text = patient.previous_surgeries or ("\n".join(f"- {l}" for l in surg_lines) if surg_lines else "Not documented")

    # Allergies (strictly never assume negative)
    if allergies:
        allergy_text = "\n".join(
            f"- {a.substance}" + (f" ({a.reaction})" if a.reaction else "") + (f" [{a.source_filename}, p.{a.source_page}]" if a.source_filename else "")
            for a in allergies
        )
        for a in allergies:
            if a.source_filename:
                _dedup_add([{"filename": a.source_filename, "document_id": a.document_id, "page_number": a.source_page or 1, "excerpt": a.source_excerpt or a.substance}])
    elif patient.allergies_text and patient.allergies_text.strip().lower() not in {"unknown", "not documented", "n/a"}:
        allergy_text = f"Profile: {patient.allergies_text}"
    else:
        allergy_text = "Not documented (do not interpret as No Known Allergies)"

    # Medications
    if meds:
        med_lines = []
        for m in meds:
            conflict_flag = " [CONFLICT DETECTED]" if m.has_conflict else ""
            dose_txt = m.dosage or "dosage not documented"
            freq_txt = m.frequency or "frequency not documented"
            ref = f" [{m.source_filename}, p.{m.source_page}]" if m.source_filename else ""
            med_lines.append(f"- {m.name} — {dose_txt}, {freq_txt} ({m.status}){conflict_flag}{ref}")
            if m.source_filename:
                _dedup_add([{"filename": m.source_filename, "document_id": m.document_id, "page_number": m.source_page or 1, "excerpt": m.source_excerpt or m.name}])
        med_text = "\n".join(med_lines)
    elif patient.current_medications_text:
        med_text = f"Profile: {patient.current_medications_text}"
    else:
        med_text = "Not documented"

    # Clinical events
    if events:
        ev_text = "\n".join(
            f"- {e.event_date or 'Date not documented'} | {e.event_type}: {e.title}" + (f" [{e.source_filename}, p.{e.source_page}]" if e.source_filename else "")
            for e in events[:10]
        )
    else:
        ev_text = "Not documented"

    missing_list = [f"{m.missing_field}: {m.description}" for m in missing]
    conflict_notes = [
        f"CONFLICT ({c.field_name}): '{c.first_value}' [{c.first_source}] vs '{c.second_value}' [{c.second_source}]"
        for c in conflicts
    ]
    missing_section_lines = list(missing_list) + conflict_notes

    sections: dict[str, Any] = {
        "patient_information": patient_info_text,
        "chief_complaints": "\n".join(f"- {l}" for l in cc_lines) if cc_lines else "Not documented",
        "present_illness": "\n".join(f"- {l}" for l in hpi_lines) if hpi_lines else "Not documented",
        "medical_history": "\n".join(mh_parts) if mh_parts else "Not documented",
        "previous_surgeries": surg_text,
        "allergies": allergy_text,
        "medication_history": med_text,
        "laboratory_findings": "\n".join(f"- {l}" for l in lab_lines) if lab_lines else "Not documented",
        "previous_consultations": "\n".join(f"- {l}" for l in consult_lines) if consult_lines else "Not documented",
        "important_clinical_events": ev_text,
        "missing_information": "\n".join(f"- {l}" for l in missing_section_lines) if missing_section_lines else "None flagged in currently indexed records",
    }

    if format_type == "quick":
        sections = {
            "patient_information": patient_info_text,
            "chief_complaints": sections["chief_complaints"],
            "medical_history": "\n".join(mh_parts[:5]) if mh_parts else "Not documented",
            "allergies": allergy_text,
            "medication_history": "\n".join(med_text.splitlines()[:6]) if med_text != "Not documented" else "Not documented",
            "missing_information": sections["missing_information"],
        }

    return sections, all_sources[:20], [m.missing_field for m in missing]


def generate_clinical_summary(
    db: Session,
    patient: Patient,
    *,
    format_type: str = "structured",
    title: str | None = None,
    use_llm: bool = True,
) -> ClinicalSummary:
    """Create a traceable clinical summary with version 1 stored in summary_versions."""
    sections, sources, missing_fields = _build_extractive_sections(db, patient, format_type)
    llm_status = get_llm_status()
    generation_mode = "extractive"
    model_name = "MediTrace Extractive Engine v1"

    if use_llm and llm_status["active_mode"] == "gemini":
        docs = db.query(Document).filter(Document.patient_id == patient.id, Document.processing_status == "processed").all()
        if docs:
            evidence_dump = json.dumps(sections, indent=2)
            prompt = (
                f"Format requested: {format_type}\n"
                f"Patient: {patient.full_name} ({patient.mrn})\n"
                f"EXTRACTED EVIDENCE (JSON):\n{evidence_dump}\n\n"
                "Rewrite each key cleanly into crisp, clinician-ready prose while keeping EVERY fact, number, citation [filename, p.X], "
                "and 'Not documented' statement intact. NEVER invent new facts, conditions, dosages, or negative findings. "
                "Return ONLY a valid JSON object with the exact same keys."
            )
            gen_text, err = generate_grounded_text(
                "You are MediTrace AI clinical summarizer. Return valid JSON only. Preserve all citations and 'Not documented' markers. Never fabricate facts.",
                prompt,
                temperature=0.05,
            )
            if gen_text and not err:
                try:
                    cleaned = re.sub(r"^```(?:json)?|```$", "", gen_text.strip(), flags=re.MULTILINE).strip()
                    parsed = json.loads(cleaned)
                    if isinstance(parsed, dict) and set(sections.keys()).issubset(set(parsed.keys())):
                        sections = {k: str(parsed[k]) for k in sections.keys()}
                        generation_mode = "gemini"
                        model_name = llm_status["model"]
                except Exception:
                    # Keep extractive sections if JSON parse fails
                    pass

    label_map = {
        "quick": "Quick Summary",
        "detailed": "Detailed Summary",
        "structured": "Structured Clinical Summary",
    }
    summary = ClinicalSummary(
        patient_id=patient.id,
        title=title or f"{label_map.get(format_type, 'Clinical Summary')} — {patient.full_name}",
        format_type=format_type,
        generation_mode=generation_mode,
        status="draft",
        current_version=1,
        sections_json=sections,
        sources_json=sources,
        missing_fields_json=missing_fields,
        model_name=model_name,
    )
    db.add(summary)
    db.flush()

    db.add(SummaryVersion(
        summary_id=summary.id,
        version_number=1,
        sections_json=sections,
        change_note=f"Initial {format_type} summary generated via {generation_mode} mode",
        created_by="MediTrace AI Engine",
    ))
    db.commit()
    db.refresh(summary)
    return summary
