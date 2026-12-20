from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Document, DocumentChunk, Patient
from .audit_service import log_audit_event
from .conflict_service import recompute_conflicts
from .document_processor import chunk_pages, classify_document, extract_document_date
from .evaluation_service import run_evaluation_suite
from .extraction_service import recompute_missing_information, run_document_extraction
from .summary_service import generate_clinical_summary
from .vector_store import index_document_chunks_in_chroma

SYNTHETIC_PATIENTS = [
    {
        "mrn": "MT-2026-1001",
        "full_name": "Rajesh Kulkarni",
        "date_of_birth": "1964-08-14",
        "gender": "Male",
        "contact_phone": "+91-98200-11001 (synthetic)",
        "contact_email": "rajesh.kulkarni.demo@meditrace.example",
        "address": "Pune, Maharashtra (Synthetic Demo Address)",
        "medical_history": "Type 2 diabetes mellitus (since 2016), essential hypertension, dyslipidemia.",
        "allergies_text": "Penicillin (hives and urticaria)",
        "current_medications_text": "Metformin, Lisinopril, Atorvastatin",
        "previous_surgeries": "Laparoscopic appendectomy (2004)",
        "family_history": "Father had myocardial infarction at age 62; mother had type 2 diabetes mellitus.",
        "notes": "Synthetic demo patient illustrating multi-document medication dosage conflict and lab trend extraction.",
        "status": "needs_review",
        "documents": [
            {
                "filename": "kulkarni_endocrinology_consultation_2026-01-12.txt",
                "content": (
                    "ENDOCRINOLOGY CONSULTATION NOTE\n"
                    "Patient: Rajesh Kulkarni | MRN: MT-2026-1001 | DOB: 1964-08-14\n"
                    "Date of Visit: 2026-01-12\n\n"
                    "CHIEF COMPLAINT\n"
                    "Routine diabetes follow-up and evaluation of elevated fasting blood glucose.\n\n"
                    "HISTORY OF PRESENT ILLNESS\n"
                    "61-year-old male with chronic type 2 diabetes mellitus and essential hypertension presenting for quarterly consultation. "
                    "Reports mild fatigue and occasional tingling in both feet. Denies chest pain, shortness of breath, or syncope.\n\n"
                    "ALLERGIES\n"
                    "Allergies: Penicillin (moderate hives and rash)\n\n"
                    "PAST MEDICAL HISTORY\n"
                    "- Active type 2 diabetes mellitus\n"
                    "- Active essential hypertension\n"
                    "- Active dyslipidemia\n"
                    "- Previous surgery: Laparoscopic appendectomy performed in 2004.\n\n"
                    "CURRENT MEDICATIONS\n"
                    "- Metformin 500 mg twice daily oral (continue)\n"
                    "- Lisinopril 10 mg once daily oral (continue)\n"
                    "- Atorvastatin 20 mg nightly oral (continue)\n\n"
                    "ASSESSMENT AND PLAN\n"
                    "Evaluate for diabetic neuropathy (suspected, unconfirmed pending monofilament exam). "
                    "Ordered repeat HbA1c and renal function laboratory panel. Follow-up in 8 weeks."
                ),
            },
            {
                "filename": "kulkarni_laboratory_report_2026-03-04.txt",
                "content": (
                    "LABORATORY REPORT & CLINIC ADDENDUM\n"
                    "Patient: Rajesh Kulkarni | MRN: MT-2026-1001 | DOB: 1964-08-14\n"
                    "Report Date: 2026-03-04\n\n"
                    "LABORATORY FINDINGS\n"
                    "- HbA1c: 8.4 % (Reference Range: 4.0 - 5.6 %) — Elevated\n"
                    "- Fasting Blood Glucose: 174 mg/dL (Reference Range: 70 - 99 mg/dL)\n"
                    "- Serum Creatinine: 1.1 mg/dL (Reference Range: 0.7 - 1.3 mg/dL)\n"
                    "- eGFR: 72 mL/min/1.73m2\n"
                    "- LDL Cholesterol: 108 mg/dL | HDL: 42 mg/dL\n\n"
                    "MEDICATION ORDER UPDATE\n"
                    "Prescription update on 2026-03-04: Start Metformin 1000 mg twice daily oral due to persistent HbA1c elevation. "
                    "Continue Lisinopril 10 mg once daily oral. Continue Atorvastatin 20 mg nightly oral.\n\n"
                    "FOLLOW-UP\n"
                    "Repeat HbA1c scheduled in 12 weeks. Monitor renal function and gastrointestinal tolerance."
                ),
            },
        ],
    },
    {
        "mrn": "MT-2026-1002",
        "full_name": "Priya Sharma",
        "date_of_birth": None,  # Intentionally missing to demonstrate Missing Information Engine
        "gender": "Female",
        "contact_phone": "+91-98200-11002 (synthetic)",
        "contact_email": "priya.sharma.demo@meditrace.example",
        "address": "Mumbai, Maharashtra (Synthetic Demo Address)",
        "medical_history": "Intermittent bronchial asthma.",
        "allergies_text": None,  # Intentionally missing — NEVER interpret as "No allergies"
        "current_medications_text": "Albuterol inhaler",
        "previous_surgeries": None,  # Intentionally missing
        "family_history": "Not documented.",
        "notes": "Synthetic demo patient illustrating incomplete allergy, DOB, surgery, and medication dosage documentation.",
        "status": "needs_review",
        "documents": [
            {
                "filename": "sharma_pulmonology_note_2026-02-18.txt",
                "content": (
                    "PULMONOLOGY CLINICAL PROGRESS NOTE\n"
                    "Patient: Priya Sharma | MRN: MT-2026-1002\n"
                    "Date of Visit: 2026-02-18\n\n"
                    "CHIEF COMPLAINT\n"
                    "Productive cough and intermittent wheezing for 10 days.\n\n"
                    "HISTORY OF PRESENT ILLNESS\n"
                    "Female patient with documented asthma presents with worsening dyspnea on exertion and nocturnal cough. "
                    "Denies fever, chills, or chest pain.\n\n"
                    "ALLERGIES\n"
                    "Allergies: Unknown / not documented at intake.\n\n"
                    "MEDICATIONS\n"
                    "- Albuterol inhaled as needed (dosage not specified by patient)\n"
                    "- Budesonide inhaler (frequency not documented)\n\n"
                    "ASSESSMENT AND PLAN\n"
                    "Acute exacerbation of asthma. Consider rule out community-acquired pneumonia if fever develops (unconfirmed). "
                    "Follow-up in 2 weeks with spirometry. Reconcile exact medication dosages and allergy history at next visit."
                ),
            },
        ],
    },
    {
        "mrn": "MT-2026-1003",
        "full_name": "Arjun Deshmukh",
        "date_of_birth": "1958-11-02",
        "gender": "Male",
        "contact_phone": "+91-98200-11003 (synthetic)",
        "contact_email": "arjun.deshmukh.demo@meditrace.example",
        "address": "Nagpur, Maharashtra (Synthetic Demo Address)",
        "medical_history": "Coronary artery disease, essential hypertension, hyperlipidemia.",
        "allergies_text": "No known drug allergies (NKDA)",
        "current_medications_text": "Aspirin, Atorvastatin, Metoprolol, Clopidogrel",
        "previous_surgeries": "Percutaneous coronary angioplasty with drug-eluting stent placement (2026-02-07)",
        "family_history": "Brother diagnosed with coronary artery disease at age 55.",
        "notes": "Synthetic demo patient with multi-page discharge summary and cardiology follow-up.",
        "status": "active",
        "documents": [
            {
                "filename": "deshmukh_discharge_summary_2026-02-10.txt",
                "content": (
                    "DISCHARGE SUMMARY\n"
                    "Patient: Arjun Deshmukh | MRN: MT-2026-1003 | DOB: 1958-11-02\n"
                    "Admission Date: 2026-02-06 | Discharge Date: 2026-02-10\n\n"
                    "CHIEF COMPLAINT\n"
                    "Exertional chest tightness and mild shortness of breath.\n\n"
                    "HOSPITAL COURSE\n"
                    "Patient was admitted on 2026-02-06 for evaluation of unstable angina. Serial troponin values mildly elevated. "
                    "On 2026-02-07, percutaneous coronary angioplasty with stent placement was performed without complication. "
                    "Hemodynamically stable throughout remainder of inpatient stay.\n\n"
                    "ALLERGIES\n"
                    "Allergies: No known drug allergies (NKDA)\n"
                    "\f"
                    "DISCHARGE MEDICATIONS\n"
                    "- Aspirin 81 mg once daily oral (active)\n"
                    "- Clopidogrel 75 mg once daily oral (active)\n"
                    "- Atorvastatin 40 mg nightly oral (active)\n"
                    "- Metoprolol 50 mg twice daily oral (active)\n\n"
                    "LABORATORY FINDINGS AT DISCHARGE\n"
                    "- Hemoglobin: 13.6 g/dL | Serum Creatinine: 0.98 mg/dL\n"
                    "- LDL Cholesterol: 134 mg/dL (target < 55 mg/dL)\n\n"
                    "DISCHARGE DIAGNOSIS\n"
                    "Coronary artery disease — status post drug-eluting stent placement. Discharged home on 2026-02-10 in stable condition.\n"
                    "Cardiology follow-up scheduled in 4 weeks."
                ),
            },
            {
                "filename": "deshmukh_cardiology_consultation_2026-03-11.txt",
                "content": (
                    "CARDIOLOGY CONSULTATION FOLLOW-UP\n"
                    "Patient: Arjun Deshmukh | MRN: MT-2026-1003 | DOB: 1958-11-02\n"
                    "Date of Visit: 2026-03-11\n\n"
                    "HISTORY OF PRESENT ILLNESS\n"
                    "4-week post-stent follow-up consultation. Reports complete resolution of chest tightness and improved exercise tolerance. "
                    "Adherent to dual antiplatelet therapy. Denies palpitations, dizziness, or bleeding.\n\n"
                    "CURRENT MEDICATIONS\n"
                    "- Aspirin 81 mg once daily oral (continue)\n"
                    "- Clopidogrel 75 mg once daily oral (continue)\n"
                    "- Atorvastatin 40 mg nightly oral (continue)\n"
                    "- Metoprolol 50 mg twice daily oral (continue)\n\n"
                    "PLAN\n"
                    "Repeat lipid panel in 8 weeks. Cardiac rehabilitation referral placed."
                ),
            },
        ],
    },
    {
        "mrn": "MT-2026-1004",
        "full_name": "Meera Nair",
        "date_of_birth": "1975-03-22",
        "gender": "Female",
        "contact_phone": "+91-98200-11004 (synthetic)",
        "contact_email": "meera.nair.demo@meditrace.example",
        "address": "Kochi, Kerala (Synthetic Demo Address)",
        "medical_history": "Primary hypothyroidism, iron deficiency anemia, episodic migraine.",
        "allergies_text": "Sulfa drugs (rash) — verify discrepancy with prior note",
        "current_medications_text": "Levothyroxine, Ferrous sulfate, Omeprazole",
        "previous_surgeries": "Cesarean section (2006)",
        "family_history": "Mother had hypothyroidism.",
        "notes": "Synthetic demo patient illustrating an allergy status contradiction across documents (NKDA vs Sulfa allergy).",
        "status": "needs_review",
        "documents": [
            {
                "filename": "nair_medical_history_2025-11-05.txt",
                "content": (
                    "PAST MEDICAL HISTORY SUMMARY\n"
                    "Patient: Meera Nair | MRN: MT-2026-1004 | DOB: 1975-03-22\n"
                    "Date: 2025-11-05\n\n"
                    "ALLERGIES\n"
                    "Allergies: No known drug allergies (NKDA)\n\n"
                    "PAST MEDICAL HISTORY\n"
                    "- Active hypothyroidism\n"
                    "- History of iron deficiency anemia\n"
                    "- Previous surgery: Cesarean section (2006)\n\n"
                    "CURRENT MEDICATIONS\n"
                    "- Levothyroxine 75 mcg once daily oral (every morning)\n"
                    "- Ferrous sulfate 325 mg once daily oral"
                ),
            },
            {
                "filename": "nair_clinic_note_2026-03-01.txt",
                "content": (
                    "CLINICAL VISIT NOTE\n"
                    "Patient: Meera Nair | MRN: MT-2026-1004 | DOB: 1975-03-22\n"
                    "Date of Visit: 2026-03-01\n\n"
                    "CHIEF COMPLAINT\n"
                    "Fatigue and recurrent migraine headaches.\n\n"
                    "ALLERGIES\n"
                    "Allergies: Sulfa drugs (moderate skin rash reported 2021)\n\n"
                    "MEDICATIONS\n"
                    "- Levothyroxine 75 mcg once daily oral (continue)\n"
                    "- Omeprazole 20 mg once daily oral (started for GERD symptoms)\n\n"
                    "ASSESSMENT AND PLAN\n"
                    "Discrepancy noted against 2025 summary listing NKDA; clinician verification required before prescribing sulfonamides. "
                    "Ordered repeat Hemoglobin and thyroid panel."
                ),
            },
        ],
    },
    {
        "mrn": "MT-2026-1005",
        "full_name": "Vikram Joshi",
        "date_of_birth": "1982-06-19",
        "gender": "Male",
        "contact_phone": "+91-98200-11005 (synthetic)",
        "contact_email": "vikram.joshi.demo@meditrace.example",
        "address": "Bengaluru, Karnataka (Synthetic Demo Address)",
        "medical_history": "Essential hypertension, prior community-acquired pneumonia (resolved).",
        "allergies_text": "No known drug allergies (NKDA)",
        "current_medications_text": "Lisinopril",
        "previous_surgeries": "None reported in synthetic intake.",
        "family_history": "Father had hypertension.",
        "notes": "Synthetic demo patient with resolved condition and an undated prescription note.",
        "status": "active",
        "documents": [
            {
                "filename": "joshi_followup_note_2026-01-28.txt",
                "content": (
                    "OUTPATIENT FOLLOW-UP NOTE\n"
                    "Patient: Vikram Joshi | MRN: MT-2026-1005 | DOB: 1982-06-19\n"
                    "Date of Visit: 2026-01-28\n\n"
                    "CHIEF COMPLAINT\n"
                    "Follow-up after community-acquired pneumonia treatment.\n\n"
                    "ALLERGIES\n"
                    "NKDA\n\n"
                    "PAST MEDICAL HISTORY\n"
                    "- Resolved community-acquired pneumonia\n"
                    "- Active essential hypertension\n"
                    "- Unconfirmed stage 2 CKD — evaluate for microalbuminuria\n\n"
                    "MEDICATIONS\n"
                    "- Azithromycin 500 mg once daily oral (completed, discontinued)\n"
                    "- Lisinopril 10 mg once daily oral (continue)\n\n"
                    "FOLLOW-UP\n"
                    "Home blood pressure monitoring. Repeat creatinine in 3 months."
                ),
            },
            {
                "filename": "joshi_undated_prescription_scan.txt",
                "content": (
                    "PRESCRIPTION RECORD\n"
                    "Patient: Vikram Joshi | MRN: MT-2026-1005\n"
                    "Rx: Lisinopril 10 mg once daily PO\n"
                    "Dispense: 30 tablets | Refills: 2\n"
                    "Note: Document date omitted from original copy."
                ),
            },
        ],
    },
]


