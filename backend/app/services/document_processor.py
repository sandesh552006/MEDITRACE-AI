from __future__ import annotations

import io
import re
import shutil
from pathlib import Path
from typing import Any, Optional

# Graceful optional imports
try:
    import fitz  # PyMuPDF
except ImportError:
    fitz = None

try:
    from pypdf import PdfReader
except ImportError:
    PdfReader = None

try:
    import docx  # python-docx
except ImportError:
    docx = None

try:
    import pytesseract
    from PIL import Image
except ImportError:
    pytesseract = None
    Image = None


ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt"}

CLASSIFICATION_RULES: list[tuple[str, list[str]]] = [
    ("Discharge Summary", ["discharge summary", "date of discharge", "hospital course", "discharge diagnosis", "condition at discharge", "discharge medications"]),
    ("Laboratory Report", ["laboratory report", "lab report", "reference range", "specimen", "hemoglobin", "hba1c", "creatinine", "wbc", "platelet", "lipid panel", "cbc", "blood glucose"]),
    ("Prescription", ["prescription", "rx", "sig:", "refills", "dispense", "take one tablet", "take 1 tablet", "prescribed by", "medication order"]),
    ("Consultation Report", ["consultation", "reason for referral", "consulting physician", "specialist note", "cardiology", "endocrinology", "pulmonology", "orthopedics"]),
    ("Medical History", ["past medical history", "medical history summary", "family history", "social history", "immunization history", "surgical history"]),
    ("Clinical Notes", ["progress note", "soap note", "chief complaint", "history of present illness", "subjective:", "objective:", "assessment:", "plan:", "follow-up note", "visit note", "clinic note"]),
]

SECTION_PATTERNS = [
    r"^(?:CHIEF COMPLAINT|HISTORY OF PRESENT ILLNESS|PRESENT ILLNESS|PAST MEDICAL HISTORY|MEDICAL HISTORY|ALLERGIES|MEDICATIONS?|CURRENT MEDICATIONS?|DISCHARGE MEDICATIONS?|LAB(?:ORATORY)? (?:RESULTS?|FINDINGS?)|PHYSICAL EXAM(?:INATION)?|ASSESSMENT(?: AND PLAN)?|PLAN|IMPRESSION|HOSPITAL COURSE|DISCHARGE DIAGNOSIS|SURGICAL HISTORY|PREVIOUS SURGERIES|FAMILY HISTORY|FOLLOW-?UP|CONSULTATION NOTE|DIAGNOS(?:IS|ES)|VITAL SIGNS|PROBLEMS?)\s*:?\s*$",
]
SECTION_REGEX = re.compile("|".join(SECTION_PATTERNS), re.IGNORECASE)


def is_tesseract_available() -> bool:
    if pytesseract is None:
        return False
    return shutil.which("tesseract") is not None


def get_ocr_status() -> dict[str, Any]:
    return {
        "pymupdf_installed": fitz is not None,
        "pypdf_installed": PdfReader is not None,
        "python_docx_installed": docx is not None,
        "pytesseract_installed": pytesseract is not None,
        "tesseract_binary_found": is_tesseract_available(),
    }


def classify_document(text: str, filename: str = "") -> tuple[str, float]:
    """Classify medical document type using weighted keyword evidence."""
    combined = f"{filename}\n{text[:6000]}".lower()
    if not combined.strip():
        return "Other", 0.0

    scores: dict[str, int] = {}
    for doc_type, keywords in CLASSIFICATION_RULES:
        score = 0
        for kw in keywords:
            if kw in combined:
                # Extra weight if in filename or first 500 chars
                if kw in filename.lower():
                    score += 3
                elif kw in text[:500].lower():
                    score += 2
                else:
                    score += 1
        if score > 0:
            scores[doc_type] = score

    if not scores:
        return "Other", 0.35

    best_type, best_score = max(scores.items(), key=lambda x: x[1])
    total = sum(scores.values())
    confidence = round(min(0.98, max(0.45, best_score / max(total, 1) * 0.85 + min(best_score, 5) * 0.05)), 2)
    return best_type, confidence


