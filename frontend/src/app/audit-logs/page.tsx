"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Lock, ShieldCheck } from "lucide-react";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { AuditLogEntry } from "@/lib/types";
import { apiFetch, formatDateTime } from "@/lib/utils";

const ACTION_OPTIONS = [
  "all",
  "PATIENT_CREATED",
  "PATIENT_UPDATED",
  "PATIENT_DELETED",
  "DOCUMENT_UPLOADED",
  "DOCUMENT_DELETED",
  "SOURCE_DOCUMENT_ACCESSED",
  "SUMMARY_GENERATED",
  "SUMMARY_EDITED",
  "SUMMARY_APPROVED",
  "SUMMARY_EXPORTED_PDF",
  "AI_QUERY_SUBMITTED",
  "CONFLICT_REVIEWED",
  "MISSING_INFO_REVIEWED",
  "EVALUATION_RUN",
];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = actionFilter !== "all" ? `?action=${actionFilter}` : "";
      const data = await apiFetch<AuditLogEntry[]>(`/api/audit-logs${qs}`);
      setLogs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Audit Logs"
        subtitle="Append-only activity trail across patients, documents, summaries, AI queries, and safety reviews."
        actions={
          <StatusBadge variant="navy">
            <Lock className="h-3 w-3" />
            Protected (Read-Only)
          </StatusBadge>
        }
      />

      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4">
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="input-field w-64">
          {ACTION_OPTIONS.map((a) => (
            <option key={a} value={a}>{a === "all" ? "All Actions" : a}</option>
          ))}
        </select>
        <span className="text-xs text-ink-secondary">{logs.length} event(s) displayed</span>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-72" />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title="No audit entries found"
          description="Actions performed across MediTrace AI will appear here automatically."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-surface-bg/60">
                  <td className="px-4 py-2.5 whitespace-nowrap text-ink-secondary">
                    {formatDateTime(log.created_at)}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge variant="teal">{log.action}</StatusBadge>
                  </td>
                  <td className="px-4 py-2.5 font-medium text-ink-primary">{log.actor}</td>
                  <td className="px-4 py-2.5 font-mono">
                    {log.patient_id ? (
                      <Link href={`/patients/${log.patient_id}`} className="text-brand-teal hover:underline">
                        {log.patient_id}
                      </Link>
                    ) : (
                      <span className="text-ink-secondary">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 max-w-md font-mono text-[10px] text-ink-secondary truncate" title={JSON.stringify(log.metadata_json)}>
                    {JSON.stringify(log.metadata_json)}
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
