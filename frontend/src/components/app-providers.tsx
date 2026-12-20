"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import type { AppLang } from "@/lib/i18n";

type ToastKind = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  kind: ToastKind;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
}

interface AppContextValue {
  theme: "light" | "dark";
  toggleTheme: () => void;
  lang: AppLang;
  setLang: (l: AppLang) => void;
  toast: (title: string, message?: string, kind?: ToastKind) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [lang, setLangState] = useState<AppLang>("en");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const savedTheme = localStorage.getItem("meditrace_theme") as "light" | "dark" | null;
    if (savedTheme === "dark") {
      setTheme("dark");
      document.documentElement.classList.add("dark");
    }
    const savedLang = localStorage.getItem("meditrace_lang") as AppLang | null;
    if (savedLang && ["en", "hi", "mr"].includes(savedLang)) {
      setLangState(savedLang);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      localStorage.setItem("meditrace_theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  }, []);

  const setLang = useCallback((l: AppLang) => {
    setLangState(l);
    localStorage.setItem("meditrace_lang", l);
  }, []);

  const toast = useCallback((title: string, message?: string, kind: ToastKind = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const handleConfirmChoice = (ok: boolean) => {
    if (confirmState) {
      confirmState.resolve(ok);
      setConfirmState(null);
    }
  };

  return (
    <AppContext.Provider value={{ theme, toggleTheme, lang, setLang, toast, confirm }}>
      {children}

      {/* Toast stack */}
      <div className="fixed bottom-4 right-4 z-[90] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0 pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => {
            const icon =
              t.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-brand-emerald shrink-0 mt-0.5" />
              ) : t.kind === "error" ? (
                <XCircle className="h-4 w-4 text-status-error shrink-0 mt-0.5" />
              ) : t.kind === "warning" ? (
                <AlertTriangle className="h-4 w-4 text-status-warning shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 text-brand-teal shrink-0 mt-0.5" />
              );
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                className="pointer-events-auto card-surface flex items-start gap-3 p-3.5 shadow-card"
              >
                {icon}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-primary">{t.title}</p>
                  {t.message && <p className="mt-0.5 text-xs text-ink-secondary">{t.message}</p>}
                </div>
                <button
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                  className="text-ink-secondary hover:text-ink-primary"
                  aria-label="Dismiss notification"
                >
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Confirmation dialog */}
      <AnimatePresence>
        {confirmState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="card-surface w-full max-w-md p-6 shadow-card"
            >
              <h3 className="font-heading text-lg font-semibold text-ink-primary">
                {confirmState.options.title}
              </h3>
              <p className="mt-2 text-sm text-ink-secondary leading-relaxed">
                {confirmState.options.description}
              </p>
              <div className="mt-6 flex items-center justify-end gap-2.5">
                <button onClick={() => handleConfirmChoice(false)} className="btn-secondary">
                  Cancel
                </button>
                <button
                  onClick={() => handleConfirmChoice(true)}
                  className={confirmState.options.destructive ? "btn-danger" : "btn-primary"}
                >
                  {confirmState.options.confirmLabel || "Confirm"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProviders");
  return ctx;
}
