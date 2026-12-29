"use client";

import { useMemo, useState } from "react";
import { Link } from "@/components/ui/link";
import {
  Activity,
  AlarmClock,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flame,
  Info,
  ListChecks,
  Target,
  TrendingUp,
} from "lucide-react";
import { useAnalytics } from "@/lib/client/hooks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, ProgressBar } from "@/components/ui/page";
import { cn } from "@/lib/client/cn";
import { PRIORITY_META, ACCENTS, type Accent } from "@/lib/domain/constants";
import { formatDurationMinutes } from "@/lib/domain/dates";
import type { AnalyticsData, ActivityBucket } from "@/lib/types";

const RANGES: { value: "7d" | "30d" | "90d" | "12m"; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "12m", label: "12 months" },
];

const SERIES = [
  { key: "tasksCompleted" as const, label: "Tasks completed", color: "#00E676" },
  { key: "habitCompletions" as const, label: "Habit check-ins", color: "#5CC8FF" },
  { key: "events" as const, label: "Events scheduled", color: "#B18CFF" },
];

export function AnalyticsView() {
  const [range, setRange] = useState<"7d" | "30d" | "90d" | "12m">("30d");
  const { data, error, isLoading, isValidating, mutate } = useAnalytics(range);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Insight"
        title="Analytics"
        description="Every number on this page is calculated from your saved tasks, habits, goals and events. Nothing is estimated or generated."
        actions={
          <div role="tablist" aria-label="Analytics range" className="flex rounded-lg border border-border bg-surface p-1">
            {RANGES.map((r) => (
              <button
                key={r.value}
                type="button"
                role="tab"
                aria-selected={range === r.value}
                onClick={() => setRange(r.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  range === r.value ? "bg-emerald/15 text-emerald" : "text-fg-muted hover:bg-elevated hover:text-text",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        }
      />

      {isLoading && !data ? (
        <LoadingState label="Crunching your numbers…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load analytics" message={error.message} onRetry={() => void mutate()} />
      ) : data ? (
        <div className={cn("space-y-4 transition-opacity", isValidating && "opacity-80")}>
          <p className="text-xs text-fg-muted">
            Showing <span className="font-medium text-secondary">{data.range.label}</span> · {data.range.from} to {data.range.to}
            {data.range.bucket === "day" ? " · grouped by day" : " · grouped by month"}
          </p>

          {/* Summary tiles */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryTile
              icon={<CheckCircle2 className="h-4 w-4" />}
              label="Tasks completed"
              value={String(data.summary.tasksCompleted)}
              sub={`${data.summary.tasksCreated} created in range`}
            />
            <SummaryTile
              icon={<ListChecks className="h-4 w-4" />}
              label="Open tasks now"
              value={String(data.summary.openTasks)}
              sub={
                data.summary.overdueTasks > 0
                  ? `${data.summary.overdueTasks} overdue now${data.summary.overdueRate !== null ? ` · ${Math.round(data.summary.overdueRate * 100)}% overdue rate` : ""}`
                  : "Nothing overdue"
              }
              tone={data.summary.overdueTasks > 0 ? "rose" : undefined}
            />
            <SummaryTile
              icon={<Flame className="h-4 w-4" />}
              label="Habit completion rate"
              value={data.summary.habitRate === null ? "—" : `${Math.round(data.summary.habitRate * 100)}%`}
              sub={data.summary.habitRate === null ? "No scheduled habits in range" : "Completed ÷ expected check-ins"}
            />
            <SummaryTile
              icon={<Target className="h-4 w-4" />}
              label="Average goal progress"
              value={data.summary.goalAvgProgress === null ? "—" : `${Math.round(data.summary.goalAvgProgress)}%`}
              sub={
                data.summary.activeGoals + data.summary.completedGoals === 0
                  ? "No active or completed goals"
                  : `Across ${data.summary.activeGoals} active · ${data.summary.completedGoals} completed`
              }
            />
            <SummaryTile
              icon={<CalendarDays className="h-4 w-4" />}
              label="Events in range"
              value={String(data.summary.eventsInRange)}
              sub="Recurring occurrences counted once each"
            />
            <SummaryTile
              icon={<Clock className="h-4 w-4" />}
              label="Scheduled time"
              value={formatDurationMinutes(data.summary.scheduledMinutes)}
              sub="Timed events only (all-day excluded)"
            />
            <SummaryTile
              icon={<TrendingUp className="h-4 w-4" />}
              label="Active goals"
              value={String(data.summary.activeGoals)}
              sub={`${data.summary.completedGoals} completed overall`}
            />
            <SummaryTile
              icon={<AlarmClock className="h-4 w-4" />}
              label="Overdue rate"
              value={data.summary.overdueRate === null ? "—" : `${Math.round(data.summary.overdueRate * 100)}%`}
              sub="Overdue ÷ open tasks + completed in range"
              tone={data.summary.overdueRate && data.summary.overdueRate > 0.25 ? "amber" : undefined}
            />
          </div>

          {/* Activity chart */}
          <ActivityChart buckets={data.buckets} label={data.range.label} />

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Priority breakdown */}
            <Card padding="none">
              <CardHeader className="px-5 pt-5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Tasks by priority
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-5 pt-3">
                <PriorityBars data={data.tasksByPriority} />
              </CardContent>
            </Card>

            {/* Upcoming deadlines */}
            <Card padding="none">
              <CardHeader className="px-5 pt-5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Upcoming deadlines
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-5 pt-3">
                {data.upcomingDeadlines.length === 0 ? (
                  <p className="py-6 text-center text-sm text-fg-muted">
                    Nothing with a due date coming up. Tasks, milestones, goals and events with dates will appear here.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/70">
                    {data.upcomingDeadlines.map((d) => (
                      <li key={`${d.kind}-${d.id}-${d.date}`}>
                        <Link
                          href={d.href}
                          className="flex items-center gap-3 py-2.5 text-sm text-text no-underline transition-colors hover:text-emerald"
                        >
                          <Badge
                            tone={
                              d.kind === "task"
                                ? "sky"
                                : d.kind === "goal"
                                  ? "emerald"
                                  : d.kind === "milestone"
                                    ? "violet"
                                    : "amber"
                            }
                          >
                            {d.kind === "task" ? "Task" : d.kind === "goal" ? "Goal" : d.kind === "milestone" ? "Milestone" : "Event"}
                          </Badge>
                          <span className="min-w-0 flex-1 truncate">{d.title}</span>
                          <span className="shrink-0 text-right text-xs text-fg-muted">
                            <span className="block">{d.date}</span>
                            <span className="block">{d.time ? `${d.time} · ${d.meta}` : d.meta}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Habits */}
            <Card padding="none">
              <CardHeader className="flex-row items-center justify-between px-5 pt-5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Flame className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Habit consistency
                </CardTitle>
                <Link href="/app/habits" className="text-xs font-medium no-underline hover:underline">
                  Habits
                </Link>
              </CardHeader>
              <CardContent className="px-5 pb-5 pt-3">
                {data.habits.length === 0 ? (
                  <p className="py-6 text-center text-sm text-fg-muted">
                    No habits to show yet. Create a habit and log a few days to see consistency and streaks here.
                  </p>
                ) : (
                  <ul className="space-y-4">
                    {data.habits.map((h) => {
                      const accent = ACCENTS[h.color as Accent] ?? ACCENTS.emerald;
                      const rate = Math.round(h.rate * 100);
                      return (
                        <li key={h.id}>
                          <div className="mb-1.5 flex items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent.hex }} aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">
                              {h.name}
                              {h.archived ? <span className="ml-1.5 text-[10px] text-fg-subtle">(archived)</span> : null}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted" title="Current streak">
                              <Flame className="h-3 w-3 text-amber" aria-hidden="true" /> {h.currentStreak}d
                            </span>
                            <span className="w-10 text-right font-manrope text-sm font-semibold text-emerald">{rate}%</span>
                          </div>
                          <ProgressBar value={rate} label={`${h.name} completion rate`} />
                          <p className="mt-1 text-[11px] text-fg-muted">
                            {h.completions} of {h.expected} expected {h.expected === 1 ? "check-in" : "check-ins"} · best streak {h.bestStreak}d
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Goals */}
            <Card padding="none">
              <CardHeader className="flex-row items-center justify-between px-5 pt-5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Target className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Goal progress
                </CardTitle>
                <Link href="/app/goals" className="text-xs font-medium no-underline hover:underline">
                  Goals
                </Link>
              </CardHeader>
              <CardContent className="px-5 pb-5 pt-3">
                {data.goals.length === 0 ? (
                  <div className="py-4">
                    <EmptyState
                      icon={<Target className="h-5 w-5" />}
                      title="No goals yet"
                      description="Create a goal with milestones or a measurable target to see progress here."
                      action={
                        <Link href="/app/goals?new=1" className="inline-flex text-sm font-medium no-underline hover:underline">
                          Create a goal <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      }
                    />
                  </div>
                ) : (
                  <ul className="space-y-4">
                    {data.goals.map((g) => (
                      <li key={g.id}>
                        <Link
                          href={`/app/goals?goal=${g.id}`}
                          className="mb-1.5 flex items-baseline gap-2 no-underline"
                        >
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{g.title}</span>
                          <span className="shrink-0 font-manrope text-sm font-semibold text-emerald">{g.percent}%</span>
                        </Link>
                        <ProgressBar value={g.percent} label={`${g.title} progress`} />
                        <p className="mt-1 text-[11px] text-fg-muted">
                          {g.category} · {g.status}
                          {g.targetDate ? ` · target ${g.targetDate}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Definitions */}
          <Card padding="none">
            <CardHeader className="px-5 pt-5">
              <CardTitle className="flex items-center gap-2 text-base">
                <Info className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> How these metrics are defined
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5 pb-5 pt-3">
              <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {data.definitions.map((d) => (
                  <div key={d.key} className="rounded-xl border border-border/70 bg-elevated/30 px-3.5 py-2.5">
                    <dt className="text-xs font-semibold text-text">{d.label}</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-fg-muted">{d.formula}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[11px] leading-relaxed text-fg-muted">
                Gesto does not use artificial intelligence, predictions or third-party analytics. Figures are computed on
                your server from your own records for the selected range and your profile time zone.
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function SummaryTile({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  tone?: "rose" | "amber";
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface/70 p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
        <span className={cn(tone === "rose" ? "text-rose" : tone === "amber" ? "text-amber" : "text-emerald")}>{icon}</span>
        {label}
      </p>
      <p className="mt-2 font-manrope text-2xl font-bold leading-none tracking-tight text-text">{value}</p>
      <p className="mt-1.5 text-[11px] leading-snug text-fg-muted">{sub}</p>
    </div>
  );
}

// ── Activity chart ───────────────────────────────────────────────────────────

function ActivityChart({ buckets, label }: { buckets: ActivityBucket[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 860;
  const H = 240;
  const padL = 34;
  const padR = 10;
  const padT = 14;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const max = useMemo(() => {
    let m = 0;
    for (const b of buckets) m = Math.max(m, b.tasksCompleted, b.habitCompletions, b.events);
    return Math.max(4, m);
  }, [buckets]);

  const totals = useMemo(() => {
    const t = { tasksCompleted: 0, habitCompletions: 0, events: 0 };
    for (const b of buckets) {
      t.tasksCompleted += b.tasksCompleted;
      t.habitCompletions += b.habitCompletions;
      t.events += b.events;
    }
    return t;
  }, [buckets]);

  const n = Math.max(1, buckets.length);
  const groupW = plotW / n;
  const barW = Math.max(1.5, Math.min(12, (groupW - 3) / SERIES.length));
  const yTicks = 4;
  const tickStep = Math.max(1, Math.ceil(max / yTicks));
  const niceMax = tickStep * yTicks;
  const labelEvery = n > 60 ? 5 : n > 20 ? 3 : n > 10 ? 2 : 1;

  const hovered = hover !== null ? buckets[hover] : null;

  return (
    <Card padding="none">
      <CardHeader className="flex-col items-start gap-2 px-5 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Activity over time
        </CardTitle>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-muted">
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
              {s.label}: <span className="font-medium text-secondary">{totals[s.key]}</span>
            </span>
          ))}
        </div>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-3">
        <figure className="m-0">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label={`Grouped bar chart for ${label}. Tasks completed: ${totals.tasksCompleted}. Habit check-ins: ${totals.habitCompletions}. Events scheduled: ${totals.events}.`}
            onMouseLeave={() => setHover(null)}
          >
            <title>Activity over time — {label}</title>
            {/* Grid lines */}
            {Array.from({ length: yTicks + 1 }, (_, i) => {
              const val = tickStep * i;
              const y = padT + plotH - (val / niceMax) * plotH;
              return (
                <g key={i}>
                  <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--color-border)" strokeWidth={1} strokeDasharray={i === 0 ? undefined : "3 4"} />
                  <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize={10} fill="var(--color-fg-muted)">
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Bars */}
            {buckets.map((b, i) => {
              const gx = padL + i * groupW;
              const inner = SERIES.length * barW + (SERIES.length - 1) * 1.5;
              const startX = gx + (groupW - inner) / 2;
              return (
                <g
                  key={b.key}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  tabIndex={0}
                  role={undefined}
                  aria-label={`${b.label}: ${b.tasksCompleted} tasks completed, ${b.habitCompletions} habit check-ins, ${b.events} events`}
                  className="outline-none"
                >
                  {/* Hit area */}
                  <rect x={gx} y={padT} width={groupW} height={plotH} fill={hover === i ? "var(--color-glow-weak)" : "transparent"} />
                  {SERIES.map((s, si) => {
                    const v = b[s.key];
                    const h = v === 0 ? 0 : Math.max(2, (v / niceMax) * plotH);
                    const x = startX + si * (barW + 1.5);
                    const y = padT + plotH - h;
                    return (
                      <rect
                        key={s.key}
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx={Math.min(2, barW / 2)}
                        fill={s.color}
                        opacity={hover === null || hover === i ? 0.92 : 0.35}
                      />
                    );
                  })}
                  {i % labelEvery === 0 ? (
                    <text x={gx + groupW / 2} y={H - 10} textAnchor="middle" fontSize={10} fill="var(--color-fg-muted)">
                      {n > 20 ? b.label.split(" ")[0] : b.label.replace(/,.*$/, "")}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke="var(--color-border)" strokeWidth={1.5} />
          </svg>
          <figcaption className="mt-2 min-h-[20px] text-xs text-fg-muted" aria-live="polite">
            {hovered ? (
              <span>
                <span className="font-medium text-text">{hovered.label}</span> · {hovered.tasksCompleted} tasks completed ·{" "}
                {hovered.habitCompletions} habit check-ins · {hovered.events} events · {hovered.tasksCreated} tasks created
              </span>
            ) : totals.tasksCompleted + totals.habitCompletions + totals.events === 0 ? (
              "No recorded activity in this range yet. Completed tasks, logged habits and scheduled events will appear here."
            ) : (
              "Hover or focus a column to see its exact values. Use the table below for the full breakdown."
            )}
          </figcaption>
        </figure>

        <details className="mt-2 text-xs">
          <summary className="cursor-pointer font-medium text-secondary hover:text-emerald">View as table</summary>
          <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Activity per period for {label}</caption>
              <thead className="sticky top-0 bg-elevated text-fg-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Period</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Tasks completed</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Tasks created</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Habit check-ins</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Events</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {buckets.map((b) => (
                  <tr key={b.key}>
                    <th scope="row" className="px-3 py-1.5 font-normal text-secondary">{b.label}</th>
                    <td className="px-3 py-1.5 text-right tabular-nums text-text">{b.tasksCompleted}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-text">{b.tasksCreated}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-text">{b.habitCompletions}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-text">{b.events}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}

// ── Priority bars ────────────────────────────────────────────────────────────

function PriorityBars({ data }: { data: AnalyticsData["tasksByPriority"] }) {
  const max = Math.max(1, ...data.map((d) => d.open + d.completedInRange));
  const total = data.reduce((s, d) => s + d.open + d.completedInRange, 0);
  if (total === 0) {
    return (
      <p className="py-6 text-center text-sm text-fg-muted">
        No tasks yet. Priority breakdown will appear once you add tasks.
      </p>
    );
  }
  return (
    <div className="space-y-4" role="img" aria-label={data.map((d) => `${PRIORITY_META[d.priority].label}: ${d.open} open, ${d.completedInRange} completed in range`).join(". ")}>
      {data.map((d) => {
        const meta = PRIORITY_META[d.priority];
        const openPct = (d.open / max) * 100;
        const donePct = (d.completedInRange / max) * 100;
        return (
          <div key={d.priority}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-text">
                <span className="h-2 w-2 rounded-full" style={{ background: meta.hex }} aria-hidden="true" />
                {meta.label}
              </span>
              <span className="text-fg-muted">
                {d.open} open · {d.completedInRange} done in range
              </span>
            </div>
            <div className="flex h-3 w-full gap-1 overflow-hidden rounded-full bg-elevated/70">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${openPct}%`, background: meta.hex }}
                title={`${d.open} open`}
              />
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${donePct}%`, background: `${meta.hex}66` }}
                title={`${d.completedInRange} completed in range`}
              />
            </div>
          </div>
        );
      })}
      <p className="text-[11px] text-fg-muted">
        Solid segment = currently open tasks. Translucent segment = tasks completed during the selected range.
      </p>
    </div>
  );
}
