"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ListChecks, Search } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { Patient, ProblemItem } from "@/lib/types";
import { apiFetch } from "@/lib/utils";

export default function ProblemsPage() {
  const { toast } = useApp();
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (patientId) qs.set("patient_id", patientId);
      if (category !== "all") qs.set("category", category);
      if (status !== "all") qs.set("status", status);
      if (search.trim()) qs.set("search", search.trim());
      const [pr, ps] = await Promise.all([
        apiFetch<ProblemItem[]>(`/api/problems?${qs.toString()}`),
        apiFetch<Patient[]>("/api/patients"),
      ]);
      setProblems(pr);
      setPatients(ps);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load problem list.");
    } finally {
      setLoading(false);
    }
  }, [patientId, category, status, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateProblem = async (id: string, patch: Partial<ProblemItem>) => {
    try {
      await apiFetch(`/api/problems/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast("Problem updated", "Clinician review saved to audit trail.", "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Problem Lists"
        subtitle="Automatically extracted conditions, symptoms, historical entries, and unconfirmed diagnoses. Symptoms are never promoted to confirmed diagnoses."
      />

      <div className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search problem or symptom…" className="input-field pl-9" />
        </div>
        <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className="input-field w-44">
          <option value="">All Patients</option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>{p.full_name}</option>
          ))}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field w-40">
          <option value="all">All Categories</option>
          <option value="Condition">Condition</option>
          <option value="Symptom">Symptom</option>
          <option value="Historical">Historical</option>
          <option value="Unconfirmed">Unconfirmed</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-field w-40">
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="resolved">Resolved</option>
          <option value="historical">Historical</option>
          <option value="unconfirmed">Unconfirmed</option>
          <option value="documented">Documented</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-72" />
      ) : problems.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-6 w-6" />}
          title="No problems extracted"
          description="Upload clinical notes or consultation reports to extract documented medical problems."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                <th className="px-4 py-3">Problem</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Source Reference</th>
                <th className="px-4 py-3 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {problems.map((pr) => (
                <tr key={pr.id} className="hover:bg-surface-bg/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-sm text-ink-primary">{pr.name}</div>
                    {pr.source_excerpt && (
                      <div className="mt-0.5 max-w-xs truncate text-[11px] text-ink-secondary" title={pr.source_excerpt}>
                        {pr.source_excerpt}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/patients/${pr.patient_id}?tab=problems`} className="font-medium text-brand-teal hover:underline">
                      {pr.patient_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      variant={
                        pr.category === "Condition"
                          ? "teal"
                          : pr.category === "Symptom"
                          ? "amber"
                          : pr.category === "Unconfirmed"
                          ? "slate"
                          : "navy"
                      }
                    >
                      {pr.category}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={pr.status}
                      onChange={(e) => updateProblem(pr.id, { status: e.target.value })}
                      className="rounded-lg border border-surface-border bg-surface-card px-2 py-1 text-xs"
                    >
                      <option value="active">active</option>
                      <option value="documented">documented</option>
                      <option value="historical">historical</option>
                      <option value="resolved">resolved</option>
                      <option value="unconfirmed">unconfirmed</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">
                    <div>First: {pr.first_documented_date || "Not documented"}</div>
                    <div>Last: {pr.last_documented_date || "Not documented"}</div>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">
                    {pr.source_filename} (p.{pr.source_page || 1})
                  </td>
                  <td className="px-4 py-3 text-right">
                    {pr.verification_status === "verified" ? (
                      <StatusBadge variant="emerald">Verified</StatusBadge>
                    ) : (
                      <button
                        onClick={() => updateProblem(pr.id, { verification_status: "verified" })}
                        className="btn-secondary py-1 px-2.5 text-[11px]"
                      >
                        <CheckCircle2 className="h-3 w-3 text-brand-emerald" />
                        Verify
                      </button>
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
