"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  FileText,
  Info,
  MessageSquareText,
  Search,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { motion } from "framer-motion";
import { useApp } from "@/components/app-providers";
import { ErrorBanner, SkeletonCard, StatusBadge, StatusColorForPatient } from "@/components/ui";
import { NAV_LABELS } from "@/lib/i18n";
import type { DashboardOverview } from "@/lib/types";
import { apiFetch, formatDate } from "@/lib/utils";

const CHART_COLORS = ["#0F766E", "#10B981", "#102A43", "#F59E0B", "#64748B", "#0EA5E9"];

export default function DashboardPage() {
  const router = useRouter();
  const { lang } = useApp();
  const labels = NAV_LABELS[lang];

  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Recent patients table controls
  const [tableSearch, setTableSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"full_name" | "document_count" | "updated_at">("updated_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardOverview>("/api/dashboard/overview");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load dashboard metrics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredPatients = useMemo(() => {
    if (!data) return [];
    let rows = [...data.recent_patients];
    if (statusFilter !== "all") {
      rows = rows.filter((p) => p.status === statusFilter);
    }
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      rows = rows.filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          p.mrn.toLowerCase().includes(q)
      );
    }
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "full_name") cmp = a.full_name.localeCompare(b.full_name);
      else if (sortBy === "document_count") cmp = a.document_count - b.document_count;
      else cmp = a.updated_at.localeCompare(b.updated_at);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [data, statusFilter, tableSearch, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / pageSize));
  const pagedPatients = filteredPatients.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (col: "full_name" | "document_count" | "updated_at") => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-32 animate-pulse rounded-card bg-surface-muted" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SkeletonCard className="lg:col-span-2 h-72" />
          <SkeletonCard className="h-72" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <ErrorBanner
          message={error || "Backend API unavailable. Ensure FastAPI is running on port 8000."}
          onRetry={loadData}
        />
      </div>
    );
  }

  const m = data.metrics;
  const ai = data.ai_performance;
  const llm = data.system_status.llm;

  const statCards = [
    {
      label: "Total Patients",
      value: m.total_patients,
      sub: "Synthetic demo records",
      icon: Users,
      accent: "bg-teal-50 text-brand-teal dark:bg-teal-900/40 dark:text-teal-300",
      href: "/patients",
    },
    {
      label: "Documents Processed",
      value: m.documents_processed,
      sub: `${m.total_documents} total uploaded`,
      icon: FileText,
      accent: "bg-emerald-50 text-brand-emerald dark:bg-emerald-900/40 dark:text-emerald-300",
      href: "/documents",
    },
    {
      label: "Summaries Generated",
      value: m.summaries_generated,
      sub: `${m.approved_summaries} clinician approved`,
      icon: ClipboardCheck,
      accent: "bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
      href: "/summaries",
    },
    {
      label: "Pending Reviews",
      value: m.pending_reviews,
      sub: `${m.open_missing_alerts} missing • ${m.open_conflicts} conflicts`,
      icon: ShieldAlert,
      accent: "bg-amber-50 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300",
      href: "/missing-information",
    },
  ];

  return (
    <div className="space-y-6">
      {/* A. Welcome Banner */}
      <section className="card-surface overflow-hidden p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge variant="teal">
                <Activity className="h-3 w-3" />
                Clinical Intelligence Workspace
              </StatusBadge>
              <StatusBadge variant="emerald">Synthetic Demo Data</StatusBadge>
              {!llm.api_key_configured && (
                <StatusBadge variant="amber">
                  Extractive Mode (GEMINI_API_KEY not set)
                </StatusBadge>
              )}
            </div>
            <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-ink-primary">
              {labels.welcome}
            </h2>
            <p className="text-sm sm:text-base text-ink-secondary">
              {labels.welcomeSub} Every clinical fact extracted here links back to its original document and page reference.
            </p>
          </div>

          {/* Subtle healthcare-themed visual panel */}
          <div className="flex items-center gap-3 rounded-card border border-surface-border bg-surface-bg px-4 py-3 shrink-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-teal text-white">
              <Stethoscope className="h-6 w-6" />
            </div>
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-ink-primary">Evidence-First RAG</div>
              <div className="text-ink-secondary">{data.system_status.retrieval_backend}</div>
              <div className="text-brand-teal font-medium">
                {ai ? `${ai.grounded_answer_rate}% grounded (eval run)` : "Run evaluation"}
              </div>
            </div>
          </div>
        </div>

        {/* H. Quick Actions */}
        <div className="mt-5 flex flex-wrap gap-2.5 border-t border-surface-border pt-4">
          <Link href="/patients?create=true" className="btn-primary">
            <UserPlus className="h-4 w-4" />
            Add New Patient
          </Link>
          <Link href="/documents?upload=true" className="btn-secondary">
            <Upload className="h-4 w-4 text-brand-teal" />
            Upload Medical Documents
          </Link>
          <Link href="/summaries?generate=true" className="btn-secondary">
            <FilePlus2 className="h-4 w-4 text-brand-teal" />
            Generate Summary
          </Link>
          <Link href="/assistant" className="btn-secondary">
            <MessageSquareText className="h-4 w-4 text-brand-emerald" />
            Open AI Assistant
          </Link>
        </div>
      </section>

      {/* B. Four Primary Analytics Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04, duration: 0.22 }}
              whileHover={{ y: -2 }}
            >
              <Link
                href={card.href}
                className="card-surface flex h-full flex-col justify-between p-5 transition hover:border-brand-teal/40 hover:shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                    {card.label}
                  </span>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.accent}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="font-heading text-3xl font-bold tracking-tight text-ink-primary">
                    {card.value}
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary">{card.sub}</p>
                </div>
              </Link>
            </motion.div>
          );
        })}
      </section>

      {/* D. Patient Analytics & E. Missing Information Alerts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Activity Chart */}
        <div className="card-surface p-5 lg:col-span-2 min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                Clinical Record Activity
              </h3>
              <p className="text-xs text-ink-secondary">
                Calculated from stored synthetic database timestamps (documents, summaries, patients)
              </p>
            </div>
            <StatusBadge variant="slate">Actual DB Data</StatusBadge>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.activity_series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="documents" name="Documents" fill="#0F766E" radius={[6, 6, 0, 0]} />
                <Bar dataKey="summaries" name="Summaries" fill="#10B981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="patients" name="Patients" fill="#102A43" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Missing Information Alerts */}
        <div className="card-surface flex flex-col p-5 min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-status-warning" />
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                Missing Information Alerts
              </h3>
            </div>
            <Link
              href="/missing-information"
              className="text-xs font-medium text-brand-teal hover:underline"
            >
              View all
            </Link>
          </div>
          <p className="mb-3 text-[11px] text-ink-secondary">
            Unrecorded fields are flagged for review — never interpreted as negative history.
          </p>
          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-60 pr-1">
            {data.missing_alerts.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-secondary">
                No open missing-information alerts.
              </p>
            ) : (
              data.missing_alerts.map((alert) => (
                <Link
                  key={alert.id}
                  href={`/patients/${alert.patient_id}?tab=overview`}
                  className="block rounded-xl border border-surface-border bg-surface-bg p-3 transition hover:border-amber-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-ink-primary">
                      {alert.missing_field}
                    </span>
                    <StatusBadge variant={alert.severity === "critical" ? "red" : "amber"}>
                      {alert.severity}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 text-[11px] font-medium text-brand-teal">
                    {alert.patient_name} ({alert.patient_mrn})
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-secondary">
                    {alert.description}
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {/* C. Recent Patients Table */}
      <section className="card-surface p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-heading text-base font-semibold text-ink-primary">
              Recent Patients
            </h3>
            <p className="text-xs text-ink-secondary">
              Search, filter, sort, and open isolated patient profiles
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => {
                  setTableSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter patients…"
                className="input-field py-1.5 pl-8 pr-3 text-xs w-44"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="input-field py-1.5 text-xs w-36"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="needs_review">Needs Review</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-surface-border text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                <th className="py-2.5 pr-4">Patient ID</th>
                <th className="py-2.5 pr-4">
                  <button
                    onClick={() => toggleSort("full_name")}
                    className="inline-flex items-center gap-1 hover:text-ink-primary"
                  >
                    Patient Name <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-4">Age</th>
                <th className="py-2.5 pr-4">
                  <button
                    onClick={() => toggleSort("updated_at")}
                    className="inline-flex items-center gap-1 hover:text-ink-primary"
                  >
                    Last Updated <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-4">
                  <button
                    onClick={() => toggleSort("document_count")}
                    className="inline-flex items-center gap-1 hover:text-ink-primary"
                  >
                    Documents <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {pagedPatients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-ink-secondary">
                    No matching patients.
                  </td>
                </tr>
              ) : (
                pagedPatients.map((p) => (
                  <tr
                    key={p.id}
                    className="transition hover:bg-surface-bg/80"
                  >
                    <td className="py-3 pr-4 font-mono text-xs font-medium text-ink-secondary">
                      {p.mrn}
                    </td>
                    <td className="py-3 pr-4 font-medium text-ink-primary">
                      <Link href={`/patients/${p.id}`} className="hover:text-brand-teal">
                        {p.full_name}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-xs text-ink-secondary">
                      {p.age !== null ? `${p.age} yrs` : <span className="italic text-amber-600">Not documented</span>}
                    </td>
                    <td className="py-3 pr-4 text-xs text-ink-secondary">
                      {formatDate(p.updated_at)}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-ink-primary">
                      {p.document_count}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge variant={StatusColorForPatient(p.status)}>
                        {p.status.replace("_", " ")}
                      </StatusBadge>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => router.push(`/patients/${p.id}`)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-teal hover:underline"
                      >
                        View Details <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="mt-4 flex items-center justify-between text-xs text-ink-secondary">
          <span>
            Showing {pagedPatients.length} of {filteredPatients.length} patients
          </span>
          <div className="flex items-center gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-surface-border p-1.5 hover:bg-surface-muted disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 font-medium text-ink-primary">
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-surface-border p-1.5 hover:bg-surface-muted disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* F. Recent Documents & G. AI Performance Overview */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Documents */}
        <div className="card-surface p-5 min-w-0">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-heading text-base font-semibold text-ink-primary">
              Recent Documents
            </h3>
            <Link href="/documents" className="text-xs font-medium text-brand-teal hover:underline">
              Manage all
            </Link>
          </div>
          <div className="space-y-2.5">
            {data.recent_documents.map((doc) => (
              <Link
                key={doc.id}
                href={`/patients/${doc.patient_id}?tab=documents`}
                className="flex items-center justify-between gap-3 rounded-xl border border-surface-border bg-surface-bg px-3.5 py-2.5 transition hover:border-brand-teal/40"
              >
                <div className="min-w-0 flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-brand-teal dark:bg-teal-900/40">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink-primary">
                      {doc.filename}
                    </p>
                    <p className="text-[11px] text-ink-secondary">
                      {doc.patient_mrn} • {doc.document_type} • {formatDate(doc.document_date || doc.uploaded_at)}
                    </p>
                  </div>
                </div>
                <StatusBadge
                  variant={
                    doc.processing_status === "processed"
                      ? "emerald"
                      : doc.processing_status === "failed"
                      ? "red"
                      : "amber"
                  }
                >
                  {doc.processing_status}
                </StatusBadge>
              </Link>
            ))}
          </div>
        </div>

        {/* AI Performance Overview + Doc Types */}
        <div className="card-surface p-5 min-w-0">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-brand-teal" />
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                AI Performance Overview
              </h3>
            </div>
            <Link href="/evaluation" className="text-xs font-medium text-brand-teal hover:underline">
              Evaluation suite
            </Link>
          </div>
          {ai ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Grounded Answer Rate", value: `${ai.grounded_answer_rate}%`, tone: "text-brand-emerald" },
                  { label: "Extraction Accuracy", value: `${ai.extraction_accuracy}%`, tone: "text-brand-teal" },
                  { label: "Citation Accuracy", value: `${ai.citation_accuracy}%`, tone: "text-brand-teal" },
                  { label: "Unsupported Claim Rate", value: `${ai.unsupported_claim_rate}%`, tone: ai.unsupported_claim_rate > 10 ? "text-status-error" : "text-ink-primary" },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl border border-surface-border bg-surface-bg p-3"
                  >
                    <p className="text-[11px] font-medium text-ink-secondary">{metric.label}</p>
                    <p className={`mt-1 font-heading text-2xl font-bold ${metric.tone}`}>
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-surface-bg px-3 py-2 text-[11px] text-ink-secondary">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-brand-teal" />
                <span>
                  Measured from actual evaluation run <strong>{ai.run_label}</strong> ({ai.dataset_size} synthetic test cases, avg latency {ai.avg_latency_ms} ms).
                </span>
              </div>
              {/* Compact doc breakdown */}
              <div className="mt-4 h-28 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.document_type_breakdown} layout="vertical" margin={{ left: 0, right: 12, top: 0, bottom: 0 }}>
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 10, fill: "#64748B" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ fontSize: "11px", borderRadius: "8px" }} />
                    <Bar dataKey="count" radius={[0, 5, 5, 0]}>
                      {data.document_type_breakdown.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : (
            <div className="py-10 text-center text-xs text-ink-secondary space-y-2">
              <Sparkles className="mx-auto h-6 w-6 text-brand-teal" />
              <p>No evaluation benchmark executed yet.</p>
              <Link href="/evaluation" className="btn-primary mt-2">
                Run Evaluation Suite
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
