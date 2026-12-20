"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Info,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/app-providers";
import { SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { ChatConversation, ChatMessage, Patient } from "@/lib/types";
import { apiFetch, formatDateTime } from "@/lib/utils";

const SUGGESTED_QUESTIONS = [
  "Summarize this patient's medical history.",
  "What medications are documented?",
  "When was the last consultation?",
  "What allergies are recorded?",
  "What medical conditions appear in the records?",
  "Are there conflicting medication entries?",
  "What information is missing?",
];

function AssistantInner() {
  const searchParams = useSearchParams();
  const { toast, lang } = useApp();

  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientId, setPatientId] = useState(searchParams.get("patient_id") || "");
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [bannerWarning, setBannerWarning] = useState<string | null>(null);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiFetch<Patient[]>("/api/patients").then((ps) => {
      setPatients(ps);
      if (!patientId && ps.length > 0) setPatientId(ps[0].id);
    }).catch(() => {});
  }, [patientId]);

  const loadConversations = useCallback(async () => {
    if (!patientId) return;
    try {
      const list = await apiFetch<ChatConversation[]>(`/api/chat/conversations?patient_id=${patientId}`);
      setConversations(list);
    } catch {
      // ignore
    }
  }, [patientId]);

  useEffect(() => {
    setActiveConvId(null);
    setMessages([]);
    loadConversations();
  }, [patientId, loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const openConversation = async (id: string) => {
    setActiveConvId(id);
    try {
      const msgs = await apiFetch<ChatMessage[]>(`/api/chat/conversations/${id}/messages`);
      setMessages(msgs);
    } catch (err) {
      toast("Load failed", err instanceof Error ? err.message : "Could not load conversation.", "error");
    }
  };

  const deleteConv = async (id: string) => {
    try {
      await apiFetch(`/api/chat/conversations/${id}`, { method: "DELETE" });
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      await loadConversations();
    } catch {
      toast("Delete failed", "Could not delete conversation.", "error");
    }
  };

  const sendQuery = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || !patientId || loading) return;
    setLoading(true);
    setInput("");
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
          conversation_id: activeConvId,
          question: q,
          language: lang,
        }),
      });
      setActiveConvId(res.conversation_id);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      setBannerWarning(res.warning || null);
      await loadConversations();
    } catch (err) {
      toast("Query failed", err instanceof Error ? err.message : "AI query failed.", "error");
    } finally {
      setLoading(false);
    }
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    toast("Copied", "Response copied to clipboard.", "success");
  };

  const selectedPatient = patients.find((p) => p.id === patientId);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="AI Clinical Assistant"
        subtitle="Patient-isolated Retrieval-Augmented Generation with verbatim source excerpts and page citations."
        actions={
          <div className="flex items-center gap-2">
            <select
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="input-field w-56"
              aria-label="Select patient"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.mrn})
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                setActiveConvId(null);
                setMessages([]);
              }}
              className="btn-secondary py-2 text-xs"
            >
              <MessageSquarePlus className="h-4 w-4" />
              New Chat
            </button>
          </div>
        }
      />

      {bannerWarning && (
        <div className="flex items-start gap-2 rounded-card border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{bannerWarning}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 min-h-[600px]">
        {/* History sidebar */}
        <aside className="card-surface p-3 lg:col-span-3 flex flex-col max-h-[620px]">
          <div className="mb-2 flex items-center gap-2 px-2 py-1 text-xs font-semibold text-ink-secondary uppercase tracking-wider">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-emerald" />
            Chat History
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5">
            {conversations.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-ink-secondary">
                No conversations yet for this patient.
              </p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs cursor-pointer transition ${
                    activeConvId === c.id
                      ? "bg-teal-50 text-brand-teal dark:bg-teal-950/40"
                      : "hover:bg-surface-muted text-ink-primary"
                  }`}
                  onClick={() => openConversation(c.id)}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.title}</p>
                    <p className="text-[10px] text-ink-secondary">{c.message_count} msgs • {formatDateTime(c.updated_at)}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteConv(c.id);
                    }}
                    className="opacity-60 hover:opacity-100 text-ink-secondary hover:text-status-error p-1"
                    title="Delete conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Main Chat Panel */}
        <section className="card-surface flex flex-col lg:col-span-9 max-h-[620px] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border px-5 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-teal text-white">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink-primary">
                  {selectedPatient ? selectedPatient.full_name : "Select a patient"}
                </h3>
                <p className="text-[11px] text-ink-secondary">
                  {selectedPatient
                    ? `Isolated context: ${selectedPatient.mrn} • ${selectedPatient.document_count} indexed doc(s)`
                    : "Choose a patient to start"}
                </p>
              </div>
            </div>
            <StatusBadge variant="emerald">Patient Isolation Active</StatusBadge>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-4">
                <Bot className="mx-auto h-10 w-10 text-brand-teal/80" />
                <div>
                  <h4 className="font-heading text-base font-semibold text-ink-primary">
                    Ask an evidence-based question
                  </h4>
                  <p className="mt-1 text-xs text-ink-secondary max-w-md mx-auto">
                    MediTrace retrieves strictly from the selected patient&apos;s documents and refuses to answer when records lack supporting evidence.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      onClick={() => sendQuery(q)}
                      className="rounded-full border border-surface-border bg-surface-bg px-3 py-1.5 text-xs text-ink-primary transition hover:border-brand-teal hover:text-brand-teal"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl p-4 text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-brand-teal text-white"
                        : "border border-surface-border bg-surface-bg text-ink-primary"
                    }`}
                  >
                    <pre className="whitespace-pre-wrap font-sans">{msg.content}</pre>

                    {msg.role === "assistant" && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-2.5 text-[11px] text-ink-secondary">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge variant={msg.generation_mode === "gemini" ? "emerald" : msg.generation_mode === "not_found" ? "amber" : "teal"}>
                            {msg.generation_mode || "extractive"}
                          </StatusBadge>
                          {msg.grounded_score !== null && (
                            <span>Grounding: {Math.round(msg.grounded_score * 100)}%</span>
                          )}
                          {msg.latency_ms !== null && <span>• {msg.latency_ms} ms</span>}
                        </div>
                        <button
                          onClick={() => copyText(msg.content)}
                          className="inline-flex items-center gap-1 hover:text-brand-teal"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                      </div>
                    )}

                    {/* Source Citation Cards */}
                    {msg.sources_json && msg.sources_json.length > 0 && (
                      <div className="mt-3 space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-teal">
                          Source Citations ({msg.sources_json.length})
                        </div>
                        {msg.sources_json.map((src) => {
                          const key = `${msg.id}-${src.chunk_id}`;
                          const open = expandedSources[key];
                          return (
                            <div
                              key={key}
                              className="rounded-xl border border-surface-border bg-surface-card p-2.5 text-[11px]"
                            >
                              <button
                                onClick={() => setExpandedSources((p) => ({ ...p, [key]: !p[key] }))}
                                className="flex w-full items-center justify-between gap-2 text-left"
                              >
                                <span className="flex items-center gap-1.5 font-semibold text-ink-primary truncate">
                                  <FileText className="h-3.5 w-3.5 text-brand-teal shrink-0" />
                                  {src.filename} (p.{src.page_number})
                                </span>
                                <span className="flex items-center gap-1 shrink-0 text-ink-secondary">
                                  {Math.round(src.score * 100)}%
                                  {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                </span>
                              </button>
                              {open && (
                                <p className="mt-2 border-t border-surface-border pt-2 text-ink-secondary leading-relaxed">
                                  {src.excerpt}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl border border-surface-border bg-surface-bg px-4 py-3 text-xs text-ink-secondary animate-pulse">
                  Retrieving patient-isolated evidence chunks…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery();
            }}
            className="flex gap-2 border-t border-surface-border p-4"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about documented conditions, medications, labs, conflicts, or missing info…"
              className="input-field flex-1"
            />
            <button type="submit" disabled={loading || !input.trim() || !patientId} className="btn-primary">
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

export default function AssistantPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-96" />}>
      <AssistantInner />
    </Suspense>
  );
}
