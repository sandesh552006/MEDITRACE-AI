"use client";

import React, { useEffect, useState } from "react";
import { Bot, Database, FileText, Globe, Moon, Settings as SettingsIcon, Shield, Sun } from "lucide-react";
import { useApp } from "@/components/app-providers";
import { ErrorBanner, SectionHeader, SkeletonCard, StatusBadge } from "@/components/ui";
import type { AppLang } from "@/lib/i18n";
import { apiFetch } from "@/lib/utils";

interface SystemStatus {
  application: {
    name: string;
    tagline: string;
    version: string;
    environment: string;
    demo_actor: string;
    authentication_enabled: boolean;
  };
  database: {
    engine: string;
    connected: boolean;
    patient_count: number;
    document_count: number;
    chunk_count: number;
    summary_count: number;
  };
  ai: {
    provider: string;
    model: string;
    sdk_installed: boolean;
    api_key_configured: boolean;
    active_mode: string;
    configuration_note: string;
  };
  retrieval: {
    backend: string;
    patient_isolation: string;
  };
  document_processing: {
    pymupdf_installed: boolean;
    pypdf_installed: boolean;
    python_docx_installed: boolean;
    pytesseract_installed: boolean;
    tesseract_binary_found: boolean;
    max_upload_size_mb: number;
    supported_formats: string[];
  };
}