def extract_document_date(text: str) -> Optional[str]:
    """Extract primary document date (ISO YYYY-MM-DD) only when explicitly present."""
    # Prefer labeled dates
    labeled = re.search(
        r"(?:date of visit|visit date|report date|date of service|admission date|discharge date|date)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})",
        text[:2000],
        re.IGNORECASE,
    )
    if labeled:
        parsed = normalize_date_str(labeled.group(1))
        if parsed:
            return parsed

    iso_match = re.search(r"\b(20\d{2}|19\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b", text[:2000])
    if iso_match:
        return iso_match.group(0)
    return None


def normalize_date_str(raw: str) -> Optional[str]:
    """Parse common date formats into ISO YYYY-MM-DD. Returns None if ambiguous/invalid."""
    from datetime import datetime

    raw = raw.strip().replace(".", "")
    formats = [
        "%Y-%m-%d",
        "%m/%d/%Y",
        "%d/%m/%Y",
        "%m-%d-%Y",
        "%d-%m-%Y",
        "%B %d, %Y",
        "%b %d, %Y",
        "%B %d %Y",
        "%b %d %Y",
        "%d %B %Y",
        "%d %b %Y",
    ]
    for fmt in formats:
        try:
            dt = datetime.strptime(raw, fmt)
            if 1900 <= dt.year <= 2035:
                return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def extract_pages_from_file(file_path: Path, extension: str) -> tuple[list[dict[str, Any]], bool]:
    """Extract text page-by-page preserving page numbers. Returns (pages, ocr_used)."""
    ext = extension.lower()
    if ext == ".txt":
        raw = file_path.read_text(encoding="utf-8", errors="replace")
        # Split on explicit form-feed page markers if present
        segments = raw.split("\f")
        pages = []
        for idx, seg in enumerate(segments, start=1):
            cleaned = seg.strip()
            if cleaned:
                pages.append({"page": idx, "text": cleaned, "ocr_used": False})
        if not pages:
            raise ValueError("The uploaded TXT document appears to be empty.")
        return pages, False

    if ext == ".docx":
        if docx is None:
            raise RuntimeError("python-docx is not installed on the server.")
        document = docx.Document(str(file_path))
        lines: list[str] = []
        for p in document.paragraphs:
            if p.text.strip():
                lines.append(p.text.strip())
        for table in document.tables:
            for row in table.rows:
                row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                if row_text:
                    lines.append(row_text)
        joined = "\n".join(lines).strip()
        if not joined:
            raise ValueError("The uploaded DOCX document contains no readable text.")
        # Group long DOCX content into logical ~2500-char pages
        pages = []
        chunk_size = 2500
        if len(joined) <= chunk_size:
            pages.append({"page": 1, "text": joined, "ocr_used": False})
        else:
            start = 0
            page_num = 1
            while start < len(joined):
                end = min(len(joined), start + chunk_size)
                if end < len(joined):
                    nl = joined.rfind("\n", start, end)
                    if nl > start + 500:
                        end = nl
                pages.append({"page": page_num, "text": joined[start:end].strip(), "ocr_used": False})
                start = end
                page_num += 1
        return pages, False

    if ext == ".pdf":
        pages: list[dict[str, Any]] = []
        any_ocr = False
        if fitz is not None:
            try:
                pdf_doc = fitz.open(str(file_path))
            except Exception as exc:
                raise ValueError(f"Unable to open PDF (corrupted or password-protected): {exc}") from exc
            try:
                if len(pdf_doc) == 0:
                    raise ValueError("The uploaded PDF contains zero pages.")
                for i, page in enumerate(pdf_doc, start=1):
                    text = page.get_text("text").strip()
                    ocr_page = False
                    if len(text) < 20 and is_tesseract_available() and Image is not None:
                        try:
                            pix = page.get_pixmap(dpi=200)
                            img = Image.open(io.BytesIO(pix.tobytes("png")))
                            ocr_text = pytesseract.image_to_string(img).strip()
                            if ocr_text:
                                text = ocr_text
                                ocr_page = True
                                any_ocr = True
                        except Exception:
                            pass
                    pages.append({"page": i, "text": text, "ocr_used": ocr_page})
            finally:
                pdf_doc.close()
        elif PdfReader is not None:
            try:
                reader = PdfReader(str(file_path))
            except Exception as exc:
                raise ValueError(f"Unable to read PDF: {exc}") from exc
            for i, page in enumerate(reader.pages, start=1):
                text = (page.extract_text() or "").strip()
                pages.append({"page": i, "text": text, "ocr_used": False})
        else:
            raise RuntimeError("Neither PyMuPDF nor pypdf is installed on the server.")

        non_empty = [p for p in pages if p["text"].strip()]
        if not non_empty:
            if not is_tesseract_available():
                raise ValueError(
                    "No selectable text was found in this PDF (it may be scanned). "
                    "Install Tesseract OCR on the host to extract text from scanned PDFs."
                )
            raise ValueError("No readable text could be extracted from this PDF.")
        return pages, any_ocr

    raise ValueError(f"Unsupported file extension '{ext}'. Supported formats: PDF, DOCX, TXT.")


