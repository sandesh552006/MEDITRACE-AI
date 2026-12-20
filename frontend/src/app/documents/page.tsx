"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Download,
  Eye,
  FileText,
  GitCompareArrows,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { MedicalDocument, Patient } from "@/lib/types";
import { apiFetch, formatDate, formatFileSize } from "@/lib/utils";

const DOC_TYPES = [
  "all",
  "Clinical Notes",
  "Prescription",
  "Laboratory Report",
  "Discharge Summary",
  "Consultation Report",
  "Medical History",
  "Other",
];

function DocumentsInner() {
  const searchParams = useSearchParams();
  const { toast, confirm } = useApp();

  const [docs, setDocs] = useState<MedicalDocument[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [patientFilter, setPatientFilter] = useState(searchParams.get("patient_id") || "");

  // Upload state
  const [uploadOpen, setUploadOpen] = useState(searchParams.get("upload") === "true");
  const [uploadPatientId, setUploadPatientId] = useState(searchParams.get("patient_id") || "");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  // Preview state
  const [previewDoc, setPreviewDoc] = useState<MedicalDocument | null>(null);

  // Compare state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareResult, setCompareResult] = useState<{
    document_a: { filename: string; document_type: string; document_date: string | null; medications: Array<{ name: string; dosage: string | null; frequency: string | null; has_conflict: boolean }>; problems: Array<{ name: string; category: string }> };
    document_b: { filename: string; document_type: string; document_date: string | null; medications: Array<{ name: string; dosage: string | null; frequency: string | null; has_conflict: boolean }>; problems: Array<{ name: string; category: string }> };
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (patientFilter) qs.set("patient_id", patientFilter);
      if (typeFilter !== "all") qs.set("document_type", typeFilter);
      if (search.trim()) qs.set("search", search.trim());
      const [dList, pList] = await Promise.all([
        apiFetch<MedicalDocument[]>(`/api/documents?${qs.toString()}`),
        apiFetch<Patient[]>("/api/patients"),
      ]);
      setDocs(dList);
      setPatients(pList);
      if (!uploadPatientId && pList.length > 0) setUploadPatientId(pList[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load documents.");
    } finally {
      setLoading(false);
    }
  }, [patientFilter, typeFilter, search, uploadPatientId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadPatientId || selectedFiles.length === 0) {
      toast("Missing selection", "Choose a patient and at least one PDF, DOCX, or TXT file.", "warning");
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("patient_id", uploadPatientId);
      selectedFiles.forEach((f) => formData.append("files", f));
      const created = await apiFetch<MedicalDocument[]>("/api/documents/upload", {
        method: "POST",
        body: formData,
      });
      const failed = created.filter((d) => d.processing_status === "failed");
      if (failed.length > 0) {
        toast("Partial processing warning", `${failed[0].filename}: ${failed[0].error_message}`, "warning");
      } else {
        toast("Documents processed", `${created.length} file(s) extracted, classified, and indexed.`, "success");
      }
      setSelectedFiles([]);
      setUploadOpen(false);
      await loadData();
    } catch (err) {
      toast("Upload failed", err instanceof Error ? err.message : "Could not upload document.", "error");
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (doc: MedicalDocument) => {
    try {
      const full = await apiFetch<MedicalDocument>(`/api/documents/${doc.id}`);
      setPreviewDoc(full);
    } catch (err) {
      toast("Preview failed", err instanceof Error ? err.message : "Could not load document.", "error");
    }
  };

  const handleDelete = async (doc: MedicalDocument) => {
    const ok = await confirm({
      title: `Delete ${doc.filename}?`,
      description: "This removes the document, its indexed chunks, and entities extracted exclusively from this file.",
      confirmLabel: "Delete Document",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/documents/${doc.id}`, { method: "DELETE" });
      toast("Document deleted", doc.filename, "success");
      await loadData();
    } catch (err) {
      toast("Delete failed", err instanceof Error ? err.message : "Could not delete.", "error");
    }
  };

  const toggleCompare = (docId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(docId)) return prev.filter((id) => id !== docId);
      if (prev.length >= 2) return [prev[1], docId];
      return [...prev, docId];
    });
  };

  const runCompare = async () => {
    if (compareIds.length !== 2) return;
    try {
      const res = await apiFetch<typeof compareResult>(
        `/api/documents/compare?doc_a_id=${compareIds[0]}&doc_b_id=${compareIds[1]}`
      );
      setCompareResult(res);
    } catch (err) {
      toast("Comparison blocked", err instanceof Error ? err.message : "Select two documents from the same patient.", "warning");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Document Management"
        subtitle="Upload PDF, DOCX, or TXT records. Automatic classification, page-preserving extraction, and patient-isolated indexing."
        actions={
          <>
            {compareIds.length === 2 && (
              <button onClick={runCompare} className="btn-secondary">
                <GitCompareArrows className="h-4 w-4 text-brand-teal" />
                Compare Selected (2)
              </button>
            )}
            <button onClick={() => setUploadOpen(true)} className="btn-primary">
              <Upload className="h-4 w-4" />
              Upload Documents
            </button>
          </>
        }
      />

      {/* Upload Panel */}
      <AnimatePresence>
        {uploadOpen && (
          <motion.form
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            onSubmit={handleUpload}
            className="card-surface border-brand-teal/40 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                Upload &amp; Process Medical Records
              </h3>
              <button type="button" onClick={() => setUploadOpen(false)} className="text-ink-secondary hover:text-ink-primary">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink-primary">
                  Associate with Patient *
                </label>
                <select
                  required
                  value={uploadPatientId}
                  onChange={(e) => setUploadPatientId(e.target.value)}
                  className="input-field"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.mrn})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-ink-primary">
                  Select Files (PDF, DOCX, TXT — max 25 MB each)
                </label>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt"
                  onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
                  className="input-field py-1.5"
                />
              </div>
            </div>
            {selectedFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">
                {selectedFiles.map((f) => (
                  <StatusBadge key={f.name} variant="teal">
                    {f.name} ({formatFileSize(f.size)})
                  </StatusBadge>
                ))}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setUploadOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={uploading || selectedFiles.length === 0} className="btn-primary">
                <Upload className="h-4 w-4" />
                {uploading ? "Extracting & Indexing…" : "Upload & Process"}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Filters */}
      <div className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search filename or extracted content…"
            className="input-field pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            className="input-field w-44"
          >
            <option value="">All Patients</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="input-field w-44"
          >
            {DOC_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === "all" ? "All Document Types" : t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-64" />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No documents found"
          description="Upload synthetic PDF, DOCX, or TXT records to run automatic classification and entity extraction."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                <th className="px-4 py-3 w-10">Cmp</th>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Date / Pages</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {docs.map((d) => (
                <tr key={d.id} className="hover:bg-surface-bg/70">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={compareIds.includes(d.id)}
                      onChange={() => toggleCompare(d.id)}
                      aria-label={`Select ${d.filename} for comparison`}
                      className="rounded border-surface-border text-brand-teal focus:ring-brand-teal"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink-primary">{d.filename}</p>
                    <p className="text-[11px] text-ink-secondary">{formatFileSize(d.file_size_bytes)} • {d.file_extension.toUpperCase()}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <Link href={`/patients/${d.patient_id}`} className="font-medium text-brand-teal hover:underline">
                      {d.patient_name || d.patient_id}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge variant="teal">{d.document_type}</StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-secondary">
                    <div>{d.document_date || "Date not documented"}</div>
                    <div>{d.page_count} page(s)</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      variant={
                        d.processing_status === "processed"
                          ? "emerald"
                          : d.processing_status === "failed"
                          ? "red"
                          : "amber"
                      }
                    >
                      {d.processing_status}
                    </StatusBadge>
                    {d.error_message && (
                      <p className="mt-1 max-w-[180px] truncate text-[10px] text-red-600" title={d.error_message}>
                        {d.error_message}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => handlePreview(d)}
                        className="rounded-lg p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-brand-teal"
                        title="Preview extracted text"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <a
                        href={`/api/documents/${d.id}/download`}
                        className="rounded-lg p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                        title="Download original"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                      <button
                        onClick={() => handleDelete(d)}
                        className="rounded-lg p-1.5 text-ink-secondary hover:bg-red-50 hover:text-status-error dark:hover:bg-red-950/40"
                        title="Delete document"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Preview Modal */}
      <AnimatePresence>
        {previewDoc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="card-surface flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden shadow-card"
            >
              <div className="flex items-center justify-between border-b border-surface-border px-5 py-3.5">
                <div className="min-w-0">
                  <h3 className="truncate font-heading text-base font-semibold text-ink-primary">
                    {previewDoc.filename}
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    {previewDoc.document_type} ({Math.round(previewDoc.classification_confidence * 100)}% confidence) • {previewDoc.page_count} page(s) • {previewDoc.chunk_count || 0} indexed chunks • Uploaded {formatDate(previewDoc.uploaded_at)}
                  </p>
                </div>
                <button onClick={() => setPreviewDoc(null)} className="rounded-lg p-1 text-ink-secondary hover:bg-surface-muted">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {(previewDoc.pages_json || []).map((pg) => (
                  <div key={pg.page} className="rounded-xl border border-surface-border bg-surface-bg p-4">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-brand-teal">
                      <span>Page {pg.page}</span>
                      {pg.ocr_used && <StatusBadge variant="amber">OCR</StatusBadge>}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-ink-primary leading-relaxed">
                      {pg.text}
                    </pre>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compare Modal */}
      <AnimatePresence>
        {compareResult && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="card-surface max-h-[85vh] w-full max-w-4xl overflow-y-auto p-6 shadow-card"
            >
              <div className="mb-4 flex items-center justify-between border-b border-surface-border pb-3">
                <h3 className="font-heading text-lg font-semibold text-ink-primary">
                  Side-by-Side Document Comparison
                </h3>
                <button onClick={() => setCompareResult(null)} className="text-ink-secondary hover:text-ink-primary">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {[compareResult.document_a, compareResult.document_b].map((doc, idx) => (
                  <div key={idx} className="rounded-xl border border-surface-border bg-surface-bg p-4 space-y-3 text-xs">
                    <div>
                      <p className="font-semibold text-sm text-ink-primary break-all">{doc.filename}</p>
                      <p className="text-ink-secondary">{doc.document_type} • Date: {doc.document_date || "Not documented"}</p>
                    </div>
                    <div>
                      <h4 className="font-semibold uppercase tracking-wide text-[10px] text-brand-teal mb-1">
                        Medications
                      </h4>
                      {doc.medications.length === 0 ? (
                        <p className="text-ink-secondary">None extracted.</p>
                      ) : (
                        <ul className="space-y-1">
                          {doc.medications.map((m, i) => (
                            <li key={i} className={m.has_conflict ? "font-semibold text-red-600" : ""}>
                              • {m.name} {m.dosage || "(no dose)"} {m.frequency || ""}
                              {m.has_conflict ? " [CONFLICT]" : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h4 className="font-semibold uppercase tracking-wide text-[10px] text-brand-teal mb-1">
                        Problems / Symptoms
                      </h4>
                      {doc.problems.length === 0 ? (
                        <p className="text-ink-secondary">None extracted.</p>
                      ) : (
                        <ul className="space-y-1">
                          {doc.problems.map((pr, i) => (
                            <li key={i}>
                              • {pr.name} ({pr.category})
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-64" />}>
      <DocumentsInner />
    </Suspense>
  );
}