def seed_demo_data_if_empty(db: Session) -> dict[str, int]:
    """Seed synthetic demo workspace once on an empty database using the real pipeline."""
    existing = db.query(Patient).count()
    if existing > 0:
        return {"skipped": 1, "patients": existing}

    settings = get_settings()
    upload_root = Path(settings.upload_dir)
    upload_root.mkdir(parents=True, exist_ok=True)

    patient_count = 0
    doc_count = 0

    for p_spec in SYNTHETIC_PATIENTS:
        docs_spec = p_spec["documents"]
        patient_fields = {k: v for k, v in p_spec.items() if k != "documents"}
        patient = Patient(**patient_fields, is_synthetic=True)
        db.add(patient)
        db.commit()
        db.refresh(patient)
        patient_count += 1

        for d_spec in docs_spec:
            fname = d_spec["filename"]
            content = d_spec["content"]
            stored_path = upload_root / f"{patient.id}_{fname}"
            stored_path.write_text(content, encoding="utf-8")

            raw_pages = [seg.strip() for seg in content.split("\f") if seg.strip()]
            pages_json = [{"page": idx, "text": seg, "ocr_used": False} for idx, seg in enumerate(raw_pages, start=1)]
            full_text = "\n\n".join(raw_pages)
            doc_type, conf = classify_document(full_text, fname)
            doc_date = extract_document_date(full_text)

            doc = Document(
                patient_id=patient.id,
                filename=fname,
                stored_path=str(stored_path),
                file_extension=".txt",
                file_size_bytes=len(content.encode("utf-8")),
                mime_type="text/plain",
                document_type=doc_type,
                classification_confidence=conf,
                extracted_text=full_text,
                pages_json=pages_json,
                page_count=len(pages_json),
                document_date=doc_date,
                processing_status="processed",
                ocr_used=False,
                is_synthetic=True,
                processed_at=datetime.now(timezone.utc),
            )
            db.add(doc)
            db.commit()
            db.refresh(doc)
            doc_count += 1

            # Chunking & patient-isolated indexing
            raw_chunks = chunk_pages(pages_json)
            chunk_objs: list[DocumentChunk] = []
            for ch in raw_chunks:
                c_obj = DocumentChunk(
                    document_id=doc.id,
                    patient_id=patient.id,
                    filename=doc.filename,
                    page_number=ch["page_number"],
                    chunk_index=ch["chunk_index"],
                    section_heading=ch["section_heading"],
                    content=ch["content"],
                )
                db.add(c_obj)
                chunk_objs.append(c_obj)
            db.commit()
            index_document_chunks_in_chroma(chunk_objs)

            # Clinical entity extraction
            run_document_extraction(db, doc, patient)

        recompute_missing_information(db, patient)
        recompute_conflicts(db, patient)

        # Generate initial structured summary for each seeded patient (use extractive mode during seed for instant deterministic startup)
        summary = generate_clinical_summary(db, patient, format_type="structured", use_llm=False)
        if patient.mrn in {"MT-2026-1001", "MT-2026-1003"}:
            summary.status = "approved"
            summary.reviewed_by = "Dr. Demo Workspace"
            summary.reviewed_at = datetime.now(timezone.utc)
            db.commit()

        log_audit_event(
            db,
            "PATIENT_SEEDED",
            patient_id=patient.id,
            resource_type="patient",
            resource_id=patient.id,
            metadata={"mrn": patient.mrn, "synthetic": True, "documents_loaded": len(docs_spec)},
            actor="System Seed (Synthetic Demo)",
        )

    # Run real evaluation benchmark once against the seeded synthetic corpus
    ev = run_evaluation_suite(db, run_label="Initial Synthetic Benchmark")
    log_audit_event(
        db,
        "EVALUATION_COMPLETED",
        resource_type="evaluation",
        resource_id=ev.id,
        metadata={"dataset_size": ev.dataset_size, "grounded_answer_rate": ev.grounded_answer_rate},
        actor="System Seed (Synthetic Demo)",
    )

    return {"patients": patient_count, "documents": doc_count, "evaluation_id": ev.id}
