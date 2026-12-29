"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  Apple,
  Archive,
  ArchiveRestore,
  Bike,
  BookOpen,
  Brain,
  Check,
  Coffee,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  HeartPulse,
  Leaf,
  Minus,
  Moon,
  Music,
  Pencil,
  PenLine,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useHabits } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, ProgressBar } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import { ACCENTS, type Accent } from "@/lib/domain/constants";
import { addDaysKey, weekdayOfKey, type DateFormat } from "@/lib/domain/dates";
import {
  describeHabitFrequency,
  HABIT_COLORS,
  HABIT_ICONS,
  type HabitFrequency,
} from "@/lib/domain/habits";
import { habitCreateSchema, habitUpdateSchema } from "@/lib/validation/schemas";
import type { HabitWithStats } from "@/lib/types";
import { useMe } from "@/lib/client/hooks";

const HABIT_ICON_MAP: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  dumbbell: Dumbbell,
  droplets: Droplets,
  moon: Moon,
  "book-open": BookOpen,
  brain: Brain,
  "heart-pulse": HeartPulse,
  footprints: Footprints,
  apple: Apple,
  coffee: Coffee,
  sun: Sun,
  leaf: Leaf,
  "pen-line": PenLine,
  music: Music,
  bike: Bike,
  flame: Flame,
};

function HabitIcon({ name, className }: { name: string; className?: string }) {
  const Icon = HABIT_ICON_MAP[name] ?? Sparkles;
  return <Icon className={className} aria-hidden="true" />;
}

function freqLabel(freq: HabitFrequency): string {
  return describeHabitFrequency(freq);
}

