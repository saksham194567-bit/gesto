"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  CloudOff,
  FileText,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Shield,
  Sun,
  Target,
  User,
  WifiOff,
  X,
} from "lucide-react";
import { applyThemeClass, readThemeCookie, resolveTheme, type Theme, watchTheme } from "@/lib/client/theme";
import { useMe, useSearch } from "@/lib/client/hooks";
import { OfflineProvider, useOffline } from "@/lib/client/offline";
import { ToastProvider } from "@/components/ui/toast";
import { Link } from "@/components/ui/link";
import { logoMark } from "@/components/ui/logo";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/client/cn";
import { formatInstantDateTime } from "@/lib/domain/dates";
import type { SessionUser } from "@/lib/types";

const NAV: { key: string; href: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "dashboard", href: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "calendar", href: "/app/calendar", label: "Calendar", icon: CalendarDays },
  { key: "tasks", href: "/app/tasks", label: "Tasks", icon: CheckSquare },
  { key: "habits", href: "/app/habits", label: "Habits", icon: Flame },
  { key: "goals", href: "/app/goals", label: "Goals", icon: Target },
  { key: "notes", href: "/app/notes", label: "Notes", icon: FileText },
  { key: "mindmap", href: "/app/mindmap", label: "Mind Map", icon: Share2 },
  { key: "analytics", href: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { key: "settings", href: "/app/settings", label: "Settings", icon: Settings },
];

const SIDEBAR_KEY = "gesto_sidebar_collapsed";

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center">{logoMark({ width: 32, height: 32 })}</span>
      {!compact ? (
        <span className="font-manrope text-lg font-bold tracking-tight text-text">Gesto</span>
      ) : null}
    </span>
  );
}

export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  return (
    <ToastProvider>
      <OfflineProvider userId={user.id}>
        <ShellInner user={user}>{children}</ShellInner>
      </OfflineProvider>
    </ToastProvider>
  );
}