def chunk_pages(
    pages: list[dict[str, Any]],
    *,
    target_chars: int = 850,
    overlap_chars: int = 120,
) -> list[dict[str, Any]]:
    """Split extracted pages into overlapping semantic chunks preserving page numbers and section headings."""
    chunks: list[dict[str, Any]] = []
    chunk_index = 0
    current_section = "General"

    for page_obj in pages:
        page_num = int(page_obj.get("page", 1))
        text = (page_obj.get("text") or "").strip()
        if not text:
            continue

        paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
        buffer = ""
        buffer_section = current_section

        def _flush(buf: str, sec: str) -> None:
            nonlocal chunk_index
            cleaned = buf.strip()
            if not cleaned:
                return
            chunks.append({
                "page_number": page_num,
                "chunk_index": chunk_index,
                "section_heading": sec,
                "content": cleaned,
            })
            chunk_index += 1

        for para in paragraphs:
            first_line = para.splitlines()[0].strip()
            if SECTION_REGEX.match(first_line):
                current_section = first_line.rstrip(":").strip().title()
                if not buffer:
                    buffer_section = current_section
            # Also detect inline "Section: ..." header
            inline_hdr = re.match(
                r"^(Chief Complaint|History of Present Illness|Past Medical History|Medical History|Allergies|Medications|Current Medications|Discharge Medications|Laboratory Findings|Lab Results|Assessment|Plan|Impression|Hospital Course|Previous Surgeries|Family History|Follow-?up)\s*:",
                first_line,
                re.IGNORECASE,
            )
            if inline_hdr and not buffer:
                current_section = inline_hdr.group(1).strip().title()
                buffer_section = current_section

            if len(buffer) + len(para) + 2 <= target_chars:
                buffer = f"{buffer}\n\n{para}" if buffer else para
            else:
                if buffer:
                    _flush(buffer, buffer_section)
                    tail = buffer[-overlap_chars:].strip() if overlap_chars > 0 and len(buffer) > overlap_chars else ""
                    buffer = f"{tail}\n\n{para}".strip() if tail else para
                    buffer_section = current_section
                else:
                    # Single paragraph exceeds target_chars — slice cleanly
                    start = 0
                    while start < len(para):
                        end = min(len(para), start + target_chars)
                        _flush(para[start:end], current_section)
                        if end >= len(para):
                            break
                        start = max(start + 1, end - overlap_chars)
                    buffer = ""
                    buffer_section = current_section

        if buffer:
            _flush(buffer, buffer_section)

    return chunks
