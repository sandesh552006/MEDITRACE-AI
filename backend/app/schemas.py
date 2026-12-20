from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from pydantic import BaseModel, Field


# --- Patient Schemas ---
class PatientBase(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=200)
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    address: Optional[str] = None
    medical_history: Optional[str] = None
    allergies_text: Optional[str] = None
    current_medications_text: Optional[str] = None
    previous_surgeries: Optional[str] = None
    family_history: Optional[str] = None
    notes: Optional[str] = None
    status: str = "active"


class PatientCreate(PatientBase):
    mrn: Optional[str] = None


class PatientUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=1, max_length=200)
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    address: Optional[str] = None
    medical_history: Optional[str] = None
    allergies_text: Optional[str] = None
    current_medications_text: Optional[str] = None
    previous_surgeries: Optional[str] = None
    family_history: Optional[str] = None
    notes: Optional[str] = None
    status: Optional[str] = None


class PatientOut(PatientBase):
    id: str
    mrn: str
    age: Optional[int] = None
    document_count: int = 0
    summary_count: int = 0
    open_missing_count: int = 0
    open_conflict_count: int = 0
    is_synthetic: bool = True
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# --- Document Schemas ---
class DocumentOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    filename: str
    file_extension: str
    file_size_bytes: int
    mime_type: Optional[str] = None
    document_type: str
    classification_confidence: float
    page_count: int
    document_date: Optional[str] = None
    processing_status: str
    ocr_used: bool
    error_message: Optional[str] = None
    is_synthetic: bool = True
    uploaded_at: datetime
    processed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class DocumentDetailOut(DocumentOut):
    extracted_text: Optional[str] = None
    pages_json: Optional[list[dict[str, Any]]] = None
    chunk_count: int = 0


# --- Summary Schemas ---
class SummaryGenerateRequest(BaseModel):
    patient_id: str
    format_type: str = Field("structured", pattern="^(quick|detailed|structured)$")
    title: Optional[str] = None
    use_llm: bool = True


class SummaryUpdateRequest(BaseModel):
    title: Optional[str] = None
    sections_json: dict[str, Any]
    change_note: Optional[str] = "Clinician edit"


class SummaryVersionOut(BaseModel):
    id: str
    version_number: int
    sections_json: dict[str, Any]
    change_note: Optional[str] = None
    created_by: str
    created_at: datetime

    model_config = {"from_attributes": True}


class SummaryOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    title: str
    format_type: str
    generation_mode: str
    status: str
    current_version: int
    sections_json: dict[str, Any]
    sources_json: list[dict[str, Any]]
    missing_fields_json: list[str]
    model_name: Optional[str] = None
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    versions: list[SummaryVersionOut] = []

    model_config = {"from_attributes": True}


# --- Timeline / Events ---
class MedicalEventOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    document_id: Optional[str] = None
    event_date: Optional[str] = None
    date_raw: Optional[str] = None
    event_type: str
    title: str
    description: str
    source_filename: Optional[str] = None
    source_page: Optional[int] = None
    source_excerpt: Optional[str] = None
    verification_status: str
    date_conflict: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}


class EventVerifyRequest(BaseModel):
    verification_status: str = Field(..., pattern="^(unverified|verified|flagged)$")


# --- Problem List ---
class ProblemOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    document_id: Optional[str] = None
    name: str
    category: str
    status: str
    first_documented_date: Optional[str] = None
    last_documented_date: Optional[str] = None
    source_filename: Optional[str] = None
    source_page: Optional[int] = None
    source_excerpt: Optional[str] = None
    verification_status: str
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ProblemUpdateRequest(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    status: Optional[str] = None
    verification_status: Optional[str] = None
    notes: Optional[str] = None


# --- Medications & Allergies ---
class MedicationOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    document_id: Optional[str] = None
    name: str
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    route: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    status: str
    source_filename: Optional[str] = None
    source_page: Optional[int] = None
    source_excerpt: Optional[str] = None
    has_conflict: bool
    missing_fields_json: list[str]
    verification_status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class MedicationUpdateRequest(BaseModel):
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    route: Optional[str] = None
    status: Optional[str] = None
    verification_status: Optional[str] = None


class AllergyOut(BaseModel):
    id: str
    patient_id: str
    document_id: Optional[str] = None
    substance: str
    reaction: Optional[str] = None
    severity: Optional[str] = None
    status: str
    source_filename: Optional[str] = None
    source_page: Optional[int] = None
    source_excerpt: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Missing Info ---
class MissingInfoOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    patient_mrn: Optional[str] = None
    document_id: Optional[str] = None
    missing_field: str
    description: str
    related_document: Optional[str] = None
    severity: str
    status: str
    resolution_note: Optional[str] = None
    created_at: datetime
    resolved_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class StatusUpdateRequest(BaseModel):
    status: str
    resolution_note: Optional[str] = None


# --- Conflicts ---
class ConflictOut(BaseModel):
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    patient_mrn: Optional[str] = None
    field_name: str
    category: str
    first_value: str
    first_source: str
    first_page: Optional[int] = None
    first_date: Optional[str] = None
    second_value: str
    second_source: str
    second_page: Optional[int] = None
    second_date: Optional[str] = None
    severity: str
    status: str
    resolution_note: Optional[str] = None
    reviewed_by: Optional[str] = None
    created_at: datetime
    resolved_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


# --- Chat / RAG ---
class ChatQueryRequest(BaseModel):
    patient_id: str
    conversation_id: Optional[str] = None
    question: str = Field(..., min_length=1, max_length=2000)
    language: str = "en"


class SourceCitation(BaseModel):
    chunk_id: str
    document_id: str
    filename: str
    page_number: int
    section_heading: Optional[str] = None
    excerpt: str
    score: float


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    patient_id: str
    role: str
    content: str
    sources_json: list[dict[str, Any]]
    generation_mode: Optional[str] = None
    grounded_score: Optional[float] = None
    latency_ms: Optional[int] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationOut(BaseModel):
    id: str
    patient_id: str
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int = 0

    model_config = {"from_attributes": True}


class ChatResponseOut(BaseModel):
    conversation_id: str
    user_message: MessageOut
    assistant_message: MessageOut
    sources: list[SourceCitation]
    warning: Optional[str] = None


# --- Evaluation ---
class EvaluationOut(BaseModel):
    id: str
    run_label: str
    retrieval_backend: str
    generation_mode: str
    dataset_size: int
    extraction_accuracy: float
    retrieval_precision: float
    citation_accuracy: float
    grounded_answer_rate: float
    unsupported_claim_rate: float
    hallucination_rate: float
    avg_latency_ms: float
    missing_info_accuracy: float
    details_json: list[dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Audit Logs ---
class AuditLogOut(BaseModel):
    id: str
    action: str
    actor: str
    patient_id: Optional[str] = None
    resource_type: Optional[str] = None
    resource_id: Optional[str] = None
    metadata_json: dict[str, Any]
    created_at: datetime

    model_config = {"from_attributes": True}
