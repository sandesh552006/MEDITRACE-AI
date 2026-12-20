"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Pill, Search, ShieldAlert } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { AllergyItem, MedicationItem, Patient } from "@/lib/types";
import { apiFetch } from "@/lib/utils";

export default function MedicationsPage() {
  const { toast } = useApp();
  const [meds, setMeds] = useState<MedicationItem[]>([]);
  const [allergies, setAllergies] = useState<AllergyItem[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState("");
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [search, setSearch] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (patientId) qs.set("patient_id", patientId);
      if (conflictsOnly) qs.set("conflicts_only", "true");
      if (search.trim()) qs.set("search", search.trim());
      const aqs = patientId ? `?patient_id=${patientId}` : "";
      const [mList, aList, pList] = await Promise.all([
        apiFetch<MedicationItem[]>(`/api/medications?${qs.toString()}`),
        apiFetch<AllergyItem[]>(`/api/medications/allergies${aqs}`),
        apiFetch<Patient[]>("/api/patients"),
      ]);
      setMeds(mList);
      setAllergies(aList);
      setPatients(pList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load medications.");
    } finally {
      setLoading(false);
    }
  }, [patientId, conflictsOnly, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const verifyMed = async (id: string) => {
    try {
      await apiFetch(`/api/medications/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ verification_status: "verified" }),
      });
      toast("Medication verified", "Updated verification status.", "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Medication & Allergy History"
        subtitle="Extracted prescriptions with source page references, missing-field flags, and cross-document dosage inconsistency alerts."
      />

      <div className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search medication name…" className="input-field pl-9" />
        </div>
        <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className="input-field w-48">
          <option value="">All Patients</option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>{p.full_name}</option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-primary cursor-pointer">
          <input
            type="checkbox"
            checked={conflictsOnly}
            onChange={(e) => setConflictsOnly(e.target.checked)}
            className="rounded border-surface-border text-brand-teal focus:ring-brand-teal"
          />
          Show dosage conflicts only
        </label>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-72" />
      ) : (
        <>
          {meds.length === 0 ? (
            <EmptyState
              icon={<Pill className="h-6 w-6" />}
              title="No medications match filters"
              description="Upload prescriptions, discharge summaries, or consultation notes to extract medication entries."
            />
          ) : (
            <div className="card-surface overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                    <th className="px-4 py-3">Medication</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Dosage</th>
                    <th className="px-4 py-3">Frequency / Route</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Source Reference</th>
                    <th className="px-4 py-3 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {meds.map((m) => (
                    <tr key={m.id} className={m.has_conflict ? "bg-red-50/40 dark:bg-red-950/20" : "hover:bg-surface-bg/70"}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-sm text-ink-primary">
                          {m.name}
                          {m.has_conflict && (
                            <Link href={`/conflicts?patient_id=${m.patient_id}`}>
                              <StatusBadge variant="red">
                                <AlertTriangle className="h-3 w-3" />
                                Dosage Conflict
                              </StatusBadge>
                            </Link>
                          )}
                        </div>
                        {m.missing_fields_json.length > 0 && (
                          <div className="mt-0.5 text-[10px] font-medium text-amber-600">
                            Missing: {m.missing_fields_json.join(", ")}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/patients/${m.patient_id}?tab=medications`} className="font-medium text-brand-teal hover:underline">
                          {m.patient_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {m.dosage || <em className="text-amber-600">Not documented</em>}
                      </td>
                      <td className="px-4 py-3">
                        <div>{m.frequency || <em className="text-amber-600">Not documented</em>}</div>
                        <div className="text-[10px] text-ink-secondary uppercase">{m.route || ""}</div>
                      </td>
                      <td className="px-4 py-3 capitalize">
                        <StatusBadge variant={m.status === "active" ? "emerald" : m.status === "discontinued" ? "slate" : "teal"}>
                          {m.status}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        <div>{m.source_filename} (p.{m.source_page || 1})</div>
                        <div className="text-[10px]">{m.start_date || "Date not documented"}</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {m.verification_status === "verified" ? (
                          <StatusBadge variant="emerald">Verified</StatusBadge>
                        ) : (
                          <button onClick={() => verifyMed(m.id)} className="btn-secondary py-1 px-2.5 text-[11px]">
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

          {/* Documented Allergies panel */}
          <div className="card-surface p-5">
            <h3 className="mb-3 flex items-center gap-2 font-heading text-base font-semibold text-ink-primary">
              <ShieldAlert className="h-4 w-4 text-status-error" />
              Documented Allergies ({allergies.length})
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {allergies.map((a) => (
                <div key={a.id} className="rounded-xl border border-surface-border bg-surface-bg p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink-primary">{a.substance}</span>
                    <StatusBadge variant={a.status === "nkda_documented" ? "emerald" : "red"}>
                      {a.status === "nkda_documented" ? "NKDA" : a.severity || "documented"}
                    </StatusBadge>
                  </div>
                  {a.reaction && <p className="text-ink-secondary">Reaction: {a.reaction}</p>}
                  <p className="text-[11px] text-ink-secondary">
                    Source: {a.source_filename} (p.{a.source_page || 1})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