export function HabitsView() {
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data: meData } = useMe();
  const dateFormat: DateFormat = meData?.user.preferences.dateFormat ?? "us";

  const [showArchived, setShowArchived] = useState(false);
  const { data, error, isLoading, mutate } = useHabits({ includeArchived: showArchived ? "1" : "0" });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HabitWithStats | null>(null);
  const [deleting, setDeleting] = useState<HabitWithStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyHabit, setBusyHabit] = useState<string | null>(null);

  const habits = data?.habits ?? [];
  const today = data?.today ?? null;

  const revalidateAll = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/habits") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/analytics") ||
            k.startsWith("/api/v1/search")),
      ),
    ]);
  }, [mutate, globalMutate]);

  // Deep links: ?new=1 opens create, ?habit=<id> opens edit.
  const newParam = searchParams.get("new");
  const habitParam = searchParams.get("habit");
  useEffect(() => {
    if (newParam === "1") {
      setEditing(null);
      setFormOpen(true);
    }
  }, [newParam]);
  useEffect(() => {
    if (!habitParam) return;
    let cancelled = false;
    (async () => {
      try {
        const habit = await apiFetch<HabitWithStats>(`/api/v1/habits/${habitParam}`);
        if (cancelled) return;
        setEditing(habit);
        setFormOpen(true);
      } catch {
        if (!cancelled) toast({ tone: "error", title: "Habit not found", description: "It may have been deleted." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [habitParam, toast]);

  const runEntry = async (
    habit: HabitWithStats,
    action: { kind: "set"; value: number } | { kind: "delta"; delta: number } | { kind: "clear" },
    date: string,
  ) => {
    if (busyHabit) return;
    setBusyHabit(habit.id);
    try {
      if (action.kind === "clear") {
        await apiFetch(`/api/v1/habits/${habit.id}/entries?date=${date}`, { method: "DELETE" });
      } else if (action.kind === "set") {
        await apiFetch(`/api/v1/habits/${habit.id}/entries`, {
          method: "PUT",
          body: { date, value: action.value },
        });
      } else {
        await apiFetch(`/api/v1/habits/${habit.id}/entries`, {
          method: "PUT",
          body: { date, delta: action.delta },
        });
      }
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update habit",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusyHabit(null);
    }
  };

  const toggleDay = (habit: HabitWithStats, date: string, currentValue: number) => {
    if (!today || date > today) return;
    const target = habit.targetValue > 0 ? habit.targetValue : 1;
    const complete = currentValue >= target - 1e-9;
    if (complete) void runEntry(habit, { kind: "clear" }, date);
    else void runEntry(habit, { kind: "set", value: target }, date);
  };

  const setArchived = async (habit: HabitWithStats, archived: boolean) => {
    if (busyHabit) return;
    setBusyHabit(habit.id);
    try {
      await apiFetch(`/api/v1/habits/${habit.id}`, { method: "PATCH", body: { archived } });
      toast({ tone: "success", title: archived ? "Habit archived" : "Habit restored", description: habit.name });
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: archived ? "Couldn't archive habit" : "Couldn't restore habit",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusyHabit(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/habits/${deleting.id}`, { method: "DELETE" });
      toast({ tone: "success", title: "Habit deleted", description: deleting.name });
      setDeleting(null);
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete habit",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const activeCount = habits.filter((h) => !h.archivedAt).length;
  const archivedCount = habits.filter((h) => h.archivedAt).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Rituals"
        title="Habits"
        description="Small actions, repeated on purpose. Every streak and rate below is calculated from your logged entries."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setShowArchived((s) => !s)}
              aria-pressed={showArchived}
            >
              <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {showArchived ? "Hide archived" : `Show archived${archivedCount ? ` (${archivedCount})` : ""}`}
            </Button>
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New habit
            </Button>
          </>
        }
      />

      {isLoading && !data ? (
        <LoadingState label="Loading habits…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load habits" message={error.message} onRetry={() => void mutate()} />
      ) : habits.length === 0 ? (
        <EmptyState
          icon={<Flame className="h-5 w-5" />}
          title={showArchived ? "No habits yet" : "Build your first habit"}
          description="Habits can be simple yes/no routines or measurable goals like 8 glasses of water a day. Log entries daily and watch your streaks grow."
          action={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create a habit
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {activeCount > 0 || showArchived ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {habits
                .filter((h) => !h.archivedAt)
                .map((h) => (
                  <HabitCard
                    key={h.id}
                    habit={h}
                    today={today}
                    busy={busyHabit === h.id}
                    dateFormat={dateFormat}
                    onToggleToday={() => {
                      if (!today) return;
                      const complete = h.stats.todayComplete;
                      if (h.kind === "binary") {
                        void runEntry(h, complete ? { kind: "clear" } : { kind: "set", value: 1 }, today);
                      } else if (complete) {
                        void runEntry(h, { kind: "clear" }, today);
                      } else {
                        void runEntry(h, { kind: "delta", delta: h.stepValue > 0 ? h.stepValue : 1 }, today);
                      }
                    }}
                    onIncrement={() => today && void runEntry(h, { kind: "delta", delta: h.stepValue > 0 ? h.stepValue : 1 }, today)}
                    onDecrement={() => today && void runEntry(h, { kind: "delta", delta: -(h.stepValue > 0 ? h.stepValue : 1) }, today)}
                    onClearToday={() => today && void runEntry(h, { kind: "clear" }, today)}
                    onToggleDay={(date, value) => toggleDay(h, date, value)}
                    onEdit={() => {
                      setEditing(h);
                      setFormOpen(true);
                    }}
                    onArchive={() => void setArchived(h, true)}
                    onDelete={() => setDeleting(h)}
                  />
                ))}
            </div>
          ) : null}

          {showArchived && archivedCount > 0 ? (
            <div>
              <h2 className="mb-3 font-manrope text-base font-semibold text-text">Archived</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {habits
                  .filter((h) => h.archivedAt)
                  .map((h) => (
                    <Card key={h.id} padding="sm" className="opacity-80">
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                          style={{ background: (ACCENTS[h.color as Accent] ?? ACCENTS.emerald).soft, color: (ACCENTS[h.color as Accent] ?? ACCENTS.emerald).hex }}
                        >
                          <HabitIcon name={h.icon} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-text">{h.name}</p>
                          <p className="text-xs text-fg-muted">
                            {freqLabel(h.frequency)} · {h.stats.totalCompletions} completions · best streak {h.stats.bestStreak}
                          </p>
                        </div>
                        <Button variant="outline" size="sm" disabled={busyHabit === h.id} onClick={() => void setArchived(h, false)}>
                          <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Restore
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete ${h.name}`} onClick={() => setDeleting(h)}>
                          <Trash2 className="h-4 w-4 text-rose" />
                        </Button>
                      </div>
                    </Card>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      <HabitFormModal
        open={formOpen}
        habit={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={async (message) => {
          setFormOpen(false);
          setEditing(null);
          toast({ tone: "success", title: message });
          await revalidateAll();
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this habit?"
        description={
          deleting
            ? `“${deleting.name}” and its complete entry history (${deleting.stats.totalCompletions} logged ${deleting.stats.totalCompletions === 1 ? "completion" : "completions"}) will be permanently deleted. If you only want to pause it, archive it instead.`
            : ""
        }
        confirmLabel="Delete habit"
        busy={busy}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

// ── Habit card ───────────────────────────────────────────────────────────────

function HabitCard({
  habit,
  today,
  busy,
  dateFormat,
  onToggleToday,
  onIncrement,
  onDecrement,
  onClearToday,
  onToggleDay,
  onEdit,
  onArchive,
  onDelete,
}: {
  habit: HabitWithStats;
  today: string | null;
  busy: boolean;
  dateFormat: DateFormat;
  onToggleToday: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  onClearToday: () => void;
  onToggleDay: (date: string, value: number) => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const accent = ACCENTS[habit.color as Accent] ?? ACCENTS.emerald;
  const stats = habit.stats;
  const entryByDate = useMemo(() => new Map(habit.entries.map((e) => [e.date, e.value])), [habit.entries]);
  const weekRate = Math.round(stats.recentRate * 100);
  const weekPct = Math.round(stats.weekProgress * 100);

  const lastDays = useMemo(() => {
    if (!today) return [];
    return Array.from({ length: 7 }, (_, i) => addDaysKey(today, -(6 - i)));
  }, [today]);

  const target = habit.targetValue > 0 ? habit.targetValue : 1;
  const fmtValue = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, ""));

  return (
    <Card padding="none" className={cn("overflow-hidden", busy && "opacity-90")}>
      <div className="flex items-start gap-3 border-b border-border px-4 py-3.5">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border"
          style={{ background: accent.soft, color: accent.hex }}
        >
          <HabitIcon name={habit.icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-manrope text-base font-semibold text-text">{habit.name}</h3>
          <p className="truncate text-xs text-fg-muted">
            {freqLabel(habit.frequency)}
            {habit.kind === "quantitative" ? ` · target ${fmtValue(target)} ${habit.unit}`.trimEnd() : ""}
            {habit.description ? ` · ${habit.description}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${habit.name}`}
            className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-emerald"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onArchive}
            aria-label={`Archive ${habit.name}`}
            title="Archive habit"
            className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-amber"
          >
            <Archive className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${habit.name}`}
            className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-rose/10 hover:text-rose"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 px-4 pt-4 sm:grid-cols-4">
        <StatTile icon={<Flame className="h-3.5 w-3.5 text-amber" />} label="Current streak" value={`${stats.currentStreak}`} suffix={stats.currentStreak === 1 ? "day" : "days"} />
        <StatTile label="Best streak" value={`${stats.bestStreak}`} suffix={stats.bestStreak === 1 ? "day" : "days"} />
        <StatTile label="30-day rate" value={`${weekRate}%`} />
        <StatTile label="Total" value={`${stats.totalCompletions}`} suffix={stats.totalCompletions === 1 ? "time" : "times"} />
      </div>

      <div className="px-4 pt-3">
        <div className="mb-1 flex items-center justify-between text-[11px] text-fg-muted">
          <span>
            {habit.frequency.type === "flexible" ? "This week" : "This week"} · {stats.weekCompletions} of {stats.weekTarget}
          </span>
          <span>{weekPct}%</span>
        </div>
        <ProgressBar value={weekPct} label={`${habit.name} weekly progress`} />
      </div>

      {/* Today controls */}
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border/70 bg-elevated/25 px-4 py-3">
        {today ? (
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">Today</p>
            <p className="text-sm text-text">
              {habit.kind === "quantitative" ? (
                <>
                  <span className={cn("font-semibold", stats.todayComplete && "text-emerald")}>
                    {fmtValue(stats.todayValue)}
                  </span>{" "}
                  / {fmtValue(target)} {habit.unit}
                  {stats.todayComplete ? " · goal met" : ""}
                </>
              ) : stats.todayComplete ? (
                <span className="font-medium text-emerald">Done</span>
              ) : stats.scheduledToday ? (
                "Not logged yet"
              ) : (
                "Rest day — optional"
              )}
            </p>
          </div>
        ) : null}

        {habit.kind === "binary" ? (
          <Button
            variant={stats.todayComplete ? "outline" : "default"}
            size="sm"
            onClick={onToggleToday}
            disabled={busy || !today}
            aria-pressed={stats.todayComplete}
            className={cn(stats.todayComplete && "border-emerald/40 text-emerald")}
          >
            <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {stats.todayComplete ? "Completed — undo" : "Mark done"}
          </Button>
        ) : (
          <div className="flex items-center gap-1.5">
            {stats.todayValue > 0 ? (
              <button
                type="button"
                onClick={onClearToday}
                disabled={busy || !today}
                aria-label={`Clear today's entry for ${habit.name}`}
                title="Clear today"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-fg-muted transition-colors hover:border-rose/40 hover:text-rose disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onDecrement}
              disabled={busy || !today || stats.todayValue <= 0}
              aria-label={`Remove ${fmtValue(habit.stepValue)} ${habit.unit} from today`}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-secondary transition-colors hover:border-emerald/40 hover:text-emerald disabled:opacity-50"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <Button variant={stats.todayComplete ? "outline" : "default"} size="sm" onClick={onIncrement} disabled={busy || !today}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {fmtValue(habit.stepValue)} {habit.unit || "step"}
            </Button>
          </div>
        )}
      </div>

      {/* 7-day strip (history & corrections) */}
      <div className="px-4 pb-4 pt-3">
        <p className="mb-1.5 text-[11px] text-fg-muted">Last 7 days — click a past day to log or correct it</p>
        <div className="flex justify-between gap-1.5">
          {lastDays.map((key) => {
            const value = entryByDate.get(key) ?? 0;
            const complete = value >= target - 1e-9;
            const partial = !complete && value > 0;
            const isToday = key === today;
            const wd = ["S", "M", "T", "W", "T", "F", "S"][weekdayOfKey(key)];
            const dayNum = Number(key.slice(8, 10));
            return (
              <button
                key={key}
                type="button"
                onClick={() => onToggleDay(key, value)}
                disabled={busy}
                title={`${key} · ${complete ? "completed" : partial ? `${fmtValue(value)} / ${fmtValue(target)}` : "not logged"} (click to ${complete ? "clear" : "mark complete"})`}
                aria-label={`${habit.name} on ${key}: ${complete ? "completed" : partial ? "partial" : "not logged"}. Click to ${complete ? "clear" : "mark complete"}.`}
                aria-pressed={complete}
                className={cn(
                  "flex h-11 flex-1 flex-col items-center justify-center rounded-lg border text-[10px] font-medium leading-tight transition-colors disabled:opacity-50",
                  complete
                    ? "border-emerald/50 bg-emerald/20 text-emerald"
                    : partial
                      ? "border-emerald/40 border-dashed text-emerald"
                      : "border-border text-fg-muted hover:border-emerald/40 hover:text-text",
                  isToday && "ring-1 ring-emerald/50",
                )}
                style={partial ? { background: `linear-gradient(to top, ${accent.hex}33 ${Math.min(100, Math.round((value / target) * 100))}%, transparent 0)` } : undefined}
              >
                <span className="opacity-70">{wd}</span>
                <span>{dayNum}</span>
              </button>
            );
          })}
        </div>
        <p className="sr-only">Displayed using your date format ({dateFormat}).</p>
      </div>
    </Card>
  );
}

function StatTile({
  icon,
  label,
  value,
  suffix,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  suffix?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-elevated/40 px-3 py-2">
      <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-fg-muted">
        {icon}
        {label}
      </p>
      <p className="mt-1 font-manrope text-lg font-bold leading-none text-text">
        {value}
        {suffix ? <span className="ml-1 text-[11px] font-normal text-fg-muted">{suffix}</span> : null}
      </p>
    </div>
  );
}

// ── Habit form ───────────────────────────────────────────────────────────────

interface HabitFormState {
  name: string;
  description: string;
  icon: string;
  color: Accent;
  kind: "binary" | "quantitative";
  targetValue: string;
  stepValue: string;
  unit: string;
  freqType: "daily" | "weekly" | "flexible";
  freqDays: number[];
  timesPerWeek: string;
}

function emptyHabitForm(): HabitFormState {
  return {
    name: "",
    description: "",
    icon: "sparkles",
    color: "emerald",
    kind: "binary",
    targetValue: "8",
    stepValue: "1",
    unit: "",
    freqType: "daily",
    freqDays: [1, 3, 5],
    timesPerWeek: "3",
  };
}

function formFromHabit(h: HabitWithStats): HabitFormState {
  return {
    name: h.name,
    description: h.description,
    icon: h.icon,
    color: (HABIT_COLORS as readonly string[]).includes(h.color) ? h.color : "emerald",
    kind: h.kind,
    targetValue: String(h.targetValue),
    stepValue: String(h.stepValue),
    unit: h.unit,
    freqType: h.frequency.type,
    freqDays: h.frequency.type === "weekly" ? h.frequency.days : [weekdayOfKey(todayFallback())],
    timesPerWeek: h.frequency.type === "flexible" ? String(h.frequency.timesPerWeek) : "3",
  };
}

function todayFallback(): string {
  return new Date().toISOString().slice(0, 10);
}

const DAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

function HabitFormModal({
  open,
  habit,
  onClose,
  onSaved,
}: {
  open: boolean;
  habit: HabitWithStats | null;
  onClose: () => void;
  onSaved: (message: string) => void | Promise<void>;
}) {
  const [form, setForm] = useState<HabitFormState>(emptyHabitForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(habit ? formFromHabit(habit) : emptyHabitForm());
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, habit]);

  const set = <K extends keyof HabitFormState>(key: K, value: HabitFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (Object.keys(e).length === 0) return e;
      return {};
    });
  };

  const toggleDay = (day: number) => {
    setForm((f) => {
      const has = f.freqDays.includes(day);
      const next = has ? f.freqDays.filter((d) => d !== day) : [...f.freqDays, day].sort((a, b) => a - b);
      return { ...f, freqDays: next };
    });
    setErrors((e) => (Object.keys(e).length === 0 ? e : {}));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    let frequency: HabitFrequency;
    if (form.freqType === "weekly") {
      frequency = { type: "weekly", days: [...form.freqDays].sort((a, b) => a - b) };
    } else if (form.freqType === "flexible") {
      frequency = { type: "flexible", timesPerWeek: Math.floor(Number(form.timesPerWeek) || 0) };
    } else {
      frequency = { type: "daily" };
    }

    const payload = {
      name: form.name,
      description: form.description.trim(),
      icon: form.icon,
      color: form.color,
      kind: form.kind,
      targetValue: form.kind === "quantitative" ? Number(form.targetValue) : 1,
      stepValue: form.kind === "quantitative" ? Number(form.stepValue) : 1,
      unit: form.kind === "quantitative" ? form.unit.trim() : "",
      frequency,
    };

    const parsed = habit ? habitUpdateSchema.safeParse(payload) : habitCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const flat = firstFieldErrors(parsed.error.flatten().fieldErrors);
      if (form.freqType === "weekly" && form.freqDays.length === 0) {
        flat.frequency = "Pick at least one day";
      }
      setErrors(flat);
      return;
    }
    if (form.freqType === "weekly" && form.freqDays.length === 0) {
      setErrors({ frequency: "Pick at least one day" });
      return;
    }

    setSaving(true);
    try {
      if (habit) {
        await apiFetch(`/api/v1/habits/${habit.id}`, { method: "PATCH", body: payload });
        await onSaved("Habit updated");
      } else {
        await apiFetch("/api/v1/habits", { method: "POST", body: payload });
        await onSaved("Habit created");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        if (err.fieldErrors) setErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title={habit ? "Edit habit" : "New habit"}
      description="Habits are measured from your logged entries — change them any time and your stats update."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="habit-form" disabled={saving}>
            {saving ? "Saving…" : habit ? "Save changes" : "Create habit"}
          </Button>
        </>
      }
    >
      <form id="habit-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}

        <Field label="Name" htmlFor="habit-name" error={errors.name}>
          <Input
            id="habit-name"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Drink water"
            maxLength={80}
            error={Boolean(errors.name)}
            data-autofocus
          />
        </Field>

        <Field label="Description" htmlFor="habit-description" error={errors.description}>
          <Textarea
            id="habit-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Why does this habit matter?"
            rows={2}
            maxLength={300}
            error={Boolean(errors.description)}
          />
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-secondary">Icon</legend>
          <div className="grid grid-cols-8 gap-1.5">
            {HABIT_ICONS.map((icon) => {
              const active = form.icon === icon;
              return (
                <button
                  key={icon}
                  type="button"
                  onClick={() => set("icon", icon)}
                  aria-label={icon.replace(/-/g, " ")}
                  aria-pressed={active}
                  className={cn(
                    "flex h-9 items-center justify-center rounded-lg border transition-colors",
                    active ? "border-emerald/50 bg-emerald/10 text-emerald" : "border-border text-fg-muted hover:text-text",
                  )}
                >
                  <HabitIcon name={icon} className="h-4 w-4" />
                </button>
              );
            })}
          </div>
          {errors.icon ? <p className="mt-1 text-xs text-rose">{errors.icon}</p> : null}
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-secondary">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {HABIT_COLORS.map((c) => {
              const accent = ACCENTS[c];
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => set("color", c as Accent)}
                  aria-label={accent.label}
                  aria-pressed={form.color === c}
                  title={accent.label}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-105",
                    form.color === c ? "border-text" : "border-transparent",
                  )}
                >
                  <span className="h-5 w-5 rounded-full" style={{ background: accent.hex }} />
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-secondary">How do you measure it?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm",
                form.kind === "binary" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary",
              )}
            >
              <input
                type="radio"
                name="habit-kind"
                className="mt-0.5 accent-[var(--color-emerald)]"
                checked={form.kind === "binary"}
                onChange={() => set("kind", "binary")}
              />
              <span>
                <span className="block font-medium">Yes or no</span>
                <span className="block text-xs text-fg-muted">Done or not done, once per day.</span>
              </span>
            </label>
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm",
                form.kind === "quantitative" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary",
              )}
            >
              <input
                type="radio"
                name="habit-kind"
                className="mt-0.5 accent-[var(--color-emerald)]"
                checked={form.kind === "quantitative"}
                onChange={() => set("kind", "quantitative")}
              />
              <span>
                <span className="block font-medium">Measured amount</span>
                <span className="block text-xs text-fg-muted">Count something toward a daily target.</span>
              </span>
            </label>
          </div>
        </fieldset>

        {form.kind === "quantitative" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Daily target" htmlFor="habit-target" error={errors.targetValue}>
              <Input
                id="habit-target"
                type="number"
                min="0.0001"
                step="any"
                value={form.targetValue}
                onChange={(e) => set("targetValue", e.target.value)}
                error={Boolean(errors.targetValue)}
              />
            </Field>
            <Field label="Step per tap" htmlFor="habit-step" error={errors.stepValue}>
              <Input
                id="habit-step"
                type="number"
                min="0.0001"
                step="any"
                value={form.stepValue}
                onChange={(e) => set("stepValue", e.target.value)}
                error={Boolean(errors.stepValue)}
              />
            </Field>
            <Field label="Unit" htmlFor="habit-unit" error={errors.unit} hint="e.g. glasses, min, pages">
              <Input
                id="habit-unit"
                value={form.unit}
                onChange={(e) => set("unit", e.target.value)}
                placeholder="Optional"
                maxLength={24}
                error={Boolean(errors.unit)}
              />
            </Field>
          </div>
        ) : null}

        <div className="rounded-xl border border-border bg-elevated/30 p-3.5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Frequency" htmlFor="habit-freq">
              <Select
                id="habit-freq"
                value={form.freqType}
                onChange={(e) => set("freqType", e.target.value as HabitFormState["freqType"])}
              >
                <option value="daily">Every day</option>
                <option value="weekly">Specific days of the week</option>
                <option value="flexible">Flexible — times per week</option>
              </Select>
            </Field>
            {form.freqType === "flexible" ? (
              <Field label="Times per week" htmlFor="habit-times" error={errors.frequency}>
                <Input
                  id="habit-times"
                  type="number"
                  min={1}
                  max={7}
                  value={form.timesPerWeek}
                  onChange={(e) => set("timesPerWeek", e.target.value)}
                  error={Boolean(errors.frequency)}
                />
              </Field>
            ) : null}
          </div>
          {form.freqType === "weekly" ? (
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-medium text-secondary">On these days</p>
              <div className="flex flex-wrap gap-1.5">
                {DAY_OPTIONS.map((d) => {
                  const active = form.freqDays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDay(d.value)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-emerald/40 bg-emerald/15 text-emerald"
                          : "border-border text-fg-muted hover:border-emerald/30 hover:text-text",
                      )}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              {errors.frequency ? (
                <p role="alert" className="mt-1 text-xs text-rose">
                  {errors.frequency}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
