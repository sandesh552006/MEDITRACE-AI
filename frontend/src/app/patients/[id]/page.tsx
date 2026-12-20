"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Download,
  FilePlus2,
  FileText,
  GitCompareArrows,
  ListChecks,
  MessageSquareText,
  Pill,
  Send,
  ShieldAlert,
  Stethoscope,
  Upload,
} from "lucide-react";
import { useApp } from "@/components/app-providers";
import {
  ErrorBanner,
  SkeletonCard,
  StatusBadge,
  StatusColorForPatient,
  StatusColorForSummary,
} from "@/components/ui";
import type {
  AllergyItem,
  ChatMessage,
  ClinicalSummary,
  ConflictItem,
  MedicalDocument,
  MedicalEvent,
  MedicationItem,
  MissingInfoItem,
  Patient,
  ProblemItem,
} from "@/lib/types";
import { apiFetch, formatDate, SUMMARY_SECTION_LABELS } from "@/lib/utils";

type ProfileTab =
  | "overview"
  | "documents"
  | "summary"
  | "timeline"
  | "problems"
  | "medications"
  | "assistant";

interface BundleResponse {
  patient: Patient;
  allergies: AllergyItem[];
  missing_information: MissingInfoItem[];
  conflicts: ConflictItem[];
  counts: Record<string, number>;
}

const TABS: Array<{ id: ProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: Stethoscope },
  { id: "documents", label: "Documents", icon: FileText },
  { id: "summary", label: "Clinical Summary", icon: FilePlus2 },
  { id: "timeline", label: "Timeline", icon: Clock },
  { id: "problems", label: "Problem List", icon: ListChecks },
  { id: "medications", label: "Medication History", icon: Pill },
  { id: "assistant", label: "AI Assistant", icon: MessageSquareText },
];

