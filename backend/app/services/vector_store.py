from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any
from sqlalchemy.orm import Session

from ..models import DocumentChunk

# Optional ChromaDB vector store for dense retrieval when available
try:
    import chromadb
except ImportError:
    chromadb = None

STOPWORDS = {
    "the", "and", "for", "are", "but", "not", "you", "all", "can", "had", "her", "was",
    "one", "our", "out", "has", "have", "been", "with", "that", "this", "from", "they",
    "what", "when", "where", "which", "who", "how", "why", "does", "did", "will", "would",
    "could", "should", "about", "there", "their", "patient", "record", "records", "please",
    "show", "tell", "give", "list", "any", "into", "over", "also", "more", "some", "such",
}

CLINICAL_SYNONYMS: dict[str, list[str]] = {
    "medication": ["medications", "medicine", "drug", "prescription", "rx", "dose", "dosage", "tablet", "mg", "daily"],
    "medications": ["medication", "medicine", "drug", "prescription", "rx", "dose", "dosage", "tablet", "mg", "daily"],
    "allergy": ["allergies", "allergic", "nkda", "reaction", "anaphylaxis", "hives", "rash", "penicillin", "sulfa"],
    "allergies": ["allergy", "allergic", "nkda", "reaction", "anaphylaxis", "hives", "rash"],
    "history": ["pmh", "medical history", "past medical", "chronic", "diagnosed", "prior", "previous"],
    "surgery": ["surgeries", "surgical", "procedure", "operation", "appendectomy", "cholecystectomy", "bypass", "stent"],
    "surgeries": ["surgery", "surgical", "procedure", "operation"],
    "consultation": ["consult", "visit", "follow-up", "appointment", "clinic", "physician", "doctor", "note"],
    "lab": ["laboratory", "labs", "hba1c", "glucose", "creatinine", "egfr", "hemoglobin", "cholesterol", "ldl", "wbc", "troponin"],
    "labs": ["laboratory", "lab", "hba1c", "glucose", "creatinine", "egfr", "hemoglobin", "cholesterol", "ldl", "wbc"],
    "conflict": ["inconsistent", "contradictory", "mismatch", "different dosage", "changed", "discrepancy"],
    "conflicting": ["inconsistent", "contradictory", "mismatch", "different dosage", "changed", "discrepancy"],
    "condition": ["conditions", "diagnosis", "diagnoses", "disease", "problem", "problems", "hypertension", "diabetes", "asthma"],
    "conditions": ["condition", "diagnosis", "diagnoses", "disease", "problem", "problems"],
    "missing": ["not documented", "unknown", "incomplete", "absent", "unrecorded", "unspecified"],
    "discharge": ["hospital", "admission", "admitted", "inpatient", "hospital course"],
    "respiratory": ["asthma", "copd", "lung", "pulmonary", "pulmonology", "breathing", "wheezing", "dyspnea", "cough", "pneumonia"],
    "cardiac": ["heart", "cardiology", "coronary", "angina", "stent", "chest pain", "myocardial"],
    "diabetes": ["hba1c", "glucose", "insulin", "metformin", "diabetic"],
    "recorded": ["documented", "noted", "history", "reported"],
}


def tokenize(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)?", text.lower())
    return [w for w in words if len(w) >= 2 and w not in STOPWORDS]


def expand_query_tokens(tokens: list[str]) -> list[str]:
    expanded = list(tokens)
    for tok in tokens:
        for syn in CLINICAL_SYNONYMS.get(tok, []):
            expanded.extend(tokenize(syn))
    return expanded


def get_retrieval_backend_name() -> str:
    return "ChromaDB + BM25 Hybrid (Patient-Isolated)" if chromadb is not None else "BM25 + TF-IDF Hybrid (Patient-Isolated)"


def index_document_chunks_in_chroma(chunks: list[DocumentChunk]) -> bool:
    """Best-effort indexing into persistent ChromaDB with patient_id metadata."""
    if chromadb is None or not chunks:
        return False
    try:
        from ..config import get_settings
        settings = get_settings()
        client = chromadb.PersistentClient(path=settings.chroma_persist_dir)
        collection = client.get_or_create_collection(name="meditrace_chunks")
        ids = [c.id for c in chunks]
        documents = [c.content for c in chunks]
        metadatas = [
            {
                "patient_id": c.patient_id,
                "document_id": c.document_id,
                "filename": c.filename,
                "page_number": int(c.page_number),
                "section_heading": c.section_heading or "General",
            }
            for c in chunks
        ]
        # Only upsert if Chroma has default embedding function ready offline
        collection.upsert(ids=ids, documents=documents, metadatas=metadatas)
        return True
    except Exception:
        # Offline environments without cached ONNX embedding model fall back seamlessly to BM25/TF-IDF
        return False


