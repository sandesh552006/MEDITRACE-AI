from __future__ import annotations

import io
from fastapi.testclient import TestClient

from app.main import app


def test_full_clinical_workflow():
    with TestClient(app) as client:
        # 1. Health & dashboard overview
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

        ov = client.get("/api/dashboard/overview")
        assert ov.status_code == 200
        data = ov.json()
        assert data["metrics"]["total_patients"] >= 5
        assert data["metrics"]["documents_processed"] >= 7
        assert data["ai_performance"] is not None

        # 2. Verify patient isolation & seeded conflict + missing info
        patients = client.get("/api/patients").json()
        kulkarni = next(p for p in patients if p["mrn"] == "MT-2026-1001")
        sharma = next(p for p in patients if p["mrn"] == "MT-2026-1002")

        # Kulkarni has Metformin dosage conflict
        conflicts = client.get(f"/api/conflicts?patient_id={kulkarni['id']}").json()
        assert any("metformin" in c["field_name"].lower() for c in conflicts)

        # Sharma has missing Allergy & DOB alerts (never assumed negative)
        sharma_missing = client.get(f"/api/missing-info?patient_id={sharma['id']}").json()
        fields = [m["missing_field"].lower() for m in sharma_missing]
        assert any("allergy" in f for f in fields)
        assert any("birth" in f for f in fields)

        # 3. Create synthetic patient, upload document, extract, summarize, export PDF, chat, then delete
        new_p = client.post("/api/patients", json={
            "full_name": "Test Synthetic Patient",
            "date_of_birth": "1970-05-10",
            "gender": "Female",
            "medical_history": "Essential hypertension",
        })
        assert new_p.status_code == 201
        pid = new_p.json()["id"]

        doc_content = (
            "CONSULTATION REPORT\n"
            "Date of Visit: 2026-04-02\n"
            "Patient: Test Synthetic Patient\n"
            "Allergies: Latex (mild rash)\n"
            "CHIEF COMPLAINT\nHeadache and elevated blood pressure.\n"
            "CURRENT MEDICATIONS\n- Amlodipine 5 mg once daily oral\n"
            "ASSESSMENT\nActive essential hypertension.\n"
        ).encode("utf-8")

        up = client.post(
            "/api/documents/upload",
            data={"patient_id": pid},
            files=[("files", ("test_consult_2026-04-02.txt", io.BytesIO(doc_content), "text/plain"))],
        )
        assert up.status_code == 201
        doc = up.json()[0]
        assert doc["processing_status"] == "processed"
        assert doc["document_type"] == "Consultation Report"

        meds = client.get(f"/api/medications?patient_id={pid}").json()
        assert any(m["name"].lower() == "amlodipine" and "5 mg" in (m["dosage"] or "").lower() for m in meds)

        # Patient isolation check: querying new patient for Kulkarni's Penicillin must NOT leak
        chat_res = client.post("/api/chat/query", json={
            "patient_id": pid,
            "question": "What is the patient's penicillin allergy?",
        })
        assert chat_res.status_code == 200
        assert "penicillin" not in chat_res.json()["assistant_message"]["content"].lower()

        # Generate summary & export PDF
        sum_res = client.post("/api/summaries/generate", json={
            "patient_id": pid,
            "format_type": "structured",
            "use_llm": False,
        })
        assert sum_res.status_code == 201
        sid = sum_res.json()["id"]

        pdf_res = client.get(f"/api/summaries/{sid}/export-pdf")
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"] == "application/pdf"
        assert pdf_res.content.startswith(b"%PDF")

        # Approve summary & check audit logs
        app_res = client.post(f"/api/summaries/{sid}/approve")
        assert app_res.status_code == 200
        assert app_res.json()["status"] == "approved"

        aud = client.get(f"/api/audit-logs?patient_id={pid}").json()
        actions = {a["action"] for a in aud}
        assert "PATIENT_CREATED" in actions
        assert "DOCUMENT_UPLOADED" in actions
        assert "SUMMARY_GENERATED" in actions
        assert "SUMMARY_APPROVED" in actions

        # Clean up test patient
        del_res = client.delete(f"/api/patients/{pid}")
        assert del_res.status_code == 200
