"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Edit3,
  Mic,
  MicOff,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useApp } from "@/components/app-providers";
import {
  EmptyState,
  ErrorBanner,
  SectionHeader,
  SkeletonCard,
  StatusBadge,
  StatusColorForPatient,
} from "@/components/ui";
import type { Patient } from "@/lib/types";
import { apiFetch, formatDate } from "@/lib/utils";

const EMPTY_FORM = {
  full_name: "",
  mrn: "",
  date_of_birth: "",
  gender: "",
  contact_phone: "",
  contact_email: "",
  medical_history: "",
  allergies_text: "",
  current_medications_text: "",
  previous_surgeries: "",
  family_history: "",
  notes: "",
  status: "active",
};

function PatientsInner() {
  const searchParams = useSearchParams();
  const { toast, confirm } = useApp();

  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("updated_at");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter !== "all") qs.set("status", statusFilter);
      qs.set("sort_by", sortBy);
      const data = await apiFetch<Patient[]>(`/api/patients?${qs.toString()}`);
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load patients.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sortBy]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  useEffect(() => {
    if (searchParams.get("create") === "true") {
      openCreate();
    }
  }, [searchParams]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    setForm({
      full_name: p.full_name,
      mrn: p.mrn,
      date_of_birth: p.date_of_birth || "",
      gender: p.gender || "",
      contact_phone: p.contact_phone || "",
      contact_email: p.contact_email || "",
      medical_history: p.medical_history || "",
      allergies_text: p.allergies_text || "",
      current_medications_text: p.current_medications_text || "",
      previous_surgeries: p.previous_surgeries || "",
      family_history: p.family_history || "",
      notes: p.notes || "",
      status: p.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.full_name.trim()) {
      toast("Validation error", "Full name is required.", "warning");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        mrn: form.mrn.trim() || undefined,
        date_of_birth: form.date_of_birth || null,
        gender: form.gender || null,
        contact_phone: form.contact_phone || null,
        contact_email: form.contact_email || null,
        medical_history: form.medical_history || null,
        allergies_text: form.allergies_text || null,
        current_medications_text: form.current_medications_text || null,
        previous_surgeries: form.previous_surgeries || null,
        family_history: form.family_history || null,
        notes: form.notes || null,
        status: form.status,
      };
      if (editing) {
        await apiFetch(`/api/patients/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast("Patient updated", `${form.full_name} saved and missing-info alerts recomputed.`, "success");
      } else {
        await apiFetch("/api/patients", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast("Patient created", `${form.full_name} added to synthetic workspace.`, "success");
      }
      setModalOpen(false);
      await loadPatients();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Could not save patient.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Patient) => {
    const ok = await confirm({
      title: `Delete ${p.full_name}?`,
      description: `This permanently deletes patient ${p.mrn} along with all uploaded documents, extracted entities, summaries, and chat history.`,
      confirmLabel: "Delete Patient",
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/patients/${p.id}`, { method: "DELETE" });
      toast("Patient deleted", `${p.full_name} removed.`, "success");
      await loadPatients();
    } catch (err) {
      toast("Delete failed", err instanceof Error ? err.message : "Could not delete patient.", "error");
    }
  };

  // Voice-to-Clinical Notes helper using browser SpeechRecognition API
  const toggleVoiceNote = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      toast("Voice input unavailable", "Use Chrome or Edge for Web Speech dictation.", "warning");
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    try {
      const rec = new Rec();
      rec.lang = "en-US";
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript) {
          setForm((prev) => ({
            ...prev,
            notes: prev.notes ? `${prev.notes} ${transcript}` : transcript,
          }));
          toast("Dictation captured", "Added spoken text to clinical notes.", "success");
        }
      };
      rec.onerror = () => {
        setListening(false);
        toast("Dictation error", "Microphone permission denied or unavailable.", "error");
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Patient Management"
        subtitle="Manage isolated synthetic patient profiles. Missing fields are never assumed to be negative."
        actions={
          <button onClick={openCreate} className="btn-primary">
            <UserPlus className="h-4 w-4" />
            Add New Patient
          </button>
        }
      />

      {/* Toolbar */}
      <div className="card-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, MRN, or medical history…"
            className="input-field pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input-field w-40"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="needs_review">Needs Review</option>
            <option value="archived">Archived</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="input-field w-40"
          >
            <option value="updated_at">Sort: Last Updated</option>
            <option value="full_name">Sort: Name</option>
            <option value="mrn">Sort: Patient ID</option>
          </select>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadPatients} />}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : patients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No patients found"
          description="Create a synthetic patient profile to upload records, generate summaries, and query with AI."
          action={
            <button onClick={openCreate} className="btn-primary">
              <UserPlus className="h-4 w-4" />
              Add First Patient
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {patients.map((p) => (
            <motion.div
              key={p.id}
              whileHover={{ y: -2 }}
              className="card-surface flex flex-col justify-between p-5 transition hover:border-brand-teal/40 hover:shadow-card"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] font-medium text-ink-secondary">
                      {p.mrn}
                    </span>
                    <h3 className="truncate font-heading text-base font-semibold text-ink-primary">
                      {p.full_name}
                    </h3>
                  </div>
                  <StatusBadge variant={StatusColorForPatient(p.status)}>
                    {p.status.replace("_", " ")}
                  </StatusBadge>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-secondary">
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider">Age</span>
                    <span className="font-medium text-ink-primary">
                      {p.age !== null ? `${p.age} yrs` : <em className="text-amber-600">Not documented</em>}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider">Gender</span>
                    <span className="font-medium text-ink-primary">
                      {p.gender || <em className="text-ink-secondary">Not documented</em>}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider">Documents</span>
                    <span className="font-medium text-ink-primary">{p.document_count}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider">Updated</span>
                    <span className="font-medium text-ink-primary">{formatDate(p.updated_at)}</span>
                  </div>
                </div>

                {(p.open_missing_count > 0 || p.open_conflict_count > 0) && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {p.open_missing_count > 0 && (
                      <StatusBadge variant="amber">
                        <AlertTriangle className="h-3 w-3" />
                        {p.open_missing_count} missing
                      </StatusBadge>
                    )}
                    {p.open_conflict_count > 0 && (
                      <StatusBadge variant="red">
                        {p.open_conflict_count} conflict{p.open_conflict_count > 1 ? "s" : ""}
                      </StatusBadge>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-surface-border pt-3">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openEdit(p)}
                    className="rounded-lg p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
                    title="Edit patient"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(p)}
                    className="rounded-lg p-1.5 text-ink-secondary hover:bg-red-50 hover:text-status-error dark:hover:bg-red-950/40"
                    title="Delete patient"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <Link
                  href={`/patients/${p.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-teal hover:underline"
                >
                  Open Profile <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 overflow-y-auto"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              onSubmit={handleSave}
              className="card-surface w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-card my-auto"
            >
              <div className="flex items-center justify-between border-b border-surface-border pb-3 mb-4">
                <div>
                  <h3 className="font-heading text-lg font-semibold text-ink-primary">
                    {editing ? "Edit Patient Profile" : "Add Synthetic Patient"}
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    Leave fields blank if unknown — MediTrace will flag missing items instead of assuming negatives.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg p-1 text-ink-secondary hover:bg-surface-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Full Name *
                  </label>
                  <input
                    required
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    className="input-field"
                    placeholder="e.g., Ananya Kulkarni"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Patient ID / MRN (auto if blank)
                  </label>
                  <input
                    disabled={Boolean(editing)}
                    value={form.mrn}
                    onChange={(e) => setForm({ ...form, mrn: e.target.value })}
                    className="input-field disabled:opacity-60"
                    placeholder="MT-2026-XXXX"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={form.date_of_birth}
                    onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Gender
                  </label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="input-field"
                  >
                    <option value="">Not documented</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Non-binary">Non-binary</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Contact Phone
                  </label>
                  <input
                    value={form.contact_phone}
                    onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                    className="input-field"
                    placeholder="+91-..."
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="input-field"
                  >
                    <option value="active">Active</option>
                    <option value="needs_review">Needs Review</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Medical History
                  </label>
                  <textarea
                    rows={2}
                    value={form.medical_history}
                    onChange={(e) => setForm({ ...form, medical_history: e.target.value })}
                    className="input-field"
                    placeholder="Documented chronic conditions (leave blank if unknown)"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Allergies
                  </label>
                  <input
                    value={form.allergies_text}
                    onChange={(e) => setForm({ ...form, allergies_text: e.target.value })}
                    className="input-field"
                    placeholder="Leave blank if not documented"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Current Medications
                  </label>
                  <input
                    value={form.current_medications_text}
                    onChange={(e) => setForm({ ...form, current_medications_text: e.target.value })}
                    className="input-field"
                    placeholder="Comma-separated list"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-ink-primary">
                    Previous Surgeries
                  </label>
                  <input
                    value={form.previous_surgeries}
                    onChange={(e) => setForm({ ...form, previous_surgeries: e.target.value })}
                    className="input-field"
                    placeholder="Leave blank if unknown"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-ink-primary">
                      Clinical Notes (Supports Voice Dictation)
                    </label>
                    <button
                      type="button"
                      onClick={toggleVoiceNote}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                        listening
                          ? "border-red-300 bg-red-50 text-red-700 animate-pulse"
                          : "border-surface-border bg-surface-bg text-brand-teal hover:bg-surface-muted"
                      }`}
                    >
                      {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                      {listening ? "Listening…" : "Voice Note"}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="input-field"
                    placeholder="Type or dictate clinician notes…"
                  />
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-surface-border pt-4">
                <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? "Saving…" : editing ? "Save Changes" : "Create Patient"}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function PatientsPage() {
  return (
    <Suspense fallback={<SkeletonCard className="h-64" />}>
      <PatientsInner />
    </Suspense>
  );
}
