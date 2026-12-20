"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, Info, Play, XCircle } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "@/components/app-providers";
import { EmptyState, ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { EvaluationRun } from "@/lib/types";
import { apiFetch, formatDateTime } from "@/lib/utils";

export default function EvaluationPage() {
  const { toast } = useApp();
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<EvaluationRun[]>("/api/evaluation");
      setRuns(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load evaluation runs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunEval = async () => {
    setRunning(true);
    try {
      const ev = await apiFetch<EvaluationRun>(
        `/api/evaluation/run?run_label=${encodeURIComponent("Manual Grounding Benchmark")}`,
        { method: "POST" }
      );
      toast("Evaluation complete", `${ev.dataset_size} test cases scored (${ev.grounded_answer_rate}% grounded).`, "success");
      await loadData();
    } catch (err) {
      toast("Evaluation failed", err instanceof Error ? err.message : "Error.", "error");
    } finally {
      setRunning(false);
    }
  };

  const latest = runs[0] || null;
  const chartData = latest
    ? [
        { metric: "Extraction", value: latest.extraction_accuracy },
        { metric: "Retrieval", value: latest.retrieval_precision },
        { metric: "Citations", value: latest.citation_accuracy },
        { metric: "Grounded", value: latest.grounded_answer_rate },
        { metric: "Missing Det.", value: latest.missing_info_accuracy },
        { metric: "Unsupported", value: latest.unsupported_claim_rate },
        { metric: "Hallucination", value: latest.hallucination_rate },
      ]
    : [];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="AI Evaluation Dashboard"
        subtitle="Measured reliability, grounding, citation accuracy, and hallucination rates calculated from real benchmark runs — never random percentages."
        actions={
          <button onClick={handleRunEval} disabled={running} className="btn-primary">
            <Play className="h-4 w-4" />
            {running ? "Running Benchmark…" : "Run Evaluation Suite"}
          </button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {loading ? (
        <SkeletonCard className="h-80" />
      ) : !latest ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="No evaluation runs yet"
          description="Run the synthetic evaluation suite to measure actual retrieval, extraction, citation, and refusal performance."
          action={
            <button onClick={handleRunEval} disabled={running} className="btn-primary">
              Run Evaluation Suite
            </button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-surface-border bg-surface-card px-4 py-3 text-xs text-ink-secondary">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-brand-teal shrink-0" />
              <span>
                Latest Run: <strong className="text-ink-primary">{latest.run_label}</strong> • Dataset size:{" "}
                <strong className="text-ink-primary">{latest.dataset_size} verified cases</strong> • Retrieval:{" "}
                <strong className="text-ink-primary">{latest.retrieval_backend}</strong> • Mode:{" "}
                <strong className="capitalize text-ink-primary">{latest.generation_mode}</strong>
              </span>
            </div>
            <span>{formatDateTime(latest.created_at)}</span>
          </div>

          {/* 8 Primary Metrics */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Extraction Accuracy", value: `${latest.extraction_accuracy}%`, tone: "text-brand-teal" },
              { label: "Retrieval Precision", value: `${latest.retrieval_precision}%`, tone: "text-brand-teal" },
              { label: "Citation Accuracy", value: `${latest.citation_accuracy}%`, tone: "text-brand-emerald" },
              { label: "Grounded Answer Rate", value: `${latest.grounded_answer_rate}%`, tone: "text-brand-emerald" },
              { label: "Unsupported Claim Rate", value: `${latest.unsupported_claim_rate}%`, tone: latest.unsupported_claim_rate > 10 ? "text-status-error" : "text-ink-primary" },
              { label: "Hallucination Rate", value: `${latest.hallucination_rate}%`, tone: latest.hallucination_rate > 0 ? "text-status-error" : "text-brand-emerald" },
              { label: "Response Latency (Avg)", value: `${latest.avg_latency_ms} ms`, tone: "text-ink-primary" },
              { label: "Missing Info Detection", value: `${latest.missing_info_accuracy}%`, tone: "text-brand-teal" },
            ].map((k) => (
              <div key={k.label} className="card-surface p-4">
                <p className="text-[11px] font-medium text-ink-secondary">{k.label}</p>
                <p className={`mt-1.5 font-heading text-2xl font-bold ${k.tone}`}>{k.value}</p>
              </div>
            ))}
          </div>

          {/* Recharts Metric Breakdown */}
          <div className="card-surface p-5">
            <h3 className="mb-4 font-heading text-base font-semibold text-ink-primary">
              Benchmark Metric Comparison (%)
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: "10px", fontSize: "12px" }} />
                  <Bar dataKey="value" fill="#0F766E" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Detailed Test Cases */}
          <div className="card-surface overflow-x-auto">
            <div className="border-b border-surface-border px-5 py-3.5">
              <h3 className="font-heading text-base font-semibold text-ink-primary">
                Evaluation Test Cases ({latest.details_json.length})
              </h3>
              <p className="text-xs text-ink-secondary">
                Includes single-doc factual, multi-doc conflict, lab retrieval, missing-info checks, and absent-fact refusal tests.
              </p>
            </div>
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-surface-border bg-surface-bg text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Question</th>
                  <th className="px-4 py-3">Expected</th>
                  <th className="px-4 py-3">Grounding</th>
                  <th className="px-4 py-3">Latency</th>
                  <th className="px-4 py-3 text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {latest.details_json.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3 font-medium text-ink-primary">{row.category}</td>
                    <td className="px-4 py-3 font-mono text-ink-secondary">{row.patient_mrn}</td>
                    <td className="px-4 py-3 max-w-xs text-ink-primary">{row.question}</td>
                    <td className="px-4 py-3 text-ink-secondary">{row.expected}</td>
                    <td className="px-4 py-3">{row.grounded_score}% ({row.source_count} src)</td>
                    <td className="px-4 py-3">{row.latency_ms} ms</td>
                    <td className="px-4 py-3 text-right">
                      <StatusBadge variant={row.passed ? "emerald" : "red"}>
                        {row.passed ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        {row.passed ? "PASS" : "FAIL"}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
