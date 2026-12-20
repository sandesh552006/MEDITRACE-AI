"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, GitCompareArrows, ShieldAlert } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { ConflictItem } from "@/lib/types";
import { apiFetch } from "@/lib/utils";

function ConflictsInner() {
  const searchParams = useSearchParams();
  const { toast } = useApp();
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      const pid = searchParams.get("patient_id");
      if (pid) qs.set("patient_id", pid);
      const data = await apiFetch<ConflictItem[]>(`/api/conflicts?${qs.toString()}`);
      setConflicts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conflicts.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateConflict = async (id: string, status: "under_review" | "resolved") => {
    try {
      await apiFetch(`/api/conflicts/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          resolution_note: status === "resolved" ? "Reconciled manually by clinician (original sources preserved)" : "Under clinical review",
        }),
      });
      toast("Conflict updated", `Status set to ${status.replace("_", " ")}.`, "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Conflict Detection Engine"
        subtitle="Flags contradictory medication dosages, allergy records, and DOBs across documents without overwriting original sources."
      />

      <div className="flex flex-wrap gap-2">
        {[
          { id: "all", label: "All" },
          { id: "open", label: "Open" },
          { id: "under_review", label: "Under Review" },
          { id: "resolved", label: "Resolved" },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setStatusFilter(f.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
              statusFilter === f.id
                ? "border-brand-teal bg-brand-teal text-white"
                : "border-surface-border bg-surface-card text-ink-primary hover:border-brand-teal"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-64" />
      ) : conflicts.length === 0 ? (
        <EmptyState
          icon={<GitCompareArrows className="h-6 w-6" />}
          title="No conflicting entries found"
          description="Cross-document checks found no contradictions matching this filter."
        />
      ) : (
        <div className="space-y-4">
          {conflicts.map((c) => (
            <div key={c.id} className="card-surface p-5 space-y-4 border-l-4 border-l-status-error">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-status-error" />
                    <h3 className="font-heading text-base font-semibold text-ink-primary">{c.field_name}</h3>
                    <StatusBadge variant="red">{c.category}</StatusBadge>
                    <StatusBadge variant={c.status === "resolved" ? "emerald" : c.status === "under_review" ? "amber" : "slate"}>
                      {c.status.replace("_", " ")}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Patient:{" "}
                    <Link href={`/patients/${c.patient_id}`} className="font-semibold text-brand-teal hover:underline">
                      {c.patient_name} ({c.patient_mrn})
                    </Link>
                  </p>
                </div>

                {c.status !== "resolved" && (
                  <div className="flex gap-2">
                    <button onClick={() => updateConflict(c.id, "under_review")} className="btn-secondary text-xs py-1.5">
                      Mark Reviewing
                    </button>
                    <button onClick={() => updateConflict(c.id, "resolved")} className="btn-primary text-xs py-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Reconciled
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-surface-border bg-surface-bg p-3.5 text-xs space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                    First Recorded Entry
                  </div>
                  <div className="text-sm font-semibold text-ink-primary">{c.first_value}</div>
                  <div className="text-ink-secondary">
                    Source: {c.first_source} {c.first_page ? `(p.${c.first_page})` : ""}
                  </div>
                  <div className="text-[11px] text-ink-secondary">
                    Date: {c.first_date || "Not documented"}
                  </div>
                </div>
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 p-3.5 text-xs space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-red-700 dark:text-red-300">
                    Conflicting Entry
                  </div>
                  <div className="text-sm font-semibold text-ink-primary">{c.second_value}</div>
                  <div className="text-ink-secondary">
                    Source: {c.second_source} {c.second_page ? `(p.${c.second_page})` : ""}
                  </div>
                  <div className="text-[11px] text-ink-secondary">
                    Date: {c.second_date || "Not documented"}
                  </div>
                </div>
              </div>
              {c.resolution_note && (
                <p className="text-[11px] text-ink-secondary italic">
                  Reviewer note: {c.resolution_note} ({c.reviewed_by || "Demo MD"})
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ConflictsPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-64" />}>
      <ConflictsInner />
    </Suspense>
  );
}
