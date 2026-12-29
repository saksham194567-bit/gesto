"use client";

import { useCallback, useMemo, useState } from "react";
import { useSWRConfig } from "swr";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  ListChecks,
  Minus,
  Plus,
  Share2,
  StickyNote,
  Target,
} from "lucide-react";
import { useDashboard } from "@/lib/client/hooks";
import { apiFetch } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { useOffline } from "@/lib/client/offline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "@/components/ui/link";
import { Badge, ErrorState, LoadingState, ProgressBar } from "@/components/ui/page";
import { cn } from "@/lib/client/cn";
import {
  addDaysKey,
  formatTimeOfDay,
  greetingForHour,
  MONTH_SHORT,
  monthGrid,
  parseDateKey,
  todayKey,
  weekdayLabels,
} from "@/lib/domain/dates";
import { ACCENTS, PRIORITY_META, TASK_STATUS_LABEL } from "@/lib/domain/constants";
import type { DashboardData, HabitWithStats, TaskDTO } from "@/lib/types";

export function DashboardView() {
  const [now] = useState(() => Date.now());
  const { data: dashboard, error, isLoading, mutate } = useDashboard(now);
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const offline = useOffline();
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  const revalidate = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/tasks") ||
            k.startsWith("/api/v1/habits") ||
            k.startsWith("/api/v1/goals") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/analytics")),
      ),
    ]);
  }, [mutate, globalMutate]);

  const setBusy = (id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleTask = async (task: TaskDTO) => {
    if (busyIds.has(task.id)) return;
    setBusy(task.id, true);
    try {
      const completing = task.status !== "done";
      const path = `/api/v1/tasks/${task.id}/${completing ? "complete" : "reopen"}`;
      const result = await offline.sendOrQueue({
        method: "POST",
        path,
        body: {},
        label: `${completing ? "Complete" : "Reopen"} “${task.title}”`,
      });
      if (result === "queued") {
        toast({ tone: "info", title: "Saved offline", description: "This change will sync when you're back online." });
      } else if (completing) {
        toast({ tone: "success", title: "Task completed", description: task.title });
      }
      await revalidate();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update task",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(task.id, false);
    }
  };

  const setHabitToday = async (habit: HabitWithStats, action: "complete" | "clear" | "increment") => {
    if (busyIds.has(habit.id)) return;
    setBusy(habit.id, true);
    try {
      const today = dashboard?.today ?? todayKey(Intl.DateTimeFormat().resolvedOptions().timeZone, now);
      if (action === "clear") {
        await apiFetch(`/api/v1/habits/${habit.id}/entries?date=${today}`, { method: "DELETE" });
      } else if (action === "complete") {
        await apiFetch(`/api/v1/habits/${habit.id}/entries`, {
          method: "PUT",
          body: { date: today, value: habit.targetValue > 0 ? habit.targetValue : 1 },
        });
      } else {
        await apiFetch(`/api/v1/habits/${habit.id}/entries`, {
          method: "PUT",
          body: { date: today, delta: habit.stepValue > 0 ? habit.stepValue : 1 },
        });
      }
      await revalidate();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update habit",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(habit.id, false);
    }
  };

  if (isLoading && !dashboard) return <LoadingState label="Loading your dashboard…" />;
  if (error && !dashboard) {
    return <ErrorState title="Unable to load dashboard" message={error.message} onRetry={() => void mutate()} />;
  }
  if (!dashboard) return null;

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dashboard.today ?? todayKey(tz, now);
  const completedFocus = dashboard.focus.tasks.filter((t) => t.status === "done").length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-emerald">
            {greetingForHour(new Date(now).getHours())}
            {offline.online ? "" : " · You're offline"}
          </p>
          <h1 className="mt-1 font-manrope text-2xl font-bold tracking-tight text-text sm:text-3xl">
            Today at a glance
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {today} · {dashboard.allOpenCount} open {dashboard.allOpenCount === 1 ? "task" : "tasks"} of{" "}
            {dashboard.totalTaskCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/tasks?new=1"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald px-3.5 text-sm font-medium text-obsidian no-underline transition-colors hover:bg-mint"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New task
          </Link>
          <Link
            href="/app/calendar"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-elevated/60 px-3.5 text-sm text-secondary no-underline transition-colors hover:border-emerald/30 hover:text-text"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" /> Open calendar
          </Link>
        </div>
      </div>

      {/* Focus card */}
      <Card padding="none" elevated>
        <CardHeader className="flex-row items-center justify-between gap-3 px-6 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <ListChecks className="h-[18px] w-[18px] text-emerald" aria-hidden="true" />
            Today&apos;s focus
          </CardTitle>
          <Link href="/app/tasks" className="inline-flex items-center gap-1 text-xs font-medium no-underline hover:underline">
            All tasks <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="grid gap-6 px-6 pb-6 pt-3 lg:grid-cols-[260px_1fr]">
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-elevated/40 p-5">
            <FocusRing percent={dashboard.focus.percent} completed={dashboard.focus.completed} total={dashboard.focus.total} />
            <div className="grid w-full grid-cols-3 gap-2 text-center">
              <Stat label="Due today" value={dashboard.focus.total} />
              <Stat label="Done" value={dashboard.focus.completed} tone="emerald" />
              <Stat label="Overdue" value={dashboard.focus.overdue} tone={dashboard.focus.overdue > 0 ? "rose" : undefined} />
            </div>
            {dashboard.focus.overdue > 0 ? (
              <p className="text-center text-xs text-rose">
                {dashboard.focus.overdue} overdue {dashboard.focus.overdue === 1 ? "task needs" : "tasks need"} attention.
              </p>
            ) : null}
          </div>

          <div className="min-w-0">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-fg-muted">
              Focus checklist
            </h3>
            {dashboard.focus.tasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald/70" aria-hidden="true" />
                <p className="text-sm text-secondary">Nothing is due today and nothing is overdue.</p>
                <p className="mt-1 text-xs text-fg-muted">
                  Add a task with today&apos;s due date to see it here.
                </p>
                <Link href="/app/tasks?new=1" className="mt-3 inline-flex text-sm font-medium no-underline hover:underline">
                  Add a task
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border/70">
                {dashboard.focus.tasks.slice(0, 8).map((t) => {
                  const done = t.status === "done";
                  const busy = busyIds.has(t.id);
                  const overdue = !done && t.dueDate !== null && t.dueDate < today;
                  return (
                    <li key={t.id} className="flex items-center gap-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => void toggleTask(t)}
                        disabled={busy}
                        aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
                        aria-pressed={done}
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                          done
                            ? "border-emerald bg-emerald text-obsidian"
                            : "border-border text-transparent hover:border-emerald hover:bg-emerald/10",
                        )}
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-sm",
                          done ? "text-fg-muted line-through" : "text-text",
                        )}
                      >
                        {t.title}
                      </span>
                      {t.dueTime ? (
                        <span className="hidden shrink-0 items-center gap-1 text-xs text-fg-muted sm:inline-flex">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatTimeOfDay(t.dueTime, "24h")}
                        </span>
                      ) : null}
                      {overdue ? (
                        <Badge tone="rose">Overdue</Badge>
                      ) : (
                        <Badge
                          tone={
                            t.priority === "urgent"
                              ? "rose"
                              : t.priority === "high"
                                ? "amber"
                                : t.priority === "medium"
                                  ? "sky"
                                  : "neutral"
                          }
                        >
                          {PRIORITY_META[t.priority].label}
                        </Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {dashboard.focus.tasks.length > 8 ? (
              <p className="mt-2 text-xs text-fg-muted">
                + {dashboard.focus.tasks.length - 8} more in{" "}
                <Link href="/app/tasks" className="no-underline hover:underline">
                  Tasks
                </Link>
              </p>
            ) : null}
            {completedFocus > 0 && completedFocus === dashboard.focus.total && dashboard.focus.total > 0 ? (
              <p className="mt-3 text-xs font-medium text-emerald">Every focus task is done. Nicely played.</p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Habits / Goals / Notes */}
      <div className="grid gap-4 lg:grid-cols-3">
        <HabitCard
          habits={dashboard.habits}
          today={today}
          busyIds={busyIds}
          onAction={(h, a) => void setHabitToday(h, a)}
        />
        <GoalCard goals={dashboard.goals} />
        <NotesCard notes={dashboard.notes} mindMap={dashboard.mindMap} />
      </div>

      {/* Upcoming + Activity */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card padding="none">
          <CardHeader className="flex-row items-center justify-between px-5 pt-5">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarDays className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Coming up
            </CardTitle>
            <Link href="/app/calendar" className="text-xs font-medium no-underline hover:underline">
              Calendar
            </Link>
          </CardHeader>
          <CardContent className="px-5 pb-5 pt-2">
            {dashboard.upcoming.length === 0 ? (
              <p className="py-6 text-center text-sm text-fg-muted">Nothing scheduled in the next 7 days.</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {dashboard.upcoming.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5">
                    <span className="flex h-9 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-elevated/60 text-[10px] uppercase leading-tight text-fg-muted">
                      <span className="text-xs font-semibold text-text">{t.dueDate?.slice(8, 10)}</span>
                      {t.dueDate ? MONTH_SHORT[parseDateKey(t.dueDate).month - 1] : ""}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-text">{t.title}</p>
                      <p className="truncate text-xs text-fg-muted">
                        {t.dueDate}
                        {t.dueTime ? ` · ${formatTimeOfDay(t.dueTime, "24h")}` : ""} · {TASK_STATUS_LABEL[t.status]}
                      </p>
                    </div>
                    <Badge
                      tone={
                        t.priority === "urgent" ? "rose" : t.priority === "high" ? "amber" : t.priority === "medium" ? "sky" : "neutral"
                      }
                    >
                      {PRIORITY_META[t.priority].label}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <ActivityCard dashboard={dashboard} today={today} />
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "emerald" | "rose" }) {
  return (
    <div className="rounded-lg border border-border bg-surface/60 px-2 py-2">
      <p
        className={cn(
          "font-manrope text-lg font-bold leading-none",
          tone === "emerald" ? "text-emerald" : tone === "rose" ? "text-rose" : "text-text",
        )}
      >
        {value}
      </p>
      <p className="mt-1 text-[10px] uppercase tracking-wider text-fg-muted">{label}</p>
    </div>
  );
}

function FocusRing({ percent, completed, total }: { percent: number; completed: number; total: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div
      role="img"
      aria-label={`Today's focus progress: ${percent}% (${completed} of ${total} tasks complete)`}
      className="relative h-36 w-36"
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-border)" strokeWidth="7" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--color-emerald)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * c} ${c}`}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-manrope text-3xl font-bold text-text">{percent}%</span>
        <span className="mt-0.5 text-xs text-fg-muted">
          {completed} of {total || 0} done
        </span>
      </div>
    </div>
  );
}

function HabitCard({
  habits,
  today,
  busyIds,
  onAction,
}: {
  habits: HabitWithStats[];
  today: string;
  busyIds: Set<string>;
  onAction: (habit: HabitWithStats, action: "complete" | "clear" | "increment") => void;
}) {
  const active = habits.filter((h) => !h.archivedAt);
  return (
    <Card padding="none">
      <CardHeader className="flex-row items-center justify-between px-5 pt-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <Flame className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Habits
        </CardTitle>
        <Link href="/app/habits" className="text-xs font-medium no-underline hover:underline">
          Manage
        </Link>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-3">
        {active.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
            <p className="text-sm text-secondary">No habits yet.</p>
            <Link href="/app/habits?new=1" className="mt-2 inline-flex text-sm font-medium no-underline hover:underline">
              Build your first habit
            </Link>
          </div>
        ) : (
          <ul className="space-y-3">
            {active.slice(0, 5).map((h) => {
              const color = ACCENTS[h.color] ?? ACCENTS.emerald;
              const busy = busyIds.has(h.id);
              const pct = Math.round(h.stats.todayProgress * 100);
              return (
                <li key={h.id} className="rounded-xl border border-border bg-elevated/40 p-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color.hex }} aria-hidden="true" />
                    <Link href={`/app/habits?habit=${h.id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-text no-underline hover:text-emerald">
                      {h.name}
                    </Link>
                    <span className="inline-flex items-center gap-1 text-xs text-fg-muted" title={`Current streak: ${h.stats.currentStreak}`}>
                      <Flame className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
                      {h.stats.currentStreak}
                    </span>
                    {h.kind === "binary" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAction(h, h.stats.todayComplete ? "clear" : "complete")}
                        aria-label={h.stats.todayComplete ? `Mark ${h.name} not done today` : `Mark ${h.name} done today`}
                        aria-pressed={h.stats.todayComplete}
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                          h.stats.todayComplete
                            ? "border-emerald bg-emerald text-obsidian"
                            : "border-border text-fg-muted hover:border-emerald hover:text-emerald",
                        )}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        {h.stats.todayComplete ? (
                          <span className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald/30 bg-emerald/10 px-2 text-[11px] font-medium text-emerald">
                            <Check className="h-3 w-3" aria-hidden="true" /> Done
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onAction(h, "increment")}
                            aria-label={`Add ${h.stepValue} ${h.unit || ""} to ${h.name}`}
                            className="inline-flex h-7 items-center gap-1 rounded-full border border-border px-2 text-[11px] font-medium text-secondary transition-colors hover:border-emerald hover:text-emerald disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            {h.stepValue}
                            {h.unit ? ` ${h.unit}` : ""}
                          </button>
                        )}
                        {h.stats.todayValue > 0 ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onAction(h, "clear")}
                            aria-label={`Clear today's entry for ${h.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-border text-fg-muted hover:border-rose/40 hover:text-rose disabled:opacity-50"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <ProgressBar value={pct} label={`${h.name} progress today`} className="flex-1" />
                    <span className="w-24 shrink-0 text-right text-[11px] text-fg-muted">
                      {h.kind === "quantitative"
                        ? `${h.stats.todayValue}/${h.targetValue} ${h.unit}`.trim()
                        : h.stats.todayComplete
                          ? "Done today"
                          : h.stats.scheduledToday
                            ? "Not yet"
                            : "Rest day"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-fg-muted">
                    {h.stats.currentStreak} day streak · {h.stats.weekCompletions}/{h.stats.weekTarget} this week
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {today ? null : null}
      </CardContent>
    </Card>
  );
}

function GoalCard({ goals }: { goals: DashboardData["goals"] }) {
  return (
    <Card padding="none">
      <CardHeader className="flex-row items-center justify-between px-5 pt-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <Target className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Goals
        </CardTitle>
        <Link href="/app/goals" className="text-xs font-medium no-underline hover:underline">
          View all
        </Link>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-3">
        {goals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
            <p className="text-sm text-secondary">No goals yet.</p>
            <Link href="/app/goals?new=1" className="mt-2 inline-flex text-sm font-medium no-underline hover:underline">
              Set your first goal
            </Link>
          </div>
        ) : (
          <ul className="space-y-4">
            {goals.slice(0, 5).map((g) => (
              <li key={g.id}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <Link href={`/app/goals?goal=${g.id}`} className="min-w-0 truncate text-sm font-medium text-text no-underline hover:text-emerald">
                    {g.title}
                  </Link>
                  <span className="shrink-0 font-manrope text-sm font-semibold text-emerald">{g.progress.percent}%</span>
                </div>
                <ProgressBar value={g.progress.percent} label={`${g.title} progress`} />
                <p className="mt-1 text-[11px] text-fg-muted">
                  {g.progress.detail}
                  {g.targetDate ? ` · due ${g.targetDate}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function NotesCard({ notes, mindMap }: { notes: DashboardData["notes"]; mindMap: DashboardData["mindMap"] }) {
  return (
    <Card padding="none">
      <CardHeader className="flex-row items-center justify-between px-5 pt-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <StickyNote className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Notes
        </CardTitle>
        <Link href="/app/notes" className="text-xs font-medium no-underline hover:underline">
          Open notes
        </Link>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-3">
        {notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
            <p className="text-sm text-secondary">No notes yet.</p>
            <Link href="/app/notes?new=1" className="mt-2 inline-flex text-sm font-medium no-underline hover:underline">
              Write your first note
            </Link>
          </div>
        ) : (
          <ul className="space-y-1">
            {notes.slice(0, 5).map((n) => (
              <li key={n.id}>
                <Link
                  href={`/app/notes?note=${n.id}`}
                  className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-text no-underline transition-colors hover:bg-elevated/60 hover:text-emerald"
                >
                  {n.pinned ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald" aria-label="Pinned" /> : <Circle className="h-3 w-3 shrink-0 text-fg-subtle" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate">{n.title || "Untitled note"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {mindMap ? (
          <div className="mt-3 rounded-xl border border-border bg-elevated/40 p-3">
            <div className="flex items-center gap-2 text-sm">
              <Share2 className="h-4 w-4 shrink-0 text-emerald" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium text-text">{mindMap.summary.title}</span>
              <Badge tone="emerald">{mindMap.summary.nodeCount} nodes</Badge>
            </div>
            <Link href={`/app/mindmap/${mindMap.summary.id}`} className="mt-2 inline-flex text-xs font-medium no-underline hover:underline">
              Continue mind map <ArrowRight className="ml-1 h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-border p-3 text-xs text-fg-muted">
            No mind map yet.{" "}
            <Link href="/app/mindmap" className="no-underline hover:underline">
              Create one
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ActivityCard({ dashboard, today }: { dashboard: DashboardData; today: string }) {
  const { year, month } = dashboard.month;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const activity = dashboard.activity;

  const weeks = useMemo(() => monthGrid(year, month, 1, false), [year, month]);
  const labels = useMemo(() => weekdayLabels(1), []);
  const firstKey = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastKey = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  const max = useMemo(() => {
    let m = 0;
    for (let k = firstKey; k <= lastKey; k = addDaysKey(k, 1)) {
      const v = activity[k];
      if (v) m = Math.max(m, v.events + v.tasks);
    }
    return m;
  }, [activity, firstKey, lastKey]);

  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );

  let totalEvents = 0;
  let totalTasks = 0;
  for (let k = firstKey; k <= lastKey; k = addDaysKey(k, 1)) {
    const v = activity[k];
    if (v) {
      totalEvents += v.events;
      totalTasks += v.tasks;
    }
  }

  void tz;
  void today;

  return (
    <Card padding="none">
      <CardHeader className="flex-row items-center justify-between px-5 pt-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarDays className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Activity in {monthLabel}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-3">
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[10px] font-medium uppercase tracking-wider text-fg-muted">
          {labels.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5" role="grid" aria-label={`Daily activity for ${monthLabel}`}>
          {weeks.flat().map((key) => {
            const inMonth = key >= firstKey && key <= lastKey;
            const v = activity[key];
            const total = v ? v.events + v.tasks : 0;
            const intensity = max > 0 ? total / max : 0;
            const bg = !inMonth
              ? "transparent"
              : total === 0
                ? "color-mix(in srgb, var(--color-elevated) 70%, transparent)"
                : `rgba(0, 230, 118, ${0.18 + Math.round(intensity * 4) * 0.16})`;
            return (
              <div
                key={key}
                role="gridcell"
                aria-label={`${key}: ${v?.events ?? 0} events, ${v?.tasks ?? 0} tasks completed`}
                title={`${key} · ${v?.events ?? 0} events · ${v?.tasks ?? 0} tasks completed`}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-lg border text-[11px] font-medium transition-colors",
                  inMonth ? "border-border" : "border-transparent opacity-30",
                  key === today && inMonth && "ring-2 ring-emerald ring-offset-1 ring-offset-surface",
                )}
                style={{ background: bg }}
              >
                {inMonth ? (
                  <span className={cn(total > 0 ? "text-text" : "text-fg-muted", key === today && "text-emerald")}>
                    {Number(key.slice(8, 10))}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
          <span>
            {totalTasks} {totalTasks === 1 ? "task" : "tasks"} completed · {totalEvents}{" "}
            {totalEvents === 1 ? "event" : "events"} scheduled
          </span>
          <span className="inline-flex items-center gap-1.5" aria-hidden="true">
            Less
            <span className="h-3 w-3 rounded-sm border border-border bg-elevated/70" />
            <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(0,230,118,0.30)" }} />
            <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(0,230,118,0.55)" }} />
            <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(0,230,118,0.82)" }} />
            More
          </span>
        </div>
        <p className="mt-2 text-[11px] text-fg-muted">
          {totalEvents + totalTasks === 0
            ? "No recorded activity this month yet — completed tasks and scheduled events will appear here."
            : "Shows tasks completed and events scheduled per day."}
        </p>
      </CardContent>
    </Card>
  );
}
