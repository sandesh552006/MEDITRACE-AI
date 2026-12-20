"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { MissingInfoItem } from "@/lib/types";
import { apiFetch } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "critical", label: "Critical Review" },
  { id: "incomplete", label: "Incomplete" },
  { id: "resolved", label: "Resolved" },
];

function MissingInfoInner() {
  const searchParams = useSearchParams();
  const { toast } = useApp();
  const [items, setItems] = useState<MissingInfoItem[]>([]);
  const [filterBy, setFilterBy] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("filter_by", filterBy);
      const pid = searchParams.get("patient_id");
      if (pid) qs.set("patient_id", pid);
      const data = await apiFetch<MissingInfoItem[]>(`/api/missing-info?${qs.toString()}`);
      setItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load missing information alerts.");
    } finally {
      setLoading(false);
    }
  }, [filterBy, searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateStatus = async (id: string, status: "reviewed" | "resolved") => {
    try {
      await apiFetch(`/api/missing-info/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          resolution_note: status === "resolved" ? "Verified/resolved by clinician reviewer" : "Marked for follow-up",
        }),
      });
      toast("Alert updated", `Marked as ${status}.`, "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Missing Information Detection"
        subtitle="Automatically identifies absent or incomplete clinical documentation."
      />

      <div className="flex items-start gap-2.5 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <span>
          <strong>Clinical Safety Rule:</strong> Missing information must never be interpreted as a confirmed negative finding. For example, <em>&quot;Allergy information not documented&quot;</em> does <strong>not</strong> mean <em>&quot;No allergies&quot;</em>.
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilterBy(f.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition ${
              filterBy === f.id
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
      ) : items.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="h-6 w-6" />}
          title="No missing-information alerts"
          description="All items matching this filter are currently resolved."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Missing Field</th>
                <th className="px-4 py-3">Related Document</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-surface-bg/70">
                  <td className="px-4 py-3">
                    <Link href={`/patients/${item.patient_id}`} className="font-semibold text-brand-teal hover:underline">
                      {item.patient_name}
                    </Link>
                    <div className="text-[10px] font-mono text-ink-secondary">{item.patient_mrn}</div>
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <div className="font-semibold text-ink-primary">{item.missing_field}</div>
                    <div className="mt-0.5 text-[11px] text-ink-secondary">{item.description}</div>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">
                    {item.related_document || "Patient Profile"}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge variant={item.severity === "critical" ? "red" : "amber"}>
                      {item.severity}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge variant={item.status === "resolved" ? "emerald" : item.status === "reviewed" ? "teal" : "slate"}>
                      {item.status}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {item.status !== "resolved" ? (
                      <div className="inline-flex gap-1.5">
                        {item.status === "open" && (
                          <button onClick={() => updateStatus(item.id, "reviewed")} className="btn-secondary py-1 px-2.5 text-[11px]">
                            Review
                          </button>
                        )}
                        <button onClick={() => updateStatus(item.id, "resolved")} className="btn-primary py-1 px-2.5 text-[11px]">
                          <CheckCircle2 className="h-3 w-3" />
                          Resolve
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-brand-emerald font-medium">Resolved</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function MissingInformationPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-64" />}>
      <MissingInfoInner />
    </Suspense>
  );
}
