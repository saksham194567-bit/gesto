import "server-only";
import { getDb } from "@/lib/server/db";
import { getPreferences } from "@/lib/server/auth/session";
import {
  addDaysKey,
  dateKeyFromParts,
  daysInMonth,
  diffDaysKeys,
  formatDateKey,
  getZonedParts,
  parseDateKey,
  startOfDayUtc,
  toDateKey,
  todayKey,
} from "@/lib/domain/dates";
import { PRIORITIES, PRIORITY_META, type Accent, type Priority, type TaskStatus } from "@/lib/domain/constants";
import {
  computeHabitStats,
  isHabitCompleteValue,
  isHabitScheduled,
  parseHabitFrequency,
} from "@/lib/domain/habits";
import { computeGoalProgress, type GoalMode, type GoalStatus } from "@/lib/domain/goals";
import { listOccurrences } from "@/lib/server/services/events";
import type { ActivityBucket, AnalyticsData, HabitAnalytics } from "@/lib/types";

export type AnalyticsRangeKey = "7d" | "30d" | "90d" | "12m";

interface RangeDef {
  key: AnalyticsRangeKey;
  from: string;
  to: string;
  bucket: "day" | "month";
  label: string;
}

function monthStartKey(year: number, month: number): string {
  return dateKeyFromParts(year, month, 1);
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

export function resolveRange(rangeKey: AnalyticsRangeKey, today: string): RangeDef {
  const { year, month } = parseDateKey(today);
  switch (rangeKey) {
    case "7d":
      return { key: rangeKey, from: addDaysKey(today, -6), to: today, bucket: "day", label: "Last 7 days" };
    case "90d":
      return { key: rangeKey, from: addDaysKey(today, -89), to: today, bucket: "day", label: "Last 90 days" };
    case "12m": {
      const start = shiftMonth(year, month, -11);
      return { key: rangeKey, from: monthStartKey(start.year, start.month), to: today, bucket: "month", label: "Last 12 months" };
    }
    case "30d":
    default:
      return { key: "30d", from: addDaysKey(today, -29), to: today, bucket: "day", label: "Last 30 days" };
  }
}

function buildBucketDefs(range: RangeDef): { key: string; label: string; from: string; to: string }[] {
  const out: { key: string; label: string; from: string; to: string }[] = [];
  if (range.bucket === "day") {
    const days = diffDaysKeys(range.to, range.from);
    for (let i = 0; i <= days; i++) {
      const key = addDaysKey(range.from, i);
      out.push({ key, label: formatDateKey(key, "us", { omitYear: true }), from: key, to: key });
    }
    return out;
  }
  const start = parseDateKey(range.from);
  for (let i = 0; i < 12; i++) {
    const { year, month } = shiftMonth(start.year, start.month, i);
    const first = monthStartKey(year, month);
    const last = dateKeyFromParts(year, month, daysInMonth(year, month));
    if (first > range.to) break;
    out.push({
      key: `${year}-${String(month).padStart(2, "0")}`,
      label: formatDateKey(first, "us", { omitYear: false }).replace(/ \d+,/, ""),
      from: first,
      to: last < range.to ? last : range.to,
    });
  }
  return out;
}

export function getAnalytics(
  userId: string,
  rangeKey: AnalyticsRangeKey = "30d",
  now: number = Date.now(),
): AnalyticsData {
  const db = getDb();
  const prefs = getPreferences(userId);
  const tz = prefs.timezone;
  const today = todayKey(tz, now);
  const range = resolveRange(rangeKey, today);
  const bucketDefs = buildBucketDefs(range);
  const rangeStartMs = startOfDayUtc(range.from, tz);
  const rangeEndMs = startOfDayUtc(addDaysKey(range.to, 1), tz);

  const bucketIndexForDay = (dayKey: string): number => {
    for (let i = 0; i < bucketDefs.length; i++) {
      if (dayKey >= bucketDefs[i].from && dayKey <= bucketDefs[i].to) return i;
    }
    return -1;
  };

  const buckets: ActivityBucket[] = bucketDefs.map((b) => ({
    key: b.key,
    label: b.label,
    from: b.from,
    to: b.to,
    tasksCompleted: 0,
    tasksCreated: 0,
    habitCompletions: 0,
    events: 0,
  }));

  // ── Tasks ──────────────────────────────────────────────────────────────────
  const taskRows = db
    .prepare("SELECT id, title, status, priority, due_date, due_time, completed_at, created_at, goal_id FROM tasks WHERE user_id = ?")
    .all(userId) as {
    id: string;
    title: string;
    status: TaskStatus;
    priority: Priority;
    due_date: string | null;
    due_time: string | null;
    completed_at: number | null;
    created_at: number;
    goal_id: string | null;
  }[];

  let tasksCompleted = 0;
  let tasksCreated = 0;
  let openTasks = 0;
  let overdueTasks = 0;
  const byPriority: Record<Priority, { open: number; completedInRange: number }> = {
    low: { open: 0, completedInRange: 0 },
    medium: { open: 0, completedInRange: 0 },
    high: { open: 0, completedInRange: 0 },
    urgent: { open: 0, completedInRange: 0 },
  };
  for (const t of taskRows) {
    if (t.status !== "done") {
      openTasks++;
      byPriority[t.priority].open++;
      if (t.due_date && t.due_date < today) overdueTasks++;
    }
    if (t.completed_at !== null) {
      const key = toDateKey(t.completed_at, tz);
      const idx = bucketIndexForDay(key);
      if (idx >= 0) {
        tasksCompleted++;
        buckets[idx].tasksCompleted++;
        byPriority[t.priority].completedInRange++;
      }
    }
    const createdKey = toDateKey(t.created_at, tz);
    const createdIdx = bucketIndexForDay(createdKey);
    if (createdIdx >= 0) {
      tasksCreated++;
      buckets[createdIdx].tasksCreated++;
    }
  }

  // ── Calendar events ────────────────────────────────────────────────────────
  const occurrences = listOccurrences(userId, rangeStartMs, rangeEndMs);
  let scheduledMs = 0;
  for (const occ of occurrences) {
    const idx = bucketIndexForDay(occ.startDateKey);
    if (idx >= 0) buckets[idx].events++;
    if (!occ.allDay) {
      const overlap = Math.min(occ.endsAt, rangeEndMs) - Math.max(occ.startsAt, rangeStartMs);
      if (overlap > 0) scheduledMs += overlap;
    }
  }

  // ── Habits ─────────────────────────────────────────────────────────────────
  const habitRows = db
    .prepare("SELECT * FROM habits WHERE user_id = ? ORDER BY archived_at IS NOT NULL, sort_order ASC, created_at ASC")
    .all(userId) as {
    id: string;
    name: string;
    color: string;
    kind: "binary" | "quantitative";
    target_value: number;
    unit: string;
    step_value: number;
    frequency: string;
    archived_at: number | null;
    created_at: number;
  }[];
  const entryRows = db
    .prepare("SELECT habit_id, date, value FROM habit_entries WHERE user_id = ? AND date >= ? AND date <= ?")
    .all(userId, range.from, range.to) as { habit_id: string; date: string; value: number }[];
  const entriesByHabit = new Map<string, { date: string; value: number }[]>();
  for (const e of entryRows) {
    const list = entriesByHabit.get(e.habit_id);
    if (list) list.push({ date: e.date, value: e.value });
    else entriesByHabit.set(e.habit_id, [{ date: e.date, value: e.value }]);
  }

  const rangeDays = diffDaysKeys(range.to, range.from) + 1;
  const weeksInRange = Math.max(1, Math.ceil(rangeDays / 7));
  const habits: HabitAnalytics[] = [];
  let habitRateNum = 0;
  let habitRateDen = 0;

  for (const h of habitRows) {
    const frequency = parseHabitFrequency(h.frequency);
    const entries = entriesByHabit.get(h.id) ?? [];
    const completeByDay = new Map<string, boolean>();
    for (const e of entries) completeByDay.set(e.date, isHabitCompleteValue({ targetValue: h.target_value }, e.value));

    const series = bucketDefs.map((b) => {
      let count = 0;
      for (const [date, done] of completeByDay) {
        if (done && date >= b.from && date <= b.to) count++;
      }
      return { key: b.key, value: count };
    });
    for (let i = 0; i < bucketDefs.length; i++) buckets[i].habitCompletions += series[i].value;

    let completions = 0;
    let expected = 0;
    if (frequency.type === "flexible") {
      expected = weeksInRange * frequency.timesPerWeek;
      for (const [, done] of completeByDay) if (done) completions++;
      completions = Math.min(completions, expected);
    } else {
      for (let i = 0; i < rangeDays; i++) {
        const key = addDaysKey(range.from, i);
        if (!isHabitScheduled(frequency, key)) continue;
        expected++;
        if (completeByDay.get(key)) completions++;
      }
    }
    const rate = expected > 0 ? Math.min(1, completions / expected) : 0;

    const stats = computeHabitStats(
      {
        id: h.id,
        name: h.name,
        kind: h.kind,
        targetValue: h.target_value,
        stepValue: h.step_value,
        unit: h.unit,
        frequency,
        createdAt: h.created_at,
      },
      entries,
      today,
      prefs.weekStartsOn,
    );

    habits.push({
      id: h.id,
      name: h.name,
      color: h.color as Accent,
      kind: h.kind,
      unit: h.unit,
      targetValue: h.target_value,
      frequency,
      completions,
      expected,
      rate,
      currentStreak: stats.currentStreak,
      bestStreak: stats.bestStreak,
      series,
      archived: h.archived_at !== null,
    });
    if (h.archived_at === null) {
      habitRateNum += completions;
      habitRateDen += expected;
    }
  }

  // ── Goals ──────────────────────────────────────────────────────────────────
  const goalRows = db
    .prepare("SELECT * FROM goals WHERE user_id = ? ORDER BY updated_at DESC")
    .all(userId) as {
    id: string;
    title: string;
    category: string;
    status: GoalStatus;
    progress_mode: GoalMode;
    target_value: number | null;
    current_value: number;
    target_date: string | null;
  }[];
  const milestoneRows = db
    .prepare("SELECT goal_id, completed_at FROM milestones WHERE user_id = ?")
    .all(userId) as { goal_id: string; completed_at: number | null }[];
  const msByGoal = new Map<string, { completedAt: number | null }[]>();
  for (const m of milestoneRows) {
    const list = msByGoal.get(m.goal_id);
    if (list) list.push({ completedAt: m.completed_at });
    else msByGoal.set(m.goal_id, [{ completedAt: m.completed_at }]);
  }

  const activePercents: number[] = [];
  let activeGoals = 0;
  let completedGoals = 0;
  const goals: AnalyticsData["goals"] = [];
  for (const g of goalRows) {
    const progress = computeGoalProgress(
      { progressMode: g.progress_mode, targetValue: g.target_value, currentValue: g.current_value },
      msByGoal.get(g.id) ?? [],
    );
    if (g.status === "active") {
      activeGoals++;
      activePercents.push(progress.percent);
    } else if (g.status === "completed") {
      completedGoals++;
    }
    if (g.status !== "archived") {
      goals.push({
        id: g.id,
        title: g.title,
        category: g.category,
        status: g.status,
        percent: progress.percent,
        targetDate: g.target_date,
        progressMode: g.progress_mode,
      });
    }
  }
  const activeHabits = habitRows.filter((h) => h.archived_at === null);

  // ── Upcoming deadlines (next 14 days) ──────────────────────────────────────
  const horizonEnd = addDaysKey(today, 14);
  const deadlines: AnalyticsData["upcomingDeadlines"] = [];
  for (const t of taskRows) {
    if (t.status !== "done" && t.due_date && t.due_date >= today && t.due_date <= horizonEnd) {
      deadlines.push({
        kind: "task",
        id: t.id,
        title: t.title,
        date: t.due_date,
        time: t.due_time,
        meta: `${PRIORITY_META[t.priority].label} priority`,
        href: "/tasks",
      });
    }
  }
  const goalTitleById = new Map(goalRows.map((g) => [g.id, g.title]));
  for (const m of db
    .prepare("SELECT id, goal_id, title, due_date FROM milestones WHERE user_id = ? AND completed_at IS NULL AND due_date IS NOT NULL AND due_date >= ? AND due_date <= ?")
    .all(userId, today, horizonEnd) as { id: string; goal_id: string; title: string; due_date: string }[]) {
    deadlines.push({
      kind: "milestone",
      id: m.id,
      title: m.title,
      date: m.due_date,
      time: null,
      meta: `Milestone · ${goalTitleById.get(m.goal_id) ?? "Goal"}`,
      href: "/goals",
    });
  }
  for (const g of goalRows) {
    if (g.status === "active" && g.target_date && g.target_date >= today && g.target_date <= horizonEnd) {
      deadlines.push({
        kind: "goal",
        id: g.id,
        title: g.title,
        date: g.target_date,
        time: null,
        meta: "Goal target date",
        href: "/goals",
      });
    }
  }
  const horizonStartMs = startOfDayUtc(today, tz);
  const horizonEndMs = startOfDayUtc(addDaysKey(horizonEnd, 1), tz);
  for (const occ of listOccurrences(userId, horizonStartMs, horizonEndMs)) {
    if (occ.startsAt < horizonStartMs || occ.startsAt >= horizonEndMs) continue;
    const p = getZonedParts(occ.startsAt, tz);
    const time = occ.allDay ? null : `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
    deadlines.push({
      kind: "event",
      id: `${occ.eventId}:${occ.occurrenceDate}`,
      title: occ.title,
      date: toDateKey(occ.startsAt, tz),
      time,
      meta: occ.allDay ? "All-day event" : "Event",
      href: "/calendar",
    });
  }
  const kindOrder: Record<string, number> = { task: 0, milestone: 1, goal: 2, event: 3 };
  deadlines.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ta = a.time ?? "";
    const tb = b.time ?? "";
    if (ta !== tb) return ta < tb ? -1 : 1;
    return kindOrder[a.kind] - kindOrder[b.kind];
  });

  const definitions: AnalyticsData["definitions"] = [
    { key: "tasksCompleted", label: "Tasks completed", formula: "Tasks whose completion timestamp falls inside the selected range." },
    {
      key: "habitRate",
      label: "Habit completion rate",
      formula: "Completed habit days ÷ scheduled habit days in the range. Weekly-target habits: completions ÷ (weekly target × weeks in range), capped at 100%.",
    },
    { key: "overdueShare", label: "Overdue share", formula: "Open tasks past their due date ÷ all open tasks (shown as “—‌” when there are no open tasks)." },
    { key: "goalProgress", label: "Goal progress", formula: "Milestone goals: completed milestones ÷ total milestones. Measurable goals: current value ÷ target value. Both capped at 100%." },
    { key: "activity", label: "Activity", formula: "Tasks completed + habit completions + calendar events started, per day (or per month for 1 year)." },
    { key: "scheduledTime", label: "Scheduled time", formula: "Total hours of timed calendar events overlapping the selected range." },
  ];

  return {
    range: { key: range.key, from: range.from, to: range.to, label: range.label, bucket: range.bucket },
    summary: {
      tasksCompleted,
      tasksCreated,
      openTasks,
      overdueTasks,
      overdueRate: openTasks > 0 ? overdueTasks / openTasks : null,
      habitRate: activeHabits.length > 0 && habitRateDen > 0 ? habitRateNum / habitRateDen : null,
      goalAvgProgress: activePercents.length > 0 ? Math.round(activePercents.reduce((a, b) => a + b, 0) / activePercents.length) : null,
      activeGoals,
      completedGoals,
      eventsInRange: occurrences.length,
      scheduledMinutes: Math.round(scheduledMs / 60000),
    },
    buckets,
    tasksByPriority: PRIORITIES.map((p) => ({ priority: p, open: byPriority[p].open, completedInRange: byPriority[p].completedInRange })),
    habits,
    goals,
    upcomingDeadlines: deadlines.slice(0, 12),
    definitions,
  };
}
