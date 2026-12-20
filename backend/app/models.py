from __future__ import annotations

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    JSON,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str = "") -> str:
    raw = uuid.uuid4().hex[:10].upper()
    return f"{prefix}{raw}" if prefix else str(uuid.uuid4())


class Patient(Base):
    __tablename__ = "patients"

    id = Column(String(64), primary_key=True, default=lambda: new_id("PAT-"))
    mrn = Column(String(64), unique=True, index=True, nullable=False)
    full_name = Column(String(200), nullable=False, index=True)
    date_of_birth = Column(String(32), nullable=True)  # ISO YYYY-MM-DD when known
    gender = Column(String(64), nullable=True)
    contact_phone = Column(String(64), nullable=True)
    contact_email = Column(String(200), nullable=True)
    address = Column(Text, nullable=True)
    medical_history = Column(Text, nullable=True)
    allergies_text = Column(Text, nullable=True)
    current_medications_text = Column(Text, nullable=True)
    previous_surgeries = Column(Text, nullable=True)
    family_history = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    status = Column(String(48), nullable=False, default="active")  # active, needs_review, archived
    is_synthetic = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    documents = relationship("Document", back_populates="patient", cascade="all, delete-orphan")
    chunks = relationship("DocumentChunk", back_populates="patient", cascade="all, delete-orphan")
    summaries = relationship("ClinicalSummary", back_populates="patient", cascade="all, delete-orphan")
    events = relationship("MedicalEvent", back_populates="patient", cascade="all, delete-orphan")
    problems = relationship("Problem", back_populates="patient", cascade="all, delete-orphan")
    medications = relationship("Medication", back_populates="patient", cascade="all, delete-orphan")
    allergies = relationship("Allergy", back_populates="patient", cascade="all, delete-orphan")
    missing_items = relationship("MissingInformation", back_populates="patient", cascade="all, delete-orphan")
    conflicts = relationship("ConflictingInformation", back_populates="patient", cascade="all, delete-orphan")
    conversations = relationship("Conversation", back_populates="patient", cascade="all, delete-orphan")


