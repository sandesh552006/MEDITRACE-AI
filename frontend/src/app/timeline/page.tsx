"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, ChevronUp, Clock, FileText } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { MedicalEvent, Patient } from "@/lib/types";
import { apiFetch } from "@/lib/utils";

const EVENT_TYPES = [
  "all",
  "Consultation",
  "Diagnosis",
  "Medication",
  "Lab Report",
  "Hospitalization",
  "Surgery",
  "Discharge",
  "Follow-up",
];

export default function TimelinePage() {
  const { toast } = useApp();
  const [events, setEvents] = useState<MedicalEvent[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState("");
  const [eventType, setEventType] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (patientId) qs.set("patient_id", patientId);
      if (eventType !== "all") qs.set("event_type", eventType);
      if (dateFrom) qs.set("date_from", dateFrom);
      if (dateTo) qs.set("date_to", dateTo);
      qs.set("sort_dir", sortDir);
      const [evs, ps] = await Promise.all([
        apiFetch<MedicalEvent[]>(`/api/timeline?${qs.toString()}`),
        apiFetch<Patient[]>("/api/patients"),
      ]);
      setEvents(evs);
      setPatients(ps);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load timeline.");
    } finally {
      setLoading(false);
    }
  }, [patientId, eventType, dateFrom, dateTo, sortDir]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const verifyEvent = async (id: string, status: "verified" | "flagged") => {
    try {
      await apiFetch(`/api/timeline/${id}/verify`, {
        method: "PATCH",
        body: JSON.stringify({ verification_status: status }),
      });
      toast("Event updated", `Marked as ${status}.`, "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error.", "error");
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Patient Medical Timeline"
        subtitle="Chronological clinical events extracted strictly from source records. Undated entries are explicitly marked."
      />

      <div className="card-surface grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className="input-field">
          <option value="">All Patients</option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>{p.full_name}</option>
          ))}
        </select>
        <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="input-field">
          {EVENT_TYPES.map((t) => (
            <option key={t} value={t}>{t === "all" ? "All Event Types" : t}</option>
          ))}
        </select>
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input-field" aria-label="From date" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input-field" aria-label="To date" />
        <select value={sortDir} onChange={(e) => setSortDir(e.target.value as "asc" | "desc")} className="input-field">
          <option value="desc">Newest First</option>
          <option value="asc">Oldest First</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-72" />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-6 w-6" />}
          title="No timeline events match filters"
          description="Upload clinical documents containing dated visits, labs, surgeries, or discharges."
        />
      ) : (
        <div className="card-surface p-5 sm:p-6">
          <div className="relative border-l-2 border-brand-teal/30 pl-6 space-y-5">
            {events.map((ev) => {
              const expanded = expandedId === ev.id;
              return (
                <div key={ev.id} className="relative rounded-card border border-surface-border bg-surface-bg p-4 transition hover:border-brand-teal/40">
                  <span className="absolute -left-[31px] top-5 h-3.5 w-3.5 rounded-full border-2 border-white bg-brand-teal dark:border-surface-card" />
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge variant="teal">{ev.event_type}</StatusBadge>
                        <span className="text-xs font-semibold text-ink-primary">
                          {ev.event_date || <em className="text-amber-600">Date not documented</em>}
                        </span>
                        <Link href={`/patients/${ev.patient_id}?tab=timeline`} className="text-xs font-medium text-brand-teal hover:underline">
                          {ev.patient_name}
                        </Link>
                      </div>
                      <h3 className="font-heading text-sm font-semibold text-ink-primary">{ev.title}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge variant={ev.verification_status === "verified" ? "emerald" : ev.verification_status === "flagged" ? "red" : "slate"}>
                        {ev.verification_status}
                      </StatusBadge>
                      <button
                        onClick={() => setExpandedId(expanded ? null : ev.id)}
                        className="rounded-lg border border-surface-border bg-surface-card p-1 text-ink-secondary hover:text-ink-primary"
                        aria-label="Toggle source excerpt"
                      >
                        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-ink-secondary leading-relaxed">{ev.description}</p>

                  {expanded && (
                    <div className="mt-3 rounded-xl border border-surface-border bg-surface-card p-3 space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-brand-teal">
                        <FileText className="h-3.5 w-3.5" />
                        Source: {ev.source_filename || "Unknown"} (p.{ev.source_page || 1})
                      </div>
                      {ev.source_excerpt && (
                        <blockquote className="border-l-2 border-brand-teal/40 pl-3 italic text-ink-secondary">
                          {ev.source_excerpt}
                        </blockquote>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button onClick={() => verifyEvent(ev.id, "verified")} className="btn-secondary py-1 px-2.5 text-[11px]">
                          <CheckCircle2 className="h-3 w-3 text-brand-emerald" />
                          Mark Verified
                        </button>
                        <button onClick={() => verifyEvent(ev.id, "flagged")} className="btn-secondary py-1 px-2.5 text-[11px]">
                          Flag Date Issue
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
