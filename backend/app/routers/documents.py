from __future__ import annotations

import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import Document, DocumentChunk, Medication, Patient, Problem
from ..schemas import DocumentDetailOut, DocumentOut
from ..services.audit_service import log_audit_event
from ..services.conflict_service import recompute_conflicts
from ..services.document_processor import (
    ALLOWED_EXTENSIONS,
    chunk_pages,
    classify_document,
    extract_document_date,
    extract_pages_from_file,
)
from ..services.extraction_service import recompute_missing_information, run_document_extraction
from ..services.vector_store import delete_document_chunks_from_chroma, index_document_chunks_in_chroma

router = APIRouter(prefix="/api/documents", tags=["Documents"])


def _doc_to_out(d: Document, p_map: dict[str, str]) -> DocumentOut:
    return DocumentOut(
        id=d.id,
        patient_id=d.patient_id,
        patient_name=p_map.get(d.patient_id),
        filename=d.filename,
        file_extension=d.file_extension,
        file_size_bytes=d.file_size_bytes,
        mime_type=d.mime_type,
        document_type=d.document_type,
        classification_confidence=d.classification_confidence,
        page_count=d.page_count,
        document_date=d.document_date,
        processing_status=d.processing_status,
        ocr_used=d.ocr_used,
        error_message=d.error_message,
        is_synthetic=d.is_synthetic,
        uploaded_at=d.uploaded_at,
        processed_at=d.processed_at,
    )


@router.get("", response_model=list[DocumentOut])
def list_documents(
    patient_id: str | None = Query(None),
    document_type: str | None = Query(None),
    search: str | None = Query(None),
    status: str | None = Query(None),
    db: Session = Depends(get_db),
):
    q = db.query(Document)
    if patient_id:
        q = q.filter(Document.patient_id == patient_id)
    if document_type and document_type != "all":
        q = q.filter(Document.document_type == document_type)
    if status and status != "all":
        q = q.filter(Document.processing_status == status)
    if search and search.strip():
        like = f"%{search.strip()}%"
        q = q.filter((Document.filename.ilike(like)) | (Document.extracted_text.ilike(like)))
    docs = q.order_by(Document.uploaded_at.desc()).all()
    p_map = {p.id: p.full_name for p in db.query(Patient).all()}
    return [_doc_to_out(d, p_map) for d in docs]


@router.post("/upload", response_model=list[DocumentOut], status_code=201)
async def upload_documents(
    patient_id: str = Form(...),
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Selected patient not found.")

    settings = get_settings()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    upload_root = Path(settings.upload_dir)
    upload_root.mkdir(parents=True, exist_ok=True)

    results: list[DocumentOut] = []
    for upload in files:
        orig_name = Path(upload.filename or "document.txt").name
        ext = Path(orig_name).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}' for '{orig_name}'. Supported types: PDF, DOCX, TXT.",
            )

        safe_stored = f"{patient.id}_{uuid.uuid4().hex[:8]}_{orig_name}"
        dest = upload_root / safe_stored

        size = 0
        with dest.open("wb") as f:
            while True:
                chunk = await upload.read(65536)
                if not chunk:
                    break
                size += len(chunk)
                if size > max_bytes:
                    f.close()
                    dest.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=400,
                        detail=f"File '{orig_name}' exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
                    )
                f.write(chunk)

        if size == 0:
            dest.unlink(missing_ok=True)
            raise HTTPException(status_code=400, detail=f"File '{orig_name}' is empty.")

        doc = Document(
            patient_id=patient.id,
            filename=orig_name,
            stored_path=str(dest),
            file_extension=ext,
            file_size_bytes=size,
            mime_type=upload.content_type,
            document_type="Other",
            classification_confidence=0.0,
            processing_status="processing",
            is_synthetic=True,
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)

        try:
            pages, ocr_used = extract_pages_from_file(dest, ext)
            full_text = "\n\n".join(p["text"] for p in pages if p["text"].strip())
            doc_type, conf = classify_document(full_text, orig_name)
            doc_date = extract_document_date(full_text)

            doc.pages_json = pages
            doc.extracted_text = full_text
            doc.page_count = len(pages)
            doc.document_type = doc_type
            doc.classification_confidence = conf
            doc.document_date = doc_date
            doc.ocr_used = ocr_used
            doc.processing_status = "processed"
            doc.error_message = None
            doc.processed_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(doc)

            # Create searchable chunks & index
            raw_chunks = chunk_pages(pages)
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

            # Extract entities
            run_document_extraction(db, doc, patient)
        except Exception as exc:
            doc.processing_status = "failed"
            doc.error_message = str(exc)[:400]
            db.commit()
            db.refresh(doc)

        log_audit_event(
            db,
            "DOCUMENT_UPLOADED",
            patient_id=patient.id,
            resource_type="document",
            resource_id=doc.id,
            metadata={
                "filename": doc.filename,
                "document_type": doc.document_type,
                "status": doc.processing_status,
                "page_count": doc.page_count,
            },
        )
        results.append(_doc_to_out(doc, {patient.id: patient.full_name}))

    recompute_missing_information(db, patient)
    recompute_conflicts(db, patient)
    return results