export default function SettingsPage() {
  const { theme, toggleTheme, lang, setLang, toast } = useApp();
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notifyConflicts, setNotifyConflicts] = useState(true);
  const [notifyMissing, setNotifyMissing] = useState(true);

  useEffect(() => {
    apiFetch<SystemStatus>("/api/settings/status")
      .then(setStatus)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load system status."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Settings & System Status"
        subtitle="Workspace preferences, AI integration status, document pipeline capabilities, and security posture. API keys are never exposed to the browser."
      />

      {error && <ErrorBanner message={error} />}

      {/* Preferences */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="card-surface p-5 space-y-4">
          <div className="flex items-center gap-2 font-heading text-base font-semibold text-ink-primary">
            <Globe className="h-4 w-4 text-brand-teal" />
            Interface Preferences
          </div>
          <div className="flex items-center justify-between border-b border-surface-border pb-3">
            <div>
              <p className="text-sm font-medium text-ink-primary">Theme Mode</p>
              <p className="text-xs text-ink-secondary">Switch between Soft White and Dark Navy mode</p>
            </div>
            <button onClick={toggleTheme} className="btn-secondary py-1.5 text-xs">
              {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {theme === "light" ? "Dark Mode" : "Light Mode"}
            </button>
          </div>
          <div className="flex items-center justify-between border-b border-surface-border pb-3">
            <div>
              <p className="text-sm font-medium text-ink-primary">Display &amp; Query Language</p>
              <p className="text-xs text-ink-secondary">English, Hindi, or Marathi</p>
            </div>
            <select
              value={lang}
              onChange={(e) => {
                setLang(e.target.value as AppLang);
                toast("Language updated", `Active locale: ${e.target.value.toUpperCase()}`, "success");
              }}
              className="input-field w-32 text-xs"
            >
              <option value="en">English</option>
              <option value="hi">हिंदी (Hindi)</option>
              <option value="mr">मराठी (Marathi)</option>
            </select>
          </div>
          <div className="space-y-2.5 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-ink-primary font-medium">Flag missing clinical information alerts</span>
              <input type="checkbox" checked={notifyMissing} onChange={(e) => setNotifyMissing(e.target.checked)} className="rounded text-brand-teal" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-ink-primary font-medium">Highlight cross-document dosage conflicts</span>
              <input type="checkbox" checked={notifyConflicts} onChange={(e) => setNotifyConflicts(e.target.checked)} className="rounded text-brand-teal" />
            </label>
          </div>
        </div>

        {/* Security & Auth Architecture */}
        <div className="card-surface p-5 space-y-3">
          <div className="flex items-center gap-2 font-heading text-base font-semibold text-ink-primary">
            <Shield className="h-4 w-4 text-brand-emerald" />
            Security &amp; Demo Workspace
          </div>
          <p className="text-xs text-ink-secondary leading-relaxed">
            MediTrace AI is currently running in a <strong>synthetic development/demo workspace</strong> with authentication intentionally deferred so reviewers open directly into the dashboard.
          </p>
          <ul className="space-y-1.5 text-xs text-ink-primary">
            <li>• Strict <code className="rounded bg-surface-muted px-1 py-0.5">patient_id</code> isolation on every RAG query</li>
            <li>• Append-only audit logs with no delete/edit UI endpoint</li>
            <li>• API secrets confined strictly to <code className="rounded bg-surface-muted px-1 py-0.5">backend/.env</code></li>
            <li>• Upload type &amp; size validation enforced server-side</li>
          </ul>
          <StatusBadge variant="amber">No Regulatory Compliance Claimed (Hackathon Demo)</StatusBadge>
        </div>
      </div>

      {loading ? (
        <SkeletonCard className="h-56" />
      ) : status && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* AI Model Status */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-heading text-sm font-semibold text-ink-primary">
                <Bot className="h-4 w-4 text-brand-teal" />
                AI Provider Configuration
              </div>
              <StatusBadge variant={status.ai.api_key_configured ? "emerald" : "amber"}>
                {status.ai.active_mode}
              </StatusBadge>
            </div>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between"><dt className="text-ink-secondary">Provider</dt><dd className="font-medium">{status.ai.provider}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Model</dt><dd className="font-mono">{status.ai.model}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">API Key Configured</dt><dd className="font-medium">{status.ai.api_key_configured ? "Yes" : "No"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Retrieval</dt><dd className="font-medium text-right max-w-[180px]">{status.retrieval.backend}</dd></div>
            </dl>
            <p className="rounded-lg bg-surface-bg p-2.5 text-[11px] text-ink-secondary">
              {status.ai.configuration_note}
            </p>
          </div>

          {/* Document Pipeline Status */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center gap-2 font-heading text-sm font-semibold text-ink-primary">
              <FileText className="h-4 w-4 text-brand-teal" />
              Document Processing
            </div>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between"><dt className="text-ink-secondary">Supported Formats</dt><dd className="font-medium">{status.document_processing.supported_formats.join(", ")}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Max File Size</dt><dd className="font-medium">{status.document_processing.max_upload_size_mb} MB</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">PyMuPDF (PDF)</dt><dd>{status.document_processing.pymupdf_installed ? "Installed" : "Missing"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">python-docx (DOCX)</dt><dd>{status.document_processing.python_docx_installed ? "Installed" : "Missing"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Tesseract OCR Binary</dt><dd className={status.document_processing.tesseract_binary_found ? "text-brand-emerald font-medium" : "text-amber-600 font-medium"}>{status.document_processing.tesseract_binary_found ? "Detected" : "Not installed on host"}</dd></div>
            </dl>
          </div>

          {/* Database Status */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-heading text-sm font-semibold text-ink-primary">
                <Database className="h-4 w-4 text-brand-teal" />
                Database &amp; Storage
              </div>
              <StatusBadge variant="emerald">Connected</StatusBadge>
            </div>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between"><dt className="text-ink-secondary">Engine</dt><dd className="font-medium text-right max-w-[180px]">{status.database.engine}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Patients</dt><dd className="font-semibold">{status.database.patient_count}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Documents</dt><dd className="font-semibold">{status.database.document_count}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Indexed Chunks</dt><dd className="font-semibold">{status.database.chunk_count}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-secondary">Summaries</dt><dd className="font-semibold">{status.database.summary_count}</dd></div>
            </dl>
            <div className="pt-1 flex items-center gap-1.5 text-[11px] text-ink-secondary">
              <SettingsIcon className="h-3.5 w-3.5" />
              Version {status.application.version}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
