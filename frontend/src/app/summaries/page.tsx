"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Download,
  Edit3,
  FilePlus2,
  History,
  Save,
  Stethoscope,
  X,
} from "lucide-react";
import { useApp } from "@/components/app-providers";
import {
  EmptyState,
  ErrorBanner,
  SectionHeader,
  SkeletonCard,
  StatusBadge,
  StatusColorForSummary,
} from "@/components/ui";
import type { ClinicalSummary, Patient } from "@/lib/types";
import { apiFetch, formatDateTime, SUMMARY_SECTION_LABELS } from "@/lib/utils";

function SummariesInner() {
  const searchParams = useSearchParams();
  const { toast } = useApp();

  const [summaries, setSummaries] = useState<ClinicalSummary[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [genPatientId, setGenPatientId] = useState(searchParams.get("patient_id") || "");
  const [genFormat, setGenFormat] = useState<"quick" | "detailed" | "structured">("structured");
  const [generating, setGenerating] = useState(false);

  const [editing, setEditing] = useState(false);
  const [draftSections, setDraftSections] = useState<Record<string, string>>({});
  const [showVersions, setShowVersions] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pid = searchParams.get("patient_id");
      const qs = pid ? `?patient_id=${pid}` : "";
      const [sList, pList] = await Promise.all([
        apiFetch<ClinicalSummary[]>(`/api/summaries${qs}`),
        apiFetch<Patient[]>("/api/patients"),
      ]);
      setSummaries(sList);
      setPatients(pList);
      if (!genPatientId && pList.length > 0) setGenPatientId(pList[0].id);
      if (!selectedId && sList.length > 0) setSelectedId(sList[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load summaries.");
    } finally {
      setLoading(false);
    }
  }, [searchParams, genPatientId, selectedId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const active = summaries.find((s) => s.id === selectedId) || summaries[0] || null;

  const handleGenerate = async () => {
    if (!genPatientId) return;
    setGenerating(true);
    try {
      const created = await apiFetch<ClinicalSummary>("/api/summaries/generate", {
        method: "POST",
        body: JSON.stringify({
          patient_id: genPatientId,
          format_type: genFormat,
          use_llm: true,
        }),
      });
      toast("Summary generated", `Mode: ${created.generation_mode}`, "success");
      setSelectedId(created.id);
      setEditing(false);
      await loadData();
    } catch (err) {
      toast("Generation failed", err instanceof Error ? err.message : "Error.", "error");
    } finally {
      setGenerating(false);
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await apiFetch(`/api/summaries/${id}/approve`, { method: "POST" });
      toast("Summary approved", "Logged in audit trail.", "success");
      await loadData();
    } catch (err) {
      toast("Approve failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  const startEdit = () => {
    if (!active) return;
    setDraftSections({ ...active.sections_json });
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!active) return;
    try {
      await apiFetch(`/api/summaries/${active.id}`, {
        method: "PUT",
        body: JSON.stringify({
          sections_json: draftSections,
          change_note: "Clinician manual review & edit",
        }),
      });
      toast("Summary saved", `Version incremented to v${active.current_version + 1}.`, "success");
      setEditing(false);
      await loadData();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Clinical Summaries"
        subtitle="Evidence-backed Quick, Detailed, and Structured patient summaries with version history, clinician approval, and PDF export."
      />

      {/* Generator Bar */}
      <div className="card-surface flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-medium text-ink-secondary">Patient</label>
          <select
            value={genPatientId}
            onChange={(e) => setGenPatientId(e.target.value)}
            className="input-field"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.mrn})
              </option>
            ))}
          </select>
        </div>
        <div className="w-full md:w-56">
          <label className="mb-1 block text-xs font-medium text-ink-secondary">Format</label>
          <select
            value={genFormat}
            onChange={(e) => setGenFormat(e.target.value as "quick" | "detailed" | "structured")}
            className="input-field"
          >
            <option value="quick">Quick Summary</option>
            <option value="detailed">Detailed Summary</option>
            <option value="structured">Structured Clinical Summary</option>
          </select>
        </div>
        <button disabled={generating || !genPatientId} onClick={handleGenerate} className="btn-primary">
          <FilePlus2 className="h-4 w-4" />
          {generating ? "Generating…" : "Generate Summary"}
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-80" />
      ) : summaries.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-6 w-6" />}
          title="No clinical summaries yet"
          description="Select a patient above and generate a traceable clinical summary."
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* List */}
          <div className="lg:col-span-4 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
            {summaries.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedId(s.id);
                  setEditing(false);
                  setShowVersions(false);
                }}
                className={`w-full text-left rounded-card border p-4 transition ${
                  active?.id === s.id
                    ? "border-brand-teal bg-teal-50/50 dark:bg-teal-950/30"
                    : "border-surface-border bg-surface-card hover:border-brand-teal/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-ink-primary line-clamp-2">{s.title}</p>
                  <StatusBadge variant={StatusColorForSummary(s.status)}>{s.status}</StatusBadge>
                </div>
                <p className="mt-1 text-xs text-ink-secondary">
                  {s.patient_name} • {s.format_type} • v{s.current_version}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Mode: <strong className="capitalize">{s.generation_mode}</strong>
                </p>
              </button>
            ))}
          </div>

          {/* Detail */}
          <div className="lg:col-span-8">
            {active && (
              <div className="card-surface p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-surface-border pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading text-lg font-bold text-ink-primary">{active.title}</h3>
                      <StatusBadge variant={StatusColorForSummary(active.status)}>{active.status}</StatusBadge>
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      <Link href={`/patients/${active.patient_id}`} className="font-medium text-brand-teal hover:underline">
                        {active.patient_name}
                      </Link>{" "}
                      • v{active.current_version} • {active.model_name} • {formatDateTime(active.updated_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setShowVersions((v) => !v)} className="btn-secondary text-xs py-1.5">
                      <History className="h-3.5 w-3.5" />
                      History ({active.versions.length})
                    </button>
                    {editing ? (
                      <>
                        <button onClick={() => setEditing(false)} className="btn-secondary text-xs py-1.5">
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                        <button onClick={saveEdit} className="btn-primary text-xs py-1.5">
                          <Save className="h-3.5 w-3.5" />
                          Save v{active.current_version + 1}
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={startEdit} className="btn-secondary text-xs py-1.5">
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        {active.status !== "approved" && (
                          <button onClick={() => handleApprove(active.id)} className="btn-primary text-xs py-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                        )}
                      </>
                    )}
                    <a
                      href={`/api/summaries/${active.id}/export-pdf`}
                      className="btn-secondary text-xs py-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export PDF
                    </a>
                  </div>
                </div>

                {showVersions && (
                  <div className="rounded-xl border border-surface-border bg-surface-bg p-3.5 space-y-2 text-xs">
                    <h4 className="font-semibold text-ink-primary">Version History</h4>
                    {active.versions.map((v) => (
                      <div key={v.id} className="flex items-center justify-between border-b border-surface-border pb-1.5 last:border-0">
                        <span>
                          <strong>v{v.version_number}</strong> — {v.change_note} ({v.created_by})
                        </span>
                        <span className="text-ink-secondary">{formatDateTime(v.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-3">
                  {Object.entries(editing ? draftSections : active.sections_json).map(([key, value]) => (
                    <div key={key} className="rounded-xl border border-surface-border bg-surface-bg p-3.5">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-brand-teal mb-1.5">
                        {SUMMARY_SECTION_LABELS[key] || key.replace(/_/g, " ")}
                      </h4>
                      {editing ? (
                        <textarea
                          rows={3}
                          value={draftSections[key] || ""}
                          onChange={(e) => setDraftSections({ ...draftSections, [key]: e.target.value })}
                          className="input-field text-xs"
                        />
                      ) : (
                        <pre className="whitespace-pre-wrap font-sans text-xs text-ink-primary leading-relaxed">
                          {value || "Not documented"}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>

                {active.sources_json.length > 0 && (
                  <div className="rounded-xl border border-surface-border p-4">
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      Source Document References ({active.sources_json.length})
                    </h4>
                    <div className="space-y-1.5 text-xs">
                      {active.sources_json.map((src, idx) => (
                        <div key={idx} className="rounded-lg bg-surface-bg px-3 py-2">
                          <span className="font-semibold text-brand-teal">
                            {src.filename} (p.{src.page_number})
                          </span>
                          <p className="mt-0.5 text-[11px] text-ink-secondary line-clamp-2">
                            {src.excerpt}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SummariesPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-64" />}>
      <SummariesInner />
    </Suspense>
  );
}
