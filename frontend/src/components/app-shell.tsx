"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  ChevronRight,
  Clock,
  FileText,
  FlaskConical,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageSquareText,
  Moon,
  Pill,
  Search,
  Settings,
  ShieldCheck,
  Stethoscope,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useApp } from "./app-providers";
import { NAV_LABELS, type AppLang } from "@/lib/i18n";
import { apiFetch, cn } from "@/lib/utils";

interface NavItem {
  key: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: "overview", href: "/", icon: LayoutDashboard },
  { key: "patients", href: "/patients", icon: Users },
  { key: "documents", href: "/documents", icon: FileText },
  { key: "summaries", href: "/summaries", icon: Stethoscope },
  { key: "timeline", href: "/timeline", icon: Clock },
  { key: "problems", href: "/problems", icon: ListChecks },
  { key: "medications", href: "/medications", icon: Pill },
  { key: "assistant", href: "/assistant", icon: MessageSquareText },
  { key: "missing", href: "/missing-information", icon: AlertTriangle },
  { key: "evaluation", href: "/evaluation", icon: BarChart3 },
  { key: "audit", href: "/audit-logs", icon: ShieldCheck },
  { key: "settings", href: "/settings", icon: Settings },
];

interface SearchResults {
  patients: Array<{ id: string; mrn: string; full_name: string; status: string }>;
  documents: Array<{ id: string; patient_id: string; patient_name: string | null; filename: string; document_type: string }>;
  summaries: Array<{ id: string; patient_id: string; patient_name: string | null; title: string; status: string }>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, lang, setLang } = useApp();
  const labels = NAV_LABELS[lang];

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [alertCounts, setAlertCounts] = useState({ missing: 0, conflicts: 0 });
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    apiFetch<{ metrics: { open_missing_alerts: number; open_conflicts: number } }>("/api/dashboard/overview")
      .then((res) => {
        setAlertCounts({
          missing: res.metrics.open_missing_alerts,
          conflicts: res.metrics.open_conflicts,
        });
      })
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          setSearchResults(res);
          setSearchOpen(true);
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const currentNav =
    NAV_ITEMS.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href))) ||
    (pathname.startsWith("/conflicts")
      ? { key: "conflicts", href: "/conflicts", icon: GitCompareArrows }
      : NAV_ITEMS[0]);

  const pageTitle =
    pathname.startsWith("/patients/")
      ? "Patient Profile"
      : pathname.startsWith("/conflicts")
      ? "Conflict Detection"
      : labels[currentNav.key] || "MediTrace AI";

  const totalAlerts = alertCounts.missing + alertCounts.conflicts;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#102A43] text-slate-200">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <Link href="/" className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-teal text-white shadow-sm">
            <Activity className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-heading text-base font-bold tracking-tight text-white">
              MediTrace AI
            </div>
            <div className="truncate text-[10px] text-teal-200/80 leading-tight">
              Every Patient Story. One Summary.
            </div>
          </div>
        </Link>
        <button
          className="lg:hidden rounded-lg p-1 text-slate-300 hover:bg-white/10"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Demo workspace pill */}
      <div className="px-4 pt-3 pb-1">
        <div className="flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-200">
          <FlaskConical className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Synthetic Demo Workspace</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.key}
              href={item.href}
              className={cn(
                "group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-teal text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              )}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-white" : "text-slate-400 group-hover:text-teal-300"
                  )}
                />
                <span className="truncate">{labels[item.key]}</span>
              </span>
              {item.key === "missing" && alertCounts.missing > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                    active
                      ? "bg-white/20 text-white"
                      : "bg-amber-500/20 text-amber-200"
                  )}
                >
                  {alertCounts.missing}
                </span>
              )}
            </Link>
          );
        })}

        {/* Dedicated Conflict Detection shortcut */}
        <Link
          href="/conflicts"
          className={cn(
            "group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
            pathname.startsWith("/conflicts")
              ? "bg-brand-teal text-white shadow-sm"
              : "text-slate-300 hover:bg-white/10 hover:text-white"
          )}
        >
          <span className="flex items-center gap-3 min-w-0">
            <GitCompareArrows
              className={cn(
                "h-4 w-4 shrink-0",
                pathname.startsWith("/conflicts")
                  ? "text-white"
                  : "text-slate-400 group-hover:text-amber-300"
              )}
            />
            <span className="truncate">Conflict Detection</span>
          </span>
          {alertCounts.conflicts > 0 && (
            <span className="rounded-full bg-red-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-red-200">
              {alertCounts.conflicts}
            </span>
          )}
        </Link>
      </nav>

      {/* Bottom sidebar controls */}
      <div className="border-t border-white/10 p-3 space-y-2.5">
        <button
          onClick={toggleTheme}
          className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
        >
          <span className="flex items-center gap-2">
            {theme === "light" ? (
              <Moon className="h-4 w-4 text-teal-300" />
            ) : (
              <Sun className="h-4 w-4 text-amber-300" />
            )}
            {theme === "light" ? "Dark Mode" : "Light Mode"}
          </span>
          <span className="text-[10px] uppercase tracking-wider text-slate-400">
            {theme}
          </span>
        </button>

        <div className="flex items-center gap-2.5 rounded-xl bg-white/5 px-3 py-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-emerald/20 text-xs font-bold text-emerald-200">
            DR
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">Dr. Demo Workspace</p>
            <p className="truncate text-[10px] text-slate-400">Clinician Reviewer (No Auth)</p>
          </div>
        </div>
        <p className="px-2 text-[10px] text-slate-400">MediTrace AI v1.0.0-hackathon</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface-bg text-ink-primary">
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-[260px] lg:flex-col border-r border-slate-800/40">
        {sidebarContent}
      </aside>

      {/* Mobile collapsible sidebar */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden"
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="fixed inset-y-0 left-0 z-50 w-[264px] lg:hidden shadow-2xl"
            >
              {sidebarContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main area */}
      <div className="flex flex-1 flex-col min-w-0 lg:pl-[260px]">
        {/* Top header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-surface-border bg-surface-card/95 px-4 sm:px-6 backdrop-blur-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-surface-border p-2 text-ink-primary hover:bg-surface-muted"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1 text-[11px] text-ink-secondary">
                <Link href="/" className="hover:text-brand-teal">
                  MediTrace AI
                </Link>
                <ChevronRight className="h-3 w-3" />
                <span className="truncate font-medium text-ink-primary">{pageTitle}</span>
              </div>
              <h1 className="truncate font-heading text-base sm:text-lg font-semibold text-ink-primary leading-tight">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Global Search */}
            <div ref={searchRef} className="relative hidden md:block w-56 lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => searchResults && setSearchOpen(true)}
                placeholder="Search patients, docs, summaries…"
                className="w-full rounded-control border border-surface-border bg-surface-bg py-1.5 pl-9 pr-3 text-sm text-ink-primary placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-brand-teal focus:outline-none focus:ring-2 focus:ring-brand-teal/20"
              />
              <AnimatePresence>
                {searchOpen && searchResults && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-1.5 w-96 max-w-[90vw] card-surface shadow-card overflow-hidden z-50"
                  >
                    <div className="max-h-80 overflow-y-auto p-2 space-y-2 text-xs">
                      {searchResults.patients.length === 0 &&
                        searchResults.documents.length === 0 &&
                        searchResults.summaries.length === 0 && (
                          <p className="p-3 text-center text-ink-secondary">
                            No matching records found.
                          </p>
                        )}
                      {searchResults.patients.length > 0 && (
                        <div>
                          <div className="px-2 py-1 font-semibold uppercase tracking-wider text-[10px] text-ink-secondary">
                            Patients
                          </div>
                          {searchResults.patients.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery("");
                                router.push(`/patients/${p.id}`);
                              }}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-surface-muted"
                            >
                              <span className="font-medium text-ink-primary">{p.full_name}</span>
                              <span className="text-ink-secondary">{p.mrn}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.documents.length > 0 && (
                        <div>
                          <div className="px-2 py-1 font-semibold uppercase tracking-wider text-[10px] text-ink-secondary">
                            Documents
                          </div>
                          {searchResults.documents.map((d) => (
                            <button
                              key={d.id}
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery("");
                                router.push(`/patients/${d.patient_id}?tab=documents`);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-muted"
                            >
                              <span className="truncate font-medium text-ink-primary">
                                {d.filename}
                              </span>
                              <span className="shrink-0 text-ink-secondary">{d.document_type}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.summaries.length > 0 && (
                        <div>
                          <div className="px-2 py-1 font-semibold uppercase tracking-wider text-[10px] text-ink-secondary">
                            Summaries
                          </div>
                          {searchResults.summaries.map((s) => (
                            <button
                              key={s.id}
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery("");
                                router.push(`/summaries?patient_id=${s.patient_id}`);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-muted"
                            >
                              <span className="truncate font-medium text-ink-primary">{s.title}</span>
                              <span className="shrink-0 capitalize text-ink-secondary">
                                {s.status}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Language Selector */}
            <select
              aria-label="Interface Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as AppLang)}
              className="hidden sm:block rounded-control border border-surface-border bg-surface-bg px-2 py-1.5 text-xs font-medium text-ink-primary focus:border-brand-teal focus:outline-none"
            >
              <option value="en">EN</option>
              <option value="hi">हिंदी</option>
              <option value="mr">मराठी</option>
            </select>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative rounded-control border border-surface-border bg-surface-card p-2 text-ink-secondary transition hover:bg-surface-muted hover:text-ink-primary"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {totalAlerts > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-status-error px-1 text-[10px] font-bold text-white">
                    {totalAlerts > 9 ? "9+" : totalAlerts}
                  </span>
                )}
              </button>
              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-1.5 w-72 card-surface shadow-card p-3 z-50"
                  >
                    <div className="flex items-center justify-between border-b border-surface-border pb-2 mb-2">
                      <span className="text-xs font-semibold text-ink-primary">
                        Clinical Alerts
                      </span>
                      <button
                        onClick={() => setNotifOpen(false)}
                        className="text-ink-secondary hover:text-ink-primary"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="space-y-2 text-xs">
                      <Link
                        href="/missing-information"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-center justify-between rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-amber-800 dark:text-amber-200 hover:opacity-90"
                      >
                        <span>Missing Info Alerts</span>
                        <span className="font-bold">{alertCounts.missing}</span>
                      </Link>
                      <Link
                        href="/conflicts"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-center justify-between rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-2 text-red-700 dark:text-red-200 hover:opacity-90"
                      >
                        <span>Contradiction Alerts</span>
                        <span className="font-bold">{alertCounts.conflicts}</span>
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Doctor Avatar Placeholder */}
            <div className="hidden sm:flex items-center gap-2 rounded-control border border-surface-border bg-surface-bg px-2.5 py-1.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-teal text-[10px] font-bold text-white">
                DR
              </div>
              <span className="text-xs font-medium text-ink-primary">Demo MD</span>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 px-4 py-5 sm:px-6 sm:py-6 max-w-[1440px] w-full mx-auto min-w-0">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
