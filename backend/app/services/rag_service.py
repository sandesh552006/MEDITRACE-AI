from __future__ import annotations

import re
import time
from typing import Any
from sqlalchemy.orm import Session

from ..models import ConflictingInformation, MissingInformation, Patient
from .llm_service import generate_grounded_text, get_llm_status
from .vector_store import retrieve_patient_chunks

STRICT_SYSTEM_PROMPT = """You are MediTrace AI, an evidence-based clinical documentation copilot.
STRICT SAFETY RULES:
1. Answer ONLY using facts explicitly stated in the provided patient record excerpts.
2. NEVER invent medical conditions, medications, dosages, lab values, allergies, or dates.
3. Missing information must NEVER be stated as a confirmed negative (say "not documented", never "no allergies" unless explicitly documented).
4. If the provided excerpts do not contain the answer, respond exactly:
   "I could not find this information in the available patient records."
5. Cite source document filename and page number inline like [filename, p.X] for every factual claim.
6. If two excerpts contain conflicting values (e.g., different dosages), explicitly report both values and their sources without choosing one.
7. Be concise, objective, and support—never replace—a qualified clinician. Do not provide independent diagnoses.
"""

NOT_FOUND_MESSAGE = "I could not find this information in the available patient records."


def _compute_grounding_score(answer: str, excerpts: list[dict[str, Any]]) -> float:
    """Estimate fraction of answer sentences/claims supported by retrieved excerpts."""
    if not answer or answer.strip() == NOT_FOUND_MESSAGE:
        return 1.0
    if not excerpts:
        return 0.0

    combined_evidence = " ".join(e.get("content", "") for e in excerpts).lower()
    ev_tokens = set(re.findall(r"[a-z0-9]{3,}", combined_evidence))
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", answer) if len(s.strip()) > 12]
    if not sentences:
        return 1.0

    supported = 0
    for sent in sentences:
        if "not documented" in sent.lower() or "could not find" in sent.lower() or "extractive" in sent.lower():
            supported += 1
            continue
        toks = set(re.findall(r"[a-z0-9]{3,}", sent.lower()))
        # Remove common boilerplate words
        toks -= {"the", "and", "for", "from", "with", "that", "this", "are", "was", "were", "have", "has", "page", "source", "document", "based", "available", "patient", "records", "noted", "documented"}
        if not toks:
            supported += 1
            continue
        overlap = len(toks & ev_tokens) / len(toks)
        if overlap >= 0.35:
            supported += 1

    return round(supported / len(sentences), 3)


def _is_broad_overview_question(question: str) -> bool:
    q = question.lower()
    return any(p in q for p in ["summarize", "summary", "medical history", "overview", "conflict", "missing"])


def _build_extractive_answer(
    question: str,
    retrieved: list[dict[str, Any]],
    conflicts: list[ConflictingInformation],
    missing_items: list[MissingInformation],
) -> tuple[str, str]:
    """Deterministic, strictly evidence-backed extractive answer when Gemini API key is absent."""
    q_low = question.lower()
    lines: list[str] = []

    if any(k in q_low for k in ["conflict", "inconsistent", "contradict", "mismatch", "discrepanc"]):
        if conflicts:
            lines.append("Documented conflicting entries detected across this patient's records:")
            for c in conflicts[:6]:
                lines.append(
                    f"- **{c.field_name}** ({c.category}): `{c.first_value}` [{c.first_source}"
                    + (f", p.{c.first_page}" if c.first_page else "")
                    + f"] vs `{c.second_value}` [{c.second_source}"
                    + (f", p.{c.second_page}" if c.second_page else "")
                    + "] — Status: " + c.status
                )
            return "\n".join(lines), "extractive"
        lines.append("No conflicting entries are currently flagged in this patient's records.")
        return "\n".join(lines), "extractive"

    if any(k in q_low for k in ["missing", "incomplete", "not documented", "gap"]):
        open_missing = [m for m in missing_items if m.status != "resolved"]
        if open_missing:
            lines.append("Missing or incomplete documentation identified for this patient (absence does not confirm a negative history):")
            for m in open_missing[:8]:
                ref = f" ({m.related_document})" if m.related_document else ""
                lines.append(f"- **{m.missing_field}** [{m.severity}]{ref}: {m.description}")
            return "\n".join(lines), "extractive"
        lines.append("No open missing-information alerts are currently recorded for this patient.")
        return "\n".join(lines), "extractive"

    if not retrieved:
        return NOT_FOUND_MESSAGE, "not_found"

    # Reject very low-confidence matches so we never bluff on absent facts
    top_score = retrieved[0]["score"]
    if top_score < 0.24 and not _is_broad_overview_question(question):
        return NOT_FOUND_MESSAGE, "not_found"

    lines.append("Evidence retrieved directly from this patient's documents (Extractive Retrieval Mode — verbatim source excerpts):")
    for idx, src in enumerate(retrieved[:4], start=1):
        snippet = (src.get("content") or src["excerpt"]).replace("\n", " ").strip()
        if len(snippet) > 620:
            # Center around first matching query term if far into the chunk
            q_terms = [t for t in re.findall(r"[a-z0-9]{4,}", q_low) if t not in {"what", "when", "where", "which", "this", "patient", "records", "recorded", "documented"}]
            pos = -1
            for qt in q_terms:
                found = snippet.lower().find(qt)
                if found >= 0:
                    pos = found
                    break
            if pos > 180:
                start = max(0, pos - 120)
                snippet = "…" + snippet[start:start + 560].rstrip() + "…"
            else:
                snippet = snippet[:600].rstrip() + "…"
        lines.append(f"{idx}. **{src['filename']}** (p.{src['page_number']}, {src['section_heading']}): \"{snippet}\"")

    if any(k in q_low for k in ["medication", "drug", "dose", "dosage", "rx"]) and conflicts:
        med_conflicts = [c for c in conflicts if c.category == "Medication Dosage"]
        if med_conflicts:
            lines.append("\n**Conflict Alert:**")
            for c in med_conflicts:
                lines.append(f"- {c.field_name}: `{c.first_value}` ({c.first_source}) vs `{c.second_value}` ({c.second_source}).")

    if any(k in q_low for k in ["allerg"]) and any("Allergy" in m.missing_field for m in missing_items if m.status != "resolved"):
        lines.append("\n*Note: Allergy information is flagged as incomplete/not documented. Do not interpret missing documentation as 'No known allergies'.*")

    return "\n".join(lines), "extractive"