export default function PatientProfilePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = String(params.id);
  const { toast } = useApp();

  const initialTab = (searchParams.get("tab") as ProfileTab) || "overview";
  const [tab, setTab] = useState<ProfileTab>(
    TABS.some((t) => t.id === initialTab) ? initialTab : "overview"
  );

  const [bundle, setBundle] = useState<BundleResponse | null>(null);
  const [documents, setDocuments] = useState<MedicalDocument[]>([]);
  const [summaries, setSummaries] = useState<ClinicalSummary[]>([]);
  const [events, setEvents] = useState<MedicalEvent[]>([]);
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [medications, setMedications] = useState<MedicationItem[]>([]);
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([]);
  const [chatConvId, setChatConvId] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, docs, sums, evs, probs, meds] = await Promise.all([
        apiFetch<BundleResponse>(`/api/patients/${patientId}/bundle`),
        apiFetch<MedicalDocument[]>(`/api/documents?patient_id=${patientId}`),
        apiFetch<ClinicalSummary[]>(`/api/summaries?patient_id=${patientId}`),
        apiFetch<MedicalEvent[]>(`/api/timeline?patient_id=${patientId}`),
        apiFetch<ProblemItem[]>(`/api/problems?patient_id=${patientId}`),
        apiFetch<MedicationItem[]>(`/api/medications?patient_id=${patientId}`),
      ]);
      setBundle(b);
      setDocuments(docs);
      setSummaries(sums);
      setEvents(evs);
      setProblems(probs);
      setMedications(meds);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load patient profile.");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleGenerateSummary = async (format_type: "quick" | "detailed" | "structured") => {
    setGenerating(true);
    try {
      await apiFetch("/api/summaries/generate", {
        method: "POST",
        body: JSON.stringify({ patient_id: patientId, format_type, use_llm: true }),
      });
      toast("Summary generated", `New ${format_type} summary created with source references.`, "success");
      await loadAll();
    } catch (err) {
      toast("Generation failed", err instanceof Error ? err.message : "Error generating summary.", "error");
    } finally {
      setGenerating(false);
    }
  };

  const handleAskAssistant = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = chatInput.trim();
    if (!q || chatLoading) return;
    setChatLoading(true);
    setChatInput("");
    try {
      const res = await apiFetch<{
        conversation_id: string;
        user_message: ChatMessage;
        assistant_message: ChatMessage;
        warning?: string | null;
      }>("/api/chat/query", {
        method: "POST",
        body: JSON.stringify({
          patient_id: patientId,
          conversation_id: chatConvId,
          question: q,
        }),
      });
      setChatConvId(res.conversation_id);
      setChatMsgs((prev) => [...prev, res.user_message, res.assistant_message]);
      if (res.warning) {
        toast("Extractive Retrieval Mode", res.warning, "info");
      }
    } catch (err) {
      toast("Query failed", err instanceof Error ? err.message : "Could not query AI assistant.", "error");
    } finally {
      setChatLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonCard className="h-28" />
        <SkeletonCard className="h-72" />
      </div>
    );
  }

  if (error || !bundle) {
    return <ErrorBanner message={error || "Patient not found."} onRetry={loadAll} />;
  }

  const p = bundle.patient;
  const openMissing = bundle.missing_information.filter((m) => m.status !== "resolved");
  const openConflicts = bundle.conflicts.filter((c) => c.status !== "resolved");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/patients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-brand-teal"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Patients
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/documents?upload=true&patient_id=${p.id}`} className="btn-secondary text-xs py-1.5">
            <Upload className="h-3.5 w-3.5" />
            Upload Document
          </Link>
          <button
            disabled={generating}
            onClick={() => handleGenerateSummary("structured")}
            className="btn-primary text-xs py-1.5"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            {generating ? "Generating…" : "Generate Summary"}
          </button>
        </div>
      </div>

      {/* Header Card */}
      <section className="card-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-teal text-lg font-bold text-white">
              {p.full_name
                .split(" ")
                .map((w) => w[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-xl font-bold text-ink-primary">{p.full_name}</h2>
                <StatusBadge variant={StatusColorForPatient(p.status)}>
                  {p.status.replace("_", " ")}
                </StatusBadge>
                <StatusBadge variant="slate">Synthetic</StatusBadge>
              </div>
              <p className="mt-1 text-xs text-ink-secondary">
                MRN: <span className="font-mono font-medium text-ink-primary">{p.mrn}</span> • DOB:{" "}
                {p.date_of_birth || "Not documented"} • Age:{" "}
                {p.age !== null ? `${p.age} yrs` : "Not documented"} • Gender:{" "}
                {p.gender || "Not documented"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {openConflicts.length > 0 && (
              <Link href={`/conflicts?patient_id=${p.id}`}>
                <StatusBadge variant="red">
                  <GitCompareArrows className="h-3 w-3" />
                  {openConflicts.length} Conflict{openConflicts.length > 1 ? "s" : ""}
                </StatusBadge>
              </Link>
            )}
            {openMissing.length > 0 && (
              <Link href={`/missing-information?patient_id=${p.id}`}>
                <StatusBadge variant="amber">
                  <AlertTriangle className="h-3 w-3" />
                  {openMissing.length} Missing Field{openMissing.length > 1 ? "s" : ""}
                </StatusBadge>
              </Link>
            )}
          </div>
        </div>

        {/* Tab Bar */}
        <div className="mt-5 flex gap-1 overflow-x-auto border-t border-surface-border pt-3">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-brand-teal text-white"
                    : "text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Tab Content */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-5">
            <div className="card-surface p-5 space-y-4">
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                Structured Profile Snapshot
              </h3>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    Medical History
                  </dt>
                  <dd className="mt-1 text-ink-primary">
                    {p.medical_history || <em className="text-amber-600">Not documented</em>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    Allergies
                  </dt>
                  <dd className="mt-1 text-ink-primary">
                    {bundle.allergies.length > 0 ? (
                      <div className="space-y-1">
                        {bundle.allergies.map((a) => (
                          <div key={a.id} className="text-xs">
                            <strong>{a.substance}</strong>
                            {a.reaction ? ` (${a.reaction})` : ""}{" "}
                            {a.source_filename && (
                              <span className="text-ink-secondary">[{a.source_filename}, p.{a.source_page || 1}]</span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : p.allergies_text ? (
                      p.allergies_text
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Not documented (do not assume No Allergies)
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    Previous Surgeries
                  </dt>
                  <dd className="mt-1 text-ink-primary">
                    {p.previous_surgeries || <em className="text-amber-600">Not documented</em>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    Family History
                  </dt>
                  <dd className="mt-1 text-ink-primary">
                    {p.family_history || <em className="text-ink-secondary">Not documented</em>}
                  </dd>
                </div>
                {p.notes && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                      Clinician Notes
                    </dt>
                    <dd className="mt-1 text-xs text-ink-secondary leading-relaxed">{p.notes}</dd>
                  </div>
                )}
              </dl>
            </div>

            {openConflicts.length > 0 && (
              <div className="card-surface border-red-200 dark:border-red-900 p-5 space-y-3">
                <h3 className="flex items-center gap-2 font-heading text-base font-semibold text-red-700 dark:text-red-300">
                  <GitCompareArrows className="h-4 w-4" />
                  Detected Contradictions
                </h3>
                {openConflicts.map((c) => (
                  <div key={c.id} className="rounded-xl border border-red-200 bg-red-50/70 dark:bg-red-950/30 dark:border-red-900 p-3 text-xs space-y-1">
                    <div className="font-semibold text-red-800 dark:text-red-200">
                      {c.field_name} ({c.category})
                    </div>
                    <p className="text-ink-primary">
                      <strong>Source A:</strong> {c.first_value} <span className="text-ink-secondary">[{c.first_source}{c.first_page ? `, p.${c.first_page}` : ""}]</span>
                    </p>
                    <p className="text-ink-primary">
                      <strong>Source B:</strong> {c.second_value} <span className="text-ink-secondary">[{c.second_source}{c.second_page ? `, p.${c.second_page}` : ""}]</span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div className="card-surface p-5">
              <h3 className="font-heading text-base font-semibold text-ink-primary mb-3">
                Missing Information
              </h3>
              {openMissing.length === 0 ? (
                <p className="text-xs text-ink-secondary">No open missing-information flags.</p>
              ) : (
                <div className="space-y-2.5">
                  {openMissing.map((m) => (
                    <div key={m.id} className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-amber-900 dark:text-amber-200">
                          {m.missing_field}
                        </span>
                        <StatusBadge variant={m.severity === "critical" ? "red" : "amber"}>
                          {m.severity}
                        </StatusBadge>
                      </div>
                      <p className="mt-1 text-ink-secondary">{m.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "documents" && (
        <div className="card-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-base font-semibold text-ink-primary">
              Patient Documents ({documents.length})
            </h3>
            <Link href={`/documents?upload=true&patient_id=${p.id}`} className="btn-primary text-xs py-1.5">
              <Upload className="h-3.5 w-3.5" />
              Upload More
            </Link>
          </div>
          {documents.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-secondary">
              No documents uploaded for this patient yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {documents.map((doc) => (
                <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-border bg-surface-bg p-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-primary">{doc.filename}</p>
                    <p className="text-xs text-ink-secondary">
                      {doc.document_type} • {doc.page_count} page(s) • Date: {doc.document_date || "Not documented"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge variant={doc.processing_status === "processed" ? "emerald" : "amber"}>
                      {doc.processing_status}
                    </StatusBadge>
                    <a
                      href={`/api/documents/${doc.id}/download`}
                      className="btn-secondary text-xs py-1 px-2.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "summary" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(["quick", "detailed", "structured"] as const).map((fmt) => (
              <button
                key={fmt}
                disabled={generating}
                onClick={() => handleGenerateSummary(fmt)}
                className="btn-secondary text-xs py-1.5 capitalize"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-brand-teal" />
                Generate {fmt} Summary
              </button>
            ))}
          </div>
          {summaries.length === 0 ? (
            <div className="card-surface p-8 text-center text-xs text-ink-secondary">
              No summaries generated yet for this patient.
            </div>
          ) : (
            summaries.map((sum) => (
              <div key={sum.id} className="card-surface p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-surface-border pb-3">
                  <div>
                    <h3 className="font-heading text-base font-semibold text-ink-primary">
                      {sum.title}
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      v{sum.current_version} • {sum.format_type} • Mode: {sum.generation_mode} • Updated {formatDate(sum.updated_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge variant={StatusColorForSummary(sum.status)}>
                      {sum.status}
                    </StatusBadge>
                    <a
                      href={`/api/summaries/${sum.id}/export-pdf`}
                      className="btn-secondary text-xs py-1 px-2.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </a>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {Object.entries(sum.sections_json).map(([k, val]) => (
                    <div key={k} className="rounded-xl border border-surface-border bg-surface-bg p-3">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-brand-teal">
                        {SUMMARY_SECTION_LABELS[k] || k}
                      </h4>
                      <pre className="mt-1.5 whitespace-pre-wrap font-sans text-xs text-ink-primary leading-relaxed">
                        {val || "Not documented"}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "timeline" && (
        <div className="card-surface p-5 space-y-4">
          <h3 className="font-heading text-base font-semibold text-ink-primary">
            Extracted Medical Timeline ({events.length})
          </h3>
          {events.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-secondary">No dated clinical events extracted yet.</p>
          ) : (
            <div className="relative border-l-2 border-brand-teal/30 pl-5 space-y-4">
              {events.map((ev) => (
                <div key={ev.id} className="relative rounded-xl border border-surface-border bg-surface-bg p-3.5">
                  <span className="absolute -left-[27px] top-4 h-3 w-3 rounded-full border-2 border-white bg-brand-teal dark:border-surface-card" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge variant="teal">{ev.event_type}</StatusBadge>
                      <span className="text-xs font-semibold text-ink-primary">
                        {ev.event_date || "Date not documented in source"}
                      </span>
                    </div>
                    <StatusBadge variant={ev.verification_status === "verified" ? "emerald" : "slate"}>
                      {ev.verification_status}
                    </StatusBadge>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-ink-primary">{ev.title}</p>
                  <p className="mt-1 text-xs text-ink-secondary">{ev.description}</p>
                  {ev.source_filename && (
                    <p className="mt-2 text-[11px] font-medium text-brand-teal">
                      Source: {ev.source_filename} (p.{ev.source_page || 1})
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "problems" && (
        <div className="card-surface p-5">
          <h3 className="mb-3 font-heading text-base font-semibold text-ink-primary">
            Extracted Problem List ({problems.length})
          </h3>
          {problems.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-secondary">No problems extracted yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-surface-border uppercase text-ink-secondary">
                    <th className="py-2 pr-3">Problem</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {problems.map((pr) => (
                    <tr key={pr.id}>
                      <td className="py-2.5 pr-3 font-semibold text-ink-primary">{pr.name}</td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge variant={pr.category === "Symptom" ? "amber" : pr.category === "Unconfirmed" ? "slate" : "teal"}>
                          {pr.category}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 pr-3 capitalize">{pr.status}</td>
                      <td className="py-2.5 text-ink-secondary">
                        {pr.source_filename} (p.{pr.source_page || 1})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "medications" && (
        <div className="card-surface p-5">
          <h3 className="mb-3 font-heading text-base font-semibold text-ink-primary">
            Medication History ({medications.length})
          </h3>
          {medications.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-secondary">No medications extracted yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-surface-border uppercase text-ink-secondary">
                    <th className="py-2 pr-3">Medication</th>
                    <th className="py-2 pr-3">Dosage</th>
                    <th className="py-2 pr-3">Frequency</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {medications.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3 font-semibold text-ink-primary">
                        {m.name}{" "}
                        {m.has_conflict && (
                          <StatusBadge variant="red" className="ml-1">
                            Conflict
                          </StatusBadge>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        {m.dosage || <em className="text-amber-600">Not documented</em>}
                      </td>
                      <td className="py-2.5 pr-3">
                        {m.frequency || <em className="text-amber-600">Not documented</em>}
                      </td>
                      <td className="py-2.5 pr-3 capitalize">{m.status}</td>
                      <td className="py-2.5 text-ink-secondary">
                        {m.source_filename} (p.{m.source_page || 1})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "assistant" && (
        <div className="card-surface flex flex-col p-5 h-[520px]">
          <div className="mb-3 flex items-center justify-between border-b border-surface-border pb-2.5">
            <div>
              <h3 className="font-heading text-sm font-semibold text-ink-primary">
                Isolated AI Assistant — {p.full_name}
              </h3>
              <p className="text-[11px] text-ink-secondary">
                Retrieval strictly restricted to MRN {p.mrn}.
              </p>
            </div>
            <Link href={`/assistant?patient_id=${p.id}`} className="text-xs font-medium text-brand-teal hover:underline">
              Full screen
            </Link>
          </div>
          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {chatMsgs.length === 0 && (
              <div className="py-8 text-center space-y-3">
                <p className="text-xs text-ink-secondary">Ask a grounded question about {p.full_name}&apos;s records:</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    "What medications are documented?",
                    "What allergies are recorded?",
                    "Are there conflicting medication entries?",
                    "What information is missing?",
                  ].map((q) => (
                    <button
                      key={q}
                      onClick={() => setChatInput(q)}
                      className="rounded-full border border-surface-border bg-surface-bg px-3 py-1 text-xs text-ink-primary hover:border-brand-teal"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chatMsgs.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-brand-teal text-white"
                      : "border border-surface-border bg-surface-bg text-ink-primary"
                  }`}
                >
                  <pre className="whitespace-pre-wrap font-sans">{msg.content}</pre>
                  {msg.sources_json?.length > 0 && (
                    <div className="mt-2 border-t border-surface-border pt-2 space-y-1 text-[10px] text-ink-secondary">
                      <div className="font-semibold text-brand-teal">Sources:</div>
                      {msg.sources_json.slice(0, 3).map((s, idx) => (
                        <div key={idx}>
                          • {s.filename} (p.{s.page_number}) — {Math.round(s.score * 100)}% match
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={handleAskAssistant} className="mt-3 flex gap-2 border-t border-surface-border pt-3">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Ask about ${p.full_name}'s clinical records…`}
              className="input-field flex-1"
            />
            <button type="submit" disabled={chatLoading || !chatInput.trim()} className="btn-primary">
              <Send className="h-4 w-4" />
              {chatLoading ? "Searching…" : "Ask"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
