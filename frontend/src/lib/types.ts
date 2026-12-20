export interface Patient {
  id: string;
  mrn: string;
  full_name: string;
  date_of_birth: string | null;
  age: number | null;
  gender: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  address: string | null;
  medical_history: string | null;
  allergies_text: string | null;
  current_medications_text: string | null;
  previous_surgeries: string | null;
  family_history: string | null;
  notes: string | null;
  status: string;
  document_count: number;
  summary_count: number;
  open_missing_count: number;
  open_conflict_count: number;
  is_synthetic: boolean;
  created_at: string;
  updated_at: string;
}

export interface MedicalDocument {
  id: string;
  patient_id: string;
  patient_name: string | null;
  filename: string;
  file_extension: string;
  file_size_bytes: number;
  mime_type: string | null;
  document_type: string;
  classification_confidence: number;
  page_count: number;
  document_date: string | null;
  processing_status: string;
  ocr_used: boolean;
  error_message: string | null;
  is_synthetic: boolean;
  uploaded_at: string;
  processed_at: string | null;
  extracted_text?: string | null;
  pages_json?: Array<{ page: number; text: string; ocr_used: boolean }> | null;
  chunk_count?: number;
}

export interface SummaryVersion {
  id: string;
  version_number: number;
  sections_json: Record<string, string>;
  change_note: string | null;
  created_by: string;
  created_at: string;
}

export interface ClinicalSummary {
  id: string;
  patient_id: string;
  patient_name: string | null;
  title: string;
  format_type: "quick" | "detailed" | "structured";
  generation_mode: string;
  status: "draft" | "reviewed" | "approved";
  current_version: number;
  sections_json: Record<string, string>;
  sources_json: Array<{ filename: string; document_id?: string; page_number: number; excerpt: string }>;
  missing_fields_json: string[];
  model_name: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  versions: SummaryVersion[];
}

export interface MedicalEvent {
  id: string;
  patient_id: string;
  patient_name: string | null;
  document_id: string | null;
  event_date: string | null;
  date_raw: string | null;
  event_type: string;
  title: string;
  description: string;
  source_filename: string | null;
  source_page: number | null;
  source_excerpt: string | null;
  verification_status: string;
  date_conflict: boolean;
  created_at: string;
}

export interface ProblemItem {
  id: string;
  patient_id: string;
  patient_name: string | null;
  document_id: string | null;
  name: string;
  category: string;
  status: string;
  first_documented_date: string | null;
  last_documented_date: string | null;
  source_filename: string | null;
  source_page: number | null;
  source_excerpt: string | null;
  verification_status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MedicationItem {
  id: string;
  patient_id: string;
  patient_name: string | null;
  document_id: string | null;
  name: string;
  dosage: string | null;
  frequency: string | null;
  route: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  source_filename: string | null;
  source_page: number | null;
  source_excerpt: string | null;
  has_conflict: boolean;
  missing_fields_json: string[];
  verification_status: string;
  created_at: string;
}

export interface AllergyItem {
  id: string;
  patient_id: string;
  document_id: string | null;
  substance: string;
  reaction: string | null;
  severity: string | null;
  status: string;
  source_filename: string | null;
  source_page: number | null;
  source_excerpt: string | null;
}

export interface MissingInfoItem {
  id: string;
  patient_id: string;
  patient_name: string | null;
  patient_mrn: string | null;
  document_id: string | null;
  missing_field: string;
  description: string;
  related_document: string | null;
  severity: string;
  status: string;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ConflictItem {
  id: string;
  patient_id: string;
  patient_name: string | null;
  patient_mrn: string | null;
  field_name: string;
  category: string;
  first_value: string;
  first_source: string;
  first_page: number | null;
  first_date: string | null;
  second_value: string;
  second_source: string;
  second_page: number | null;
  second_date: string | null;
  severity: string;
  status: string;
  resolution_note: string | null;
  reviewed_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface SourceCitation {
  chunk_id: string;
  document_id: string;
  filename: string;
  page_number: number;
  section_heading: string | null;
  excerpt: string;
  score: number;
}

export interface ChatConversation {
  id: string;
  patient_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  patient_id: string;
  role: "user" | "assistant";
  content: string;
  sources_json: SourceCitation[];
  generation_mode: string | null;
  grounded_score: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface EvaluationRun {
  id: string;
  run_label: string;
  retrieval_backend: string;
  generation_mode: string;
  dataset_size: number;
  extraction_accuracy: number;
  retrieval_precision: number;
  citation_accuracy: number;
  grounded_answer_rate: number;
  unsupported_claim_rate: number;
  hallucination_rate: number;
  avg_latency_ms: number;
  missing_info_accuracy: number;
  details_json: Array<{
    category: string;
    patient_mrn: string;
    question: string;
    expected: string;
    generation_mode: string;
    grounded_score: number;
    source_count: number;
    latency_ms: number;
    passed: boolean;
  }>;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actor: string;
  patient_id: string | null;
  resource_type: string | null;
  resource_id: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface DashboardOverview {
  metrics: {
    total_patients: number;
    documents_processed: number;
    total_documents: number;
    summaries_generated: number;
    approved_summaries: number;
    pending_reviews: number;
    open_missing_alerts: number;
    open_conflicts: number;
  };
  recent_patients: Array<{
    id: string;
    mrn: string;
    full_name: string;
    age: number | null;
    gender: string | null;
    status: string;
    document_count: number;
    updated_at: string;
    is_synthetic: boolean;
  }>;
  recent_documents: Array<{
    id: string;
    patient_id: string;
    patient_mrn: string;
    filename: string;
    document_type: string;
    processing_status: string;
    uploaded_at: string;
    document_date: string | null;
  }>;
  missing_alerts: Array<{
    id: string;
    patient_id: string;
    patient_name: string;
    patient_mrn: string;
    missing_field: string;
    description: string;
    severity: string;
    related_document: string | null;
    status: string;
  }>;
  activity_series: Array<{
    month: string;
    documents: number;
    summaries: number;
    patients: number;
  }>;
  document_type_breakdown: Array<{ name: string; count: number }>;
  ai_performance: {
    id: string;
    run_label: string;
    dataset_size: number;
    grounded_answer_rate: number;
    extraction_accuracy: number;
    citation_accuracy: number;
    unsupported_claim_rate: number;
    hallucination_rate: number;
    avg_latency_ms: number;
    missing_info_accuracy: number;
    created_at: string;
  } | null;
  system_status: {
    llm: {
      provider: string;
      model: string;
      api_key_configured: boolean;
      active_mode: string;
      configuration_note: string;
    };
    retrieval_backend: string;
    synthetic_demo_workspace: boolean;
  };
}
