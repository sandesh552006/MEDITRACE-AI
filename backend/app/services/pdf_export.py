from __future__ import annotations

import io
from datetime import datetime, timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..models import ClinicalSummary, Patient

SECTION_TITLES = {
    "patient_information": "1. Patient Information",
    "chief_complaints": "2. Chief Complaints",
    "present_illness": "3. Present Illness",
    "medical_history": "4. Medical History",
    "previous_surgeries": "5. Previous Surgeries",
    "allergies": "6. Allergies",
    "medication_history": "7. Medication History",
    "laboratory_findings": "8. Laboratory Findings",
    "previous_consultations": "9. Previous Consultations",
    "important_clinical_events": "10. Important Clinical Events",
    "missing_information": "11. Missing Information & Alerts",
}


def _esc(text: str) -> str:
    return (
        str(text or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\n", "<br/>")
    )


def build_summary_pdf(summary: ClinicalSummary, patient: Patient) -> bytes:
    """Render a clean, healthcare-branded PDF export of a clinical summary with source references."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=0.65 * inch,
        leftMargin=0.65 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.6 * inch,
        title=summary.title,
        author="MediTrace AI",
    )

    teal = colors.HexColor("#0F766E")
    navy = colors.HexColor("#102A43")
    slate = colors.HexColor("#1E293B")
    muted = colors.HexColor("#64748B")
    border = colors.HexColor("#E2E8F0")
    soft_bg = colors.HexColor("#F8FAFC")

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("MTTitle", parent=styles["Heading1"], fontSize=18, textColor=navy, spaceAfter=2)
    subtitle_style = ParagraphStyle("MTSub", parent=styles["Normal"], fontSize=9, textColor=teal, spaceAfter=10)
    sec_style = ParagraphStyle("MTSec", parent=styles["Heading2"], fontSize=11, textColor=teal, spaceBefore=10, spaceAfter=4)
    body_style = ParagraphStyle("MTBody", parent=styles["Normal"], fontSize=9.3, textColor=slate, leading=13.5, spaceAfter=4)
    meta_style = ParagraphStyle("MTMeta", parent=styles["Normal"], fontSize=8.5, textColor=muted, leading=11.5)
    disc_style = ParagraphStyle("MTDisc", parent=styles["Normal"], fontSize=7.5, textColor=muted, leading=10)

    story = []
    story.append(Paragraph("MediTrace AI — Clinical Summary Export", title_style))
    story.append(Paragraph("Every Patient Story. One Intelligent Summary. • Synthetic Demo Workspace", subtitle_style))

    meta_table = Table(
        [
            ["Patient", patient.full_name, "MRN", patient.mrn],
            ["Summary Format", summary.format_type.title(), "Status", summary.status.title()],
            ["Version", f"v{summary.current_version}", "Generation Mode", summary.generation_mode.title()],
            ["Exported (UTC)", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"), "Model / Engine", summary.model_name or "MediTrace"],
        ],
        colWidths=[1.1 * inch, 2.35 * inch, 1.15 * inch, 2.35 * inch],
    )
    meta_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), soft_bg),
        ("BOX", (0, 0), (-1, -1), 0.75, border),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, border),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("TEXTCOLOR", (0, 0), (-1, -1), slate),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="100%", thickness=1, color=border))

    sections = summary.sections_json or {}
    for key, val in sections.items():
        heading = SECTION_TITLES.get(key, key.replace("_", " ").title())
        story.append(Paragraph(heading, sec_style))
        story.append(Paragraph(_esc(str(val or "Not documented")), body_style))

    # Source citations section
    sources = summary.sources_json or []
    if sources:
        story.append(Spacer(1, 10))
        story.append(HRFlowable(width="100%", thickness=1, color=border))
        story.append(Paragraph("Referenced Source Documents", sec_style))
        for idx, s in enumerate(sources[:15], start=1):
            fname = s.get("filename", "Unknown")
            pnum = s.get("page_number", 1)
            excerpt = str(s.get("excerpt", ""))[:200]
            story.append(Paragraph(f"{idx}. <b>{_esc(fname)}</b> (p.{pnum}): {_esc(excerpt)}", meta_style))

    story.append(Spacer(1, 14))
    story.append(HRFlowable(width="100%", thickness=0.75, color=border))
    story.append(Paragraph(
        "Clinical Safety Notice: MediTrace AI retrieves and structures information from documented records to support authorized "
        "healthcare professionals. It does not provide independent diagnoses. Missing information is explicitly flagged and must never "
        "be interpreted as a confirmed negative finding. Verify all clinical decisions against original source documents.",
        disc_style,
    ))

    doc.build(story)
    return buffer.getvalue()