class Document(Base):
    __tablename__ = "documents"

    id = Column(String(64), primary_key=True, default=lambda: new_id("DOC-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    stored_path = Column(String(512), nullable=True)
    file_extension = Column(String(16), nullable=False)
    file_size_bytes = Column(Integer, nullable=False, default=0)
    mime_type = Column(String(128), nullable=True)
    document_type = Column(String(64), nullable=False, default="Other", index=True)
    classification_confidence = Column(Float, nullable=False, default=0.0)
    extracted_text = Column(Text, nullable=True)
    pages_json = Column(JSON, nullable=True)  # list of {page: int, text: str, ocr_used: bool}
    page_count = Column(Integer, nullable=False, default=0)
    document_date = Column(String(32), nullable=True)
    processing_status = Column(String(48), nullable=False, default="pending", index=True)  # pending, processing, processed, failed
    ocr_used = Column(Boolean, nullable=False, default=False)
    error_message = Column(Text, nullable=True)
    is_synthetic = Column(Boolean, nullable=False, default=True)
    uploaded_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    processed_at = Column(DateTime(timezone=True), nullable=True)

    patient = relationship("Patient", back_populates="documents")
    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")


class DocumentChunk(Base):
    __tablename__ = "document_chunks"

    id = Column(String(64), primary_key=True, default=lambda: new_id("CHK-"))
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    page_number = Column(Integer, nullable=False, default=1)
    chunk_index = Column(Integer, nullable=False, default=0)
    section_heading = Column(String(200), nullable=True)
    content = Column(Text, nullable=False)
    embedding_json = Column(JSON, nullable=True)  # optional cached vector metadata
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    document = relationship("Document", back_populates="chunks")
    patient = relationship("Patient", back_populates="chunks")

    __table_args__ = (
        Index("ix_chunks_patient_doc", "patient_id", "document_id"),
    )


class ClinicalSummary(Base):
    __tablename__ = "clinical_summaries"

    id = Column(String(64), primary_key=True, default=lambda: new_id("SUM-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    format_type = Column(String(48), nullable=False, default="structured")  # quick, detailed, structured
    generation_mode = Column(String(48), nullable=False, default="extractive")  # gemini, extractive
    status = Column(String(48), nullable=False, default="draft", index=True)  # draft, reviewed, approved
    current_version = Column(Integer, nullable=False, default=1)
    sections_json = Column(JSON, nullable=False, default=dict)
    sources_json = Column(JSON, nullable=False, default=list)
    missing_fields_json = Column(JSON, nullable=False, default=list)
    model_name = Column(String(128), nullable=True)
    reviewed_by = Column(String(128), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    patient = relationship("Patient", back_populates="summaries")
    versions = relationship("SummaryVersion", back_populates="summary", cascade="all, delete-orphan", order_by="SummaryVersion.version_number.desc()")


class SummaryVersion(Base):
    __tablename__ = "summary_versions"

    id = Column(String(64), primary_key=True, default=lambda: new_id("VER-"))
    summary_id = Column(String(64), ForeignKey("clinical_summaries.id", ondelete="CASCADE"), nullable=False, index=True)
    version_number = Column(Integer, nullable=False)
    sections_json = Column(JSON, nullable=False, default=dict)
    change_note = Column(Text, nullable=True)
    created_by = Column(String(128), nullable=False, default="Dr. Demo Workspace")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    summary = relationship("ClinicalSummary", back_populates="versions")


class MedicalEvent(Base):
    __tablename__ = "medical_events"

    id = Column(String(64), primary_key=True, default=lambda: new_id("EVT-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True, index=True)
    event_date = Column(String(32), nullable=True, index=True)  # ISO date or null when absent in source
    date_raw = Column(String(128), nullable=True)
    event_type = Column(String(64), nullable=False, index=True)  # Consultation, Diagnosis, Medication, Lab Report, Hospitalization, Surgery, Discharge, Follow-up
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    source_filename = Column(String(255), nullable=True)
    source_page = Column(Integer, nullable=True)
    source_excerpt = Column(Text, nullable=True)
    verification_status = Column(String(48), nullable=False, default="unverified")  # unverified, verified, flagged
    date_conflict = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    patient = relationship("Patient", back_populates="events")


class Problem(Base):
    __tablename__ = "problems"

    id = Column(String(64), primary_key=True, default=lambda: new_id("PRB-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(255), nullable=False)
    category = Column(String(64), nullable=False, default="Condition")  # Condition, Symptom, Historical, Unconfirmed
    status = Column(String(48), nullable=False, default="documented")  # active, resolved, historical, unconfirmed, documented
    first_documented_date = Column(String(32), nullable=True)
    last_documented_date = Column(String(32), nullable=True)
    source_filename = Column(String(255), nullable=True)
    source_page = Column(Integer, nullable=True)
    source_excerpt = Column(Text, nullable=True)
    verification_status = Column(String(48), nullable=False, default="unverified")
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    patient = relationship("Patient", back_populates="problems")


class Medication(Base):
    __tablename__ = "medications"

    id = Column(String(64), primary_key=True, default=lambda: new_id("MED-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(200), nullable=False, index=True)
    dosage = Column(String(128), nullable=True)
    frequency = Column(String(128), nullable=True)
    route = Column(String(64), nullable=True)
    start_date = Column(String(32), nullable=True)
    end_date = Column(String(32), nullable=True)
    status = Column(String(48), nullable=False, default="documented")  # active, discontinued, historical, documented
    source_filename = Column(String(255), nullable=True)
    source_page = Column(Integer, nullable=True)
    source_excerpt = Column(Text, nullable=True)
    has_conflict = Column(Boolean, nullable=False, default=False)
    missing_fields_json = Column(JSON, nullable=False, default=list)
    verification_status = Column(String(48), nullable=False, default="unverified")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    patient = relationship("Patient", back_populates="medications")


class Allergy(Base):
    __tablename__ = "allergies"

    id = Column(String(64), primary_key=True, default=lambda: new_id("ALG-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    substance = Column(String(200), nullable=False)
    reaction = Column(String(255), nullable=True)
    severity = Column(String(64), nullable=True)
    status = Column(String(48), nullable=False, default="documented")  # documented, nkda_documented, unverified
    source_filename = Column(String(255), nullable=True)
    source_page = Column(Integer, nullable=True)
    source_excerpt = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    patient = relationship("Patient", back_populates="allergies")


class MissingInformation(Base):
    __tablename__ = "missing_information"

    id = Column(String(64), primary_key=True, default=lambda: new_id("MIS-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String(64), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    missing_field = Column(String(160), nullable=False)
    description = Column(Text, nullable=False)
    related_document = Column(String(255), nullable=True)
    severity = Column(String(32), nullable=False, default="incomplete")  # critical, incomplete, low
    status = Column(String(32), nullable=False, default="open", index=True)  # open, reviewed, resolved
    resolution_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    patient = relationship("Patient", back_populates="missing_items")


class ConflictingInformation(Base):
    __tablename__ = "conflicting_information"

    id = Column(String(64), primary_key=True, default=lambda: new_id("CNF-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    field_name = Column(String(160), nullable=False)
    category = Column(String(64), nullable=False, default="Medication Dosage")  # Medication Dosage, Date of Birth, Allergy, History
    first_value = Column(Text, nullable=False)
    first_source = Column(String(255), nullable=False)
    first_page = Column(Integer, nullable=True)
    first_date = Column(String(32), nullable=True)
    second_value = Column(Text, nullable=False)
    second_source = Column(String(255), nullable=False)
    second_page = Column(Integer, nullable=True)
    second_date = Column(String(32), nullable=True)
    severity = Column(String(32), nullable=False, default="high")  # high, medium, low
    status = Column(String(32), nullable=False, default="open", index=True)  # open, under_review, resolved
    resolution_note = Column(Text, nullable=True)
    reviewed_by = Column(String(128), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    patient = relationship("Patient", back_populates="conflicts")


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(String(64), primary_key=True, default=lambda: new_id("CNV-"))
    patient_id = Column(String(64), ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False, default="New Clinical Query")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    patient = relationship("Patient", back_populates="conversations")
    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan", order_by="Message.created_at.asc()")


class Message(Base):
    __tablename__ = "messages"

    id = Column(String(64), primary_key=True, default=lambda: new_id("MSG-"))
    conversation_id = Column(String(64), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_id = Column(String(64), nullable=False, index=True)
    role = Column(String(16), nullable=False)  # user, assistant
    content = Column(Text, nullable=False)
    sources_json = Column(JSON, nullable=False, default=list)
    generation_mode = Column(String(48), nullable=True)  # gemini, extractive, not_found, error
    grounded_score = Column(Float, nullable=True)
    latency_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    conversation = relationship("Conversation", back_populates="messages")


class EvaluationResult(Base):
    __tablename__ = "evaluation_results"

    id = Column(String(64), primary_key=True, default=lambda: new_id("EVL-"))
    run_label = Column(String(128), nullable=False)
    retrieval_backend = Column(String(128), nullable=False)
    generation_mode = Column(String(64), nullable=False)
    dataset_size = Column(Integer, nullable=False, default=0)
    extraction_accuracy = Column(Float, nullable=False, default=0.0)
    retrieval_precision = Column(Float, nullable=False, default=0.0)
    citation_accuracy = Column(Float, nullable=False, default=0.0)
    grounded_answer_rate = Column(Float, nullable=False, default=0.0)
    unsupported_claim_rate = Column(Float, nullable=False, default=0.0)
    hallucination_rate = Column(Float, nullable=False, default=0.0)
    avg_latency_ms = Column(Float, nullable=False, default=0.0)
    missing_info_accuracy = Column(Float, nullable=False, default=0.0)
    details_json = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(64), primary_key=True, default=lambda: new_id("AUD-"))
    action = Column(String(128), nullable=False, index=True)
    actor = Column(String(128), nullable=False, default="Dr. Demo Workspace")
    patient_id = Column(String(64), nullable=True, index=True)
    resource_type = Column(String(64), nullable=True)
    resource_id = Column(String(64), nullable=True)
    metadata_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)