function ShellInner({ user: initialUser, children }: { user: SessionUser; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const offline = useOffline();
  const { data: meData, mutate: mutateMe } = useMe();
  const user = meData?.user ?? initialUser;
  const prefs = user.preferences;

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [themePref, setThemePref] = useState<Theme>("system");
  const [now, setNow] = useState<number | null>(null);

  // Hydration-safe reads after mount.
  useEffect(() => {
    setThemePref(readThemeCookie());
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_KEY) === "1");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const unwatch = watchTheme(themePref, () => applyThemeClass(themePref));
    applyThemeClass(themePref);
    return unwatch;
  }, [themePref]);

  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Close transient panels on navigation.
  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const changeTheme = useCallback(
    async (next: Theme) => {
      setThemePref(next);
      applyThemeClass(next);
      document.cookie = `gesto_theme=${encodeURIComponent(next)}; path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}`;
      try {
        await fetch("/api/account/preferences", {
          method: "PATCH",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ theme: next }),
        });
        void mutateMe();
      } catch {
        /* preference will still apply locally */
      }
    },
    [mutateMe],
  );

  const handleLogout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      /* ignore */
    }
    router.replace("/auth/login");
    router.refresh();
  }, [router]);

  const resolvedTheme = resolveTheme(themePref);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const sidebarWidth = collapsed ? "md:w-[76px]" : "md:w-64";

  const navContent = (onNavigate?: () => void) => (
    <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {NAV.map((item) => {
        const active = isActive(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.key}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
              collapsed && "justify-center px-0",
              active
                ? "border-emerald/25 bg-emerald/10 text-emerald"
                : "border-transparent text-secondary hover:bg-elevated/60 hover:text-text",
            )}
          >
            <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-emerald" : "text-fg-muted group-hover:text-text")} />
            {!collapsed ? <span>{item.label}</span> : null}
            {active && !collapsed ? <ChevronRight className="ml-auto h-3.5 w-3.5 text-emerald/70" aria-hidden="true" /> : null}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="ambient relative flex min-h-screen">
      {/* ── Desktop sidebar ── */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border bg-surface/90 backdrop-blur-xl transition-[width] duration-300 md:flex",
          sidebarWidth,
        )}
      >
        <div className={cn("flex h-16 items-center border-b border-border px-4", collapsed && "justify-center px-2")}>
          <Link href="/app/dashboard" aria-label="Gesto dashboard" className="text-text hover:no-underline">
            <Brand compact={collapsed} />
          </Link>
        </div>
        {navContent()}
        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-fg-muted transition-colors hover:bg-elevated hover:text-text",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!collapsed ? "Collapse" : null}
          </button>
        </div>
      </aside>

      {/* ── Mobile drawer ── */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-surface shadow-2xl transition-transform duration-300 md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-hidden={!mobileOpen}
      >
        <div className="flex h-16 items-center justify-between border-b border-border px-4">
          <Link href="/app/dashboard" aria-label="Gesto dashboard" onClick={() => setMobileOpen(false)}>
            <Brand />
          </Link>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-fg-muted hover:bg-elevated hover:text-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {navContent(() => setMobileOpen(false))}
        <div className="border-t border-border p-4">
          <div className="flex items-center gap-3">
            <Avatar name={user.displayName} avatar={user.avatar} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-text">{user.displayName}</p>
              <p className="truncate text-xs text-fg-muted">{user.email}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* ── Main column ── */}
      <div className={cn("flex min-h-screen min-w-0 flex-1 flex-col transition-[padding] duration-300", collapsed ? "md:pl-[76px]" : "md:pl-64")}>
        {!user.emailVerified ? (
          <div className="border-b border-amber/25 bg-amber/10 px-4 py-2.5 text-sm text-amber sm:px-6">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                Verify your email to unlock planning features.
              </span>
              <span className="flex items-center gap-4">
                <Link href="/auth/resend-verification" className="text-sm font-medium text-amber underline underline-offset-2">
                  Resend email
                </Link>
                <Link href="/auth/verify-email" className="text-sm font-semibold text-amber underline underline-offset-2">
                  Enter code
                </Link>
              </span>
            </div>
          </div>
        ) : null}

        <header className="sticky top-0 z-30 border-b border-border bg-surface/80 backdrop-blur-xl">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-fg-muted hover:bg-elevated hover:text-text md:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1 md:max-w-md">
              <SearchBox />
            </div>

            <div className="ml-auto flex items-center gap-2">
              {!offline.online ? (
                <span className="hidden items-center gap-1.5 rounded-lg border border-amber/30 bg-amber/10 px-2.5 py-1.5 text-xs font-medium text-amber sm:flex">
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> Offline
                </span>
              ) : null}
              {offline.pendingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void offline.flush()}
                  disabled={offline.flushing || !offline.online}
                  title="Queued changes are not synced yet. Click to sync now."
                  className="flex items-center gap-1.5 rounded-lg border border-sky/30 bg-sky/10 px-2.5 py-1.5 text-xs font-medium text-sky transition-colors hover:bg-sky/20 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {offline.flushing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {offline.pendingCount} pending {offline.pendingCount === 1 ? "change" : "changes"}
                  </span>
                </button>
              ) : null}

              <div
                className="hidden items-center gap-2 rounded-lg border border-border bg-elevated/60 px-3 py-1.5 text-xs text-secondary lg:flex"
                aria-label="Current date and time"
              >
                <CalendarDays className="h-3.5 w-3.5 text-emerald" aria-hidden="true" />
                <span suppressHydrationWarning>
                  {now != null
                    ? formatInstantDateTime(now, prefs.timezone, prefs.timeFormat, prefs.dateFormat)
                    : "—"}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void changeTheme(resolvedTheme === "dark" ? "light" : "dark")}
                aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                title={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                className="rounded-lg border border-border bg-elevated/60 p-2 text-secondary transition-colors hover:border-emerald/30 hover:text-emerald"
              >
                {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileOpen((p) => !p)}
                  aria-label="Open profile menu"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  className="flex items-center gap-2 rounded-xl border border-border bg-elevated/60 p-1.5 pr-2.5 transition-colors hover:border-emerald/30"
                >
                  <Avatar name={user.displayName} avatar={user.avatar} size="sm" />
                  <span className="hidden max-w-[9rem] truncate text-xs font-medium text-text sm:block">
                    {user.displayName}
                  </span>
                </button>
                {profileOpen ? (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      aria-hidden="true"
                      onClick={() => setProfileOpen(false)}
                    />
                    <div
                      role="menu"
                      className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-border bg-elevated p-1.5 shadow-[var(--color-shadow)]"
                    >
                      <div className="border-b border-border px-3 py-2.5">
                        <p className="truncate text-sm font-semibold text-text">{user.displayName}</p>
                        <p className="truncate text-xs text-fg-muted">{user.email}</p>
                      </div>
                      <ProfileMenuItem icon={User} label="Profile & preferences" onClick={() => { setProfileOpen(false); router.push("/app/settings?tab=profile"); }} />
                      <ProfileMenuItem icon={Shield} label="Security & sessions" onClick={() => { setProfileOpen(false); router.push("/app/settings?tab=security"); }} />
                      <ProfileMenuItem icon={LogOut} label="Sign out" danger onClick={() => void handleLogout()} />
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        <main className="page flex-1">{children}</main>
      </div>
    </div>
  );
}

function ProfileMenuItem({
  icon: Icon,
  label,
  onClick,
  danger = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors",
        danger ? "text-rose hover:bg-rose/10" : "text-secondary hover:bg-elevated hover:text-text",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

/** Topbar global search with debounced results and keyboard dismissal. */
function SearchBox() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const { data, isLoading, error } = useSearch(debounced, now);
  const showPanel = open && query.trim().length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA" && !(document.activeElement as HTMLElement | null)?.isContentEditable) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    setDebounced("");
    router.push(href);
  };

  const groups: { label: string; items: { key: string; title: string; meta?: string; href: string }[] }[] = useMemo(() => {
    if (!data) return [];
    const out: { label: string; items: { key: string; title: string; meta?: string; href: string }[] }[] = [];
    if (data.tasks.length > 0) {
      out.push({
        label: "Tasks",
        items: data.tasks.map((t) => ({
          key: `task-${t.id}`,
          title: t.title,
          meta: [t.status === "done" ? "Done" : null, t.dueDate].filter(Boolean).join(" · "),
          href: `/app/tasks?task=${t.id}`,
        })),
      });
    }
    if (data.events.length > 0) {
      out.push({
        label: "Calendar",
        items: data.events.map((e) => ({
          key: `event-${e.eventId}-${e.occurrenceDate}`,
          title: e.title,
          meta: e.occurrenceDate,
          href: `/app/calendar?date=${e.occurrenceDate}`,
        })),
      });
    }
    if (data.habits.length > 0) {
      out.push({
        label: "Habits",
        items: data.habits.map((h) => ({
          key: `habit-${h.id}`,
          title: h.name,
          meta: h.archived ? "Archived" : undefined,
          href: `/app/habits?habit=${h.id}`,
        })),
      });
    }
    if (data.goals.length > 0) {
      out.push({
        label: "Goals",
        items: data.goals.map((g) => ({
          key: `goal-${g.id}`,
          title: g.title,
          meta: g.status,
          href: `/app/goals?goal=${g.id}`,
        })),
      });
    }
    if (data.notes.length > 0) {
      out.push({
        label: "Notes",
        items: data.notes.map((n) => ({
          key: `note-${n.id}`,
          title: n.title || "Untitled note",
          meta: n.snippet,
          href: `/app/notes?note=${n.id}`,
        })),
      });
    }
    if (data.mindMaps.length > 0) {
      out.push({
        label: "Mind maps",
        items: data.mindMaps.map((m) => ({
          key: `map-${m.id}`,
          title: m.title,
          meta: m.matchedNode ?? undefined,
          href: `/app/mindmap/${m.id}`,
        })),
      });
    }
    return out;
  }, [data]);

  const noResults = showPanel && debounced.length > 0 && !isLoading && data && data.total === 0;

  return (
    <div ref={containerRef} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search everything…"
        aria-label="Search tasks, events, habits, goals, notes and mind maps"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="gesto-search-results"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        className="h-9 w-full rounded-lg border border-border bg-elevated/60 pl-9 pr-3 text-sm text-text placeholder-fg-muted transition-colors focus:border-emerald/40 focus:outline-none focus:ring-1 focus:ring-emerald"
      />
      {showPanel ? (
        <>
          <div className="fixed inset-0 z-30" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            id="gesto-search-results"
            role="region"
            aria-label="Search results"
            className="absolute left-0 right-0 z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-border bg-elevated p-2 shadow-[var(--color-shadow)]"
          >
            {query.trim().length === 0 ? null : isLoading && !data ? (
              <p className="px-3 py-4 text-sm text-fg-muted">Searching…</p>
            ) : error ? (
              <p className="px-3 py-4 text-sm text-rose">Search failed. Please try again.</p>
            ) : noResults ? (
              <p className="px-3 py-4 text-sm text-fg-muted">No matches for “{debounced || query.trim()}”.</p>
            ) : groups.length === 0 ? (
              <p className="px-3 py-4 text-sm text-fg-muted">Keep typing to search…</p>
            ) : (
              groups.map((g) => (
                <div key={g.label} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-muted">{g.label}</p>
                  {g.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => go(item.href)}
                      className="flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-emerald/10"
                    >
                      <span className="truncate text-sm text-text">{item.title}</span>
                      {item.meta ? <span className="shrink-0 text-xs text-fg-muted">{item.meta}</span> : null}
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