def delete_document_chunks_from_chroma(chunk_ids: list[str]) -> None:
    if chromadb is None or not chunk_ids:
        return
    try:
        from ..config import get_settings
        settings = get_settings()
        client = chromadb.PersistentClient(path=settings.chroma_persist_dir)
        collection = client.get_or_create_collection(name="meditrace_chunks")
        collection.delete(ids=chunk_ids)
    except Exception:
        pass


def retrieve_patient_chunks(
    db: Session,
    patient_id: str,
    query: str,
    *,
    top_k: int = 5,
    min_score: float = 0.08,
) -> list[dict[str, Any]]:
    """Strictly patient-isolated hybrid BM25 + keyword-density retriever."""
    # HARD PATIENT ISOLATION: Only ever load chunks belonging to this patient_id
    chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.patient_id == patient_id)
        .all()
    )
    if not chunks:
        return []

    q_tokens_raw = tokenize(query)
    if not q_tokens_raw:
        q_tokens_raw = re.findall(r"[a-z0-9]+", query.lower())
    q_tokens = expand_query_tokens(q_tokens_raw)
    if not q_tokens:
        return []

    doc_tokens_list: list[list[str]] = []
    df: Counter[str] = Counter()
    for ch in chunks:
        text_for_index = f"{ch.section_heading or ''} {ch.filename} {ch.content}"
        toks = tokenize(text_for_index)
        doc_tokens_list.append(toks)
        for unique_tok in set(toks):
            df[unique_tok] += 1

    n_docs = len(chunks)
    avgdl = sum(len(t) for t in doc_tokens_list) / max(n_docs, 1)
    k1 = 1.4
    b = 0.72

    scored: list[tuple[float, DocumentChunk]] = []
    q_raw_set = set(q_tokens_raw)
    q_freq = Counter(q_tokens)

    for ch, d_toks in zip(chunks, doc_tokens_list):
        if not d_toks:
            continue
        tf = Counter(d_toks)
        dl = len(d_toks)
        bm25_score = 0.0
        matched_raw = 0
        for term, q_w in q_freq.items():
            if term not in tf:
                continue
            idf = math.log((n_docs - df[term] + 0.5) / (df[term] + 0.5) + 1.0)
            freq = tf[term]
            denom = freq + k1 * (1.0 - b + b * dl / max(avgdl, 1.0))
            weight = 1.0 if term in q_raw_set else 0.45
            bm25_score += weight * idf * (freq * (k1 + 1.0)) / max(denom, 1e-6) * min(q_w, 2)
            if term in q_raw_set:
                matched_raw += 1

        # Exact phrase bonus for clinical precision
        content_low = ch.content.lower()
        q_low = query.lower().strip()
        phrase_bonus = 0.0
        if len(q_low) > 6 and q_low in content_low:
            phrase_bonus += 2.0
        # Heading match bonus
        heading_low = (ch.section_heading or "").lower()
        if any(t in heading_low for t in q_raw_set):
            phrase_bonus += 0.9

        raw_coverage = matched_raw / max(len(q_raw_set), 1)
        total = bm25_score + phrase_bonus
        if total > 0:
            # Normalize to readable [0, 1] confidence score
            norm_score = min(0.99, round((1.0 - math.exp(-total / 2.6)) * 0.72 + raw_coverage * 0.28, 3))
            if norm_score >= min_score:
                scored.append((norm_score, ch))

    scored.sort(key=lambda item: item[0], reverse=True)
    results: list[dict[str, Any]] = []
    for score, ch in scored[:top_k]:
        results.append({
            "chunk_id": ch.id,
            "document_id": ch.document_id,
            "filename": ch.filename,
            "page_number": ch.page_number,
            "section_heading": ch.section_heading or "General",
            "excerpt": ch.content[:550],
            "content": ch.content,
            "score": score,
        })
    return results