@router.get("/compare")
def compare_documents(
    doc_a_id: str = Query(...),
    doc_b_id: str = Query(...),
    db: Session = Depends(get_db),
):
    """Compare extracted clinical facts from two documents belonging to the same patient."""
    doc_a = db.query(Document).filter(Document.id == doc_a_id).first()
    doc_b = db.query(Document).filter(Document.id == doc_b_id).first()
    if not doc_a or not doc_b:
        raise HTTPException(status_code=404, detail="One or both documents not found.")
    if doc_a.patient_id != doc_b.patient_id:
        raise HTTPException(status_code=403, detail="Cross-patient document comparison is not allowed.")

    def _facts(doc: Document) -> dict:
        meds = db.query(Medication).filter(Medication.document_id == doc.id).all()
        probs = db.query(Problem).filter(Problem.document_id == doc.id).all()
        return {
            "id": doc.id,
            "filename": doc.filename,
            "document_type": doc.document_type,
            "document_date": doc.document_date,
            "page_count": doc.page_count,
            "medications": [
                {"name": m.name, "dosage": m.dosage, "frequency": m.frequency, "status": m.status, "has_conflict": m.has_conflict}
                for m in meds
            ],
            "problems": [
                {"name": p.name, "category": p.category, "status": p.status}
                for p in probs
            ],
            "text_preview": (doc.extracted_text or "")[:1200],
        }

    return {"document_a": _facts(doc_a), "document_b": _facts(doc_b)}


@router.get("/{document_id}", response_model=DocumentDetailOut)
def get_document(document_id: str, db: Session = Depends(get_db)):
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    chunk_count = db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).count()
    log_audit_event(
        db,
        "SOURCE_DOCUMENT_ACCESSED",
        patient_id=doc.patient_id,
        resource_type="document",
        resource_id=doc.id,
        metadata={"filename": doc.filename},
    )
    return DocumentDetailOut(
        id=doc.id,
        patient_id=doc.patient_id,
        patient_name=patient.full_name if patient else None,
        filename=doc.filename,
        file_extension=doc.file_extension,
        file_size_bytes=doc.file_size_bytes,
        mime_type=doc.mime_type,
        document_type=doc.document_type,
        classification_confidence=doc.classification_confidence,
        page_count=doc.page_count,
        document_date=doc.document_date,
        processing_status=doc.processing_status,
        ocr_used=doc.ocr_used,
        error_message=doc.error_message,
        is_synthetic=doc.is_synthetic,
        uploaded_at=doc.uploaded_at,
        processed_at=doc.processed_at,
        extracted_text=doc.extracted_text,
        pages_json=doc.pages_json,
        chunk_count=chunk_count,
    )


@router.get("/{document_id}/download")
def download_document(document_id: str, db: Session = Depends(get_db)):
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc or not doc.stored_path or not Path(doc.stored_path).exists():
        raise HTTPException(status_code=404, detail="Original document file not found.")
    log_audit_event(
        db,
        "SOURCE_DOCUMENT_ACCESSED",
        patient_id=doc.patient_id,
        resource_type="document",
        resource_id=doc.id,
        metadata={"filename": doc.filename, "download": True},
    )
    return FileResponse(path=doc.stored_path, filename=doc.filename, media_type=doc.mime_type or "application/octet-stream")


@router.delete("/{document_id}")
def delete_document(document_id: str, db: Session = Depends(get_db)):
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    chunk_ids = [c.id for c in db.query(DocumentChunk.id).filter(DocumentChunk.document_id == doc.id).all()]
    stored_path = doc.stored_path
    fname = doc.filename
    pid = doc.patient_id

    db.delete(doc)
    db.commit()
    delete_document_chunks_from_chroma(chunk_ids)
    if stored_path:
        Path(stored_path).unlink(missing_ok=True)
    if patient:
        recompute_missing_information(db, patient)
        recompute_conflicts(db, patient)

    log_audit_event(
        db,
        "DOCUMENT_DELETED",
        patient_id=pid,
        resource_type="document",
        resource_id=document_id,
        metadata={"filename": fname},
    )
    return {"deleted": True, "id": document_id}