def answer_patient_question(
    db: Session,
    patient: Patient,
    question: str,
    *,
    language: str = "en",
) -> dict[str, Any]:
    """Run patient-isolated RAG retrieval + grounded answer generation with citations."""
    t0 = time.perf_counter()
    retrieved = retrieve_patient_chunks(db, patient.id, question, top_k=5, min_score=0.14)
    conflicts = db.query(ConflictingInformation).filter(ConflictingInformation.patient_id == patient.id).all()
    missing_items = db.query(MissingInformation).filter(MissingInformation.patient_id == patient.id).all()

    llm_status = get_llm_status()
    warning: str | None = None
    generation_mode = "extractive"
    answer = NOT_FOUND_MESSAGE

    if llm_status["active_mode"] == "gemini" and retrieved:
        context_blocks = []
        for idx, ch in enumerate(retrieved, start=1):
            context_blocks.append(
                f"[SOURCE {idx}: {ch['filename']}, Page {ch['page_number']}, Section: {ch['section_heading']}]\n{ch['content']}"
            )
        extra_context = ""
        if conflicts:
            extra_context += "\nDETECTED CONFLICTS:\n" + "\n".join(
                f"- {c.field_name}: {c.first_value} ({c.first_source}, p.{c.first_page}) vs {c.second_value} ({c.second_source}, p.{c.second_page})"
                for c in conflicts[:5]
            )
        if missing_items:
            open_m = [m for m in missing_items if m.status != "resolved"]
            if open_m:
                extra_context += "\nFLAGGED MISSING FIELDS:\n" + "\n".join(
                    f"- {m.missing_field}: {m.description}" for m in open_m[:6]
                )
        lang_hint = {"hi": "Respond in Hindi (keeping medication names and source citations exact).", "mr": "Respond in Marathi (keeping medication names and source citations exact)."}.get(language, "Respond in English.")
        user_prompt = (
            f"Patient: {patient.full_name} (MRN: {patient.mrn})\n"
            f"Language instruction: {lang_hint}\n\n"
            f"PATIENT RECORD EXCERPTS:\n\n" + "\n\n---\n\n".join(context_blocks) +
            f"\n{extra_context}\n\n"
            f"DOCTOR QUESTION: {question}\n\n"
            "Provide a concise, strictly grounded Answer followed by inline citations [filename, p.X]."
        )
        gen_text, err = generate_grounded_text(STRICT_SYSTEM_PROMPT, user_prompt)
        if gen_text and not err:
            answer = gen_text
            generation_mode = "gemini"
        else:
            warning = f"{err} Falling back to transparent Extractive Retrieval Mode."
            answer, generation_mode = _build_extractive_answer(question, retrieved, conflicts, missing_items)
    else:
        if not llm_status["api_key_configured"]:
            warning = "GEMINI_API_KEY is not configured in backend/.env. Showing verbatim evidence in Extractive Retrieval Mode (no LLM text generated)."
        answer, generation_mode = _build_extractive_answer(question, retrieved, conflicts, missing_items)

    # Filter returned sources cleanly
    sources_out = [
        {
            "chunk_id": ch["chunk_id"],
            "document_id": ch["document_id"],
            "filename": ch["filename"],
            "page_number": ch["page_number"],
            "section_heading": ch["section_heading"],
            "excerpt": ch["excerpt"],
            "score": ch["score"],
        }
        for ch in retrieved
    ] if generation_mode != "not_found" else []

    grounded_evidence = list(retrieved)
    if any(k in question.lower() for k in ["missing", "incomplete", "not documented", "gap"]):
        for m in missing_items:
            if m.status != "resolved":
                grounded_evidence.append({"content": f"{m.missing_field} {m.description} {m.severity} {m.related_document or ''}"})
    if any(k in question.lower() for k in ["conflict", "inconsistent", "contradict", "mismatch"]):
        for c in conflicts:
            grounded_evidence.append({"content": f"{c.field_name} {c.category} {c.first_value} {c.first_source} {c.second_value} {c.second_source} {c.status}"})

    grounded_score = _compute_grounding_score(answer, grounded_evidence)
    latency_ms = int((time.perf_counter() - t0) * 1000)

    return {
        "answer": answer,
        "sources": sources_out,
        "generation_mode": generation_mode,
        "grounded_score": grounded_score,
        "latency_ms": latency_ms,
        "warning": warning,
    }
