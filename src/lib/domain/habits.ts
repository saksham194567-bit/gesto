/**
 * Habit domain logic: schedule interpretation + streak/summary statistics.
 * All statistics are derived from persisted entries; nothing is stored as a
 * pre-computed counter, so corrections always propagate.
 */
import { addDaysKey, startOfWeekKey, weekdayOfKey } from "./dates";

export type HabitFrequency =
  | { type: "daily" }
  | { type: "weekly"; days: number[] }
  | { type: "flexible"; timesPerWeek: number };

export const HABIT_ICONS = [
  "sparkles",
  "dumbbell",
  "droplets",
  "moon",
  "book-open",
  "brain",
  "heart-pulse",
  "footprints",
  "apple",
  "coffee",
  "sun",
  "leaf",
  "pen-line",
  "music",
  "bike",
  "flame",
] as const;
export type HabitIcon = (typeof HABIT_ICONS)[number];

export const HABIT_COLORS = ["emerald", "mint", "sky", "violet", "amber", "rose"] as const;
export type HabitColor = (typeof HABIT_COLORS)[number];

export function parseHabitFrequency(json: string | null | undefined): HabitFrequency {
  if (!json) return { type: "daily" };
  try {
    const raw = JSON.parse(json) as Partial<HabitFrequency> & { days?: unknown; timesPerWeek?: unknown };
    if (raw.type === "daily") return { type: "daily" };
    if (raw.type === "weekly") {
      const days = Array.isArray(raw.days)
        ? [...new Set(raw.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort(
            (a, b) => a - b,
          )
        : [];
      return days.length > 0 ? { type: "weekly", days } : { type: "daily" };
    }
    if (raw.type === "flexible") {
      const times = Math.floor(Number(raw.timesPerWeek));
      if (Number.isFinite(times) && times >= 1 && times <= 7) return { type: "flexible", timesPerWeek: times };
      return { type: "daily" };
    }
  } catch {
    /* fall through */
  }
  return { type: "daily" };
}

export function serializeHabitFrequency(freq: HabitFrequency): string {
  return JSON.stringify(freq);
}

export function describeHabitFrequency(freq: HabitFrequency): string {
  if (freq.type === "daily") return "Every day";
  if (freq.type === "weekly") {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const days = [...freq.days].sort((a, b) => a - b);
    if (days.length === 7) return "Every day";
    return days.map((d) => names[d]).join(", ");
  }
  return `${freq.timesPerWeek}× per week`;
}

export interface HabitLike {
  id: string;
  name: string;
  kind: "binary" | "quantitative";
  targetValue: number;
  stepValue: number;
  unit: string;
  frequency: HabitFrequency;
  createdAt: number;
}

export interface HabitEntryLike {
  date: string;
  value: number;
}

export function isHabitCompleteValue(habit: Pick<HabitLike, "targetValue">, value: number): boolean {
  const target = habit.targetValue > 0 ? habit.targetValue : 1;
  return value >= target - 1e-9;
}

/** Progress of a single day's value toward the habit target, clamped to [0, 1]. */
export function habitValueProgress(habit: Pick<HabitLike, "targetValue">, value: number): number {
  const target = habit.targetValue > 0 ? habit.targetValue : 1;
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(1, value / target);
}

/** Whether a habit is "due" on a given date. Flexible habits can be done any day. */
export function isHabitScheduled(freq: HabitFrequency, dateKey: string): boolean {
  if (freq.type === "weekly") return freq.days.includes(weekdayOfKey(dateKey));
  return true;
}

export interface HabitStats {
  todayValue: number;
  todayComplete: boolean;
  todayProgress: number;
  scheduledToday: boolean;
  /** Days (daily/weekly) or weeks (flexible) in a row at the target. */
  currentStreak: number;
  bestStreak: number;
  /** Current week progress toward the week's target. */
  weekCompletions: number;
  weekTarget: number;
  weekProgress: number;
  weekComplete: boolean;
  /** Completion rate over the trailing 30 days (flexible: trailing 28 days), 0..1. */
  recentRate: number;
  recentCompleted: number;
  recentExpected: number;
  totalCompletions: number;
}

const MAX_STREAK_SCAN = 800;

/**
 * Computes all habit statistics from the full entry history.
 * `entries` may contain future dates; they are ignored.
 */
export function computeHabitStats(
  habit: HabitLike,
  entries: HabitEntryLike[],
  todayKey: string,
  weekStartsOn: 0 | 1 = 1,
): HabitStats {
  const freq = habit.frequency;
  const valueByDate = new Map<string, number>();
  for (const e of entries) {
    if (e.date <= todayKey) valueByDate.set(e.date, Math.max(valueByDate.get(e.date) ?? 0, e.value));
  }
  const valueOn = (key: string) => valueByDate.get(key) ?? 0;
  const completeOn = (key: string) => isHabitCompleteValue(habit, valueOn(key));

  const todayValue = valueOn(todayKey);
  const todayComplete = completeOn(todayKey);
  const scheduledToday = isHabitScheduled(freq, todayKey);
  const todayProgress = habitValueProgress(habit, todayValue);

  // Earliest day that may contribute to streaks: the first recorded entry.
  // With no entries there is nothing to scan, so the floor is today.
  let floorKey = todayKey;
  for (const key of valueByDate.keys()) if (key < floorKey) floorKey = key;

  // Don't scan further back than MAX_STREAK_SCAN days for day-based stats.
  const scanFloor = addDaysKey(todayKey, -MAX_STREAK_SCAN);
  if (floorKey < scanFloor) floorKey = scanFloor;

  let totalCompletions = 0;

  if (freq.type !== "flexible") {
    const scheduled = (key: string) => isHabitScheduled(freq, key);

    // Current streak.
    let currentStreak = 0;
    let cursor = todayKey;
    if (scheduled(todayKey) && !todayComplete) cursor = addDaysKey(todayKey, -1);
    for (let i = 0; i < MAX_STREAK_SCAN + 7; i++) {
      if (cursor < floorKey) break;
      if (!scheduled(cursor)) {
        cursor = addDaysKey(cursor, -1);
        continue;
      }
      if (completeOn(cursor)) {
        currentStreak++;
        cursor = addDaysKey(cursor, -1);
      } else {
        break;
      }
    }

    // Best streak + total completions over the whole history.
    let bestStreak = 0;
    let run = 0;
    for (let key = floorKey; key <= todayKey; key = addDaysKey(key, 1)) {
      if (!scheduled(key)) continue;
      if (completeOn(key)) {
        totalCompletions++;
        run++;
        if (run > bestStreak) bestStreak = run;
      } else {
        run = 0;
      }
    }
    if (currentStreak > bestStreak) bestStreak = currentStreak;

    // Trailing 30 days (inclusive of today).
    let recentCompleted = 0;
    let recentExpected = 0;
    for (let i = 0; i < 30; i++) {
      const key = addDaysKey(todayKey, -i);
      if (!scheduled(key)) continue;
      recentExpected++;
      if (completeOn(key)) recentCompleted++;
    }

    // Current week.
    const weekStart = startOfWeekKey(todayKey, weekStartsOn);
    let weekTarget = 0;
    let weekCompletions = 0;
    for (let i = 0; i < 7; i++) {
      const key = addDaysKey(weekStart, i);
      if (!scheduled(key)) continue;
      weekTarget++;
      if (key <= todayKey && completeOn(key)) weekCompletions++;
    }

    return {
      todayValue,
      todayComplete,
      todayProgress,
      scheduledToday,
      currentStreak,
      bestStreak,
      weekCompletions,
      weekTarget,
      weekProgress: weekTarget > 0 ? Math.min(1, weekCompletions / weekTarget) : 0,
      weekComplete: weekTarget > 0 && weekCompletions >= weekTarget,
      recentRate: recentExpected > 0 ? recentCompleted / recentExpected : 0,
      recentCompleted,
      recentExpected,
      totalCompletions,
    };
  }

  // ── Flexible habit: N completions per week ─────────────────────────────
  const perWeek = freq.timesPerWeek;
  const weekCompletionsOf = (weekStart: string, capAtKey: string | null): number => {
    let n = 0;
    for (let i = 0; i < 7; i++) {
      const key = addDaysKey(weekStart, i);
      if (capAtKey && key > capAtKey) break;
      if (completeOn(key)) n++;
    }
    return n;
  };

  for (const [key, value] of valueByDate) {
    if (isHabitCompleteValue(habit, value)) {
      totalCompletions++;
      void key;
    }
  }

  const thisWeekStart = startOfWeekKey(todayKey, weekStartsOn);
  const weekCompletions = weekCompletionsOf(thisWeekStart, todayKey);
  const weekComplete = weekCompletions >= perWeek;

  // Current streak in weeks. An in-progress week that hasn't hit the target yet
  // does not break the streak; it simply doesn't count yet.
  let currentStreak = 0;
  let weekCursor = thisWeekStart;
  if (!weekComplete) weekCursor = addDaysKey(thisWeekStart, -7);
  for (let i = 0; i < 260; i++) {
    if (weekCursor < floorKey && addDaysKey(weekCursor, 6) < floorKey) break;
    if (weekCompletionsOf(weekCursor, null) >= perWeek) {
      currentStreak++;
      weekCursor = addDaysKey(weekCursor, -7);
    } else {
      break;
    }
  }

  // Best streak in weeks.
  let bestStreak = 0;
  let run = 0;
  let w = startOfWeekKey(floorKey, weekStartsOn);
  for (let i = 0; i < 260 && w <= thisWeekStart; i++, w = addDaysKey(w, 7)) {
    const isCurrent = w === thisWeekStart;
    const done = weekCompletionsOf(w, isCurrent ? todayKey : null);
    if (done >= perWeek) {
      run++;
      if (run > bestStreak) bestStreak = run;
    } else if (!isCurrent) {
      run = 0;
    }
  }
  if (currentStreak > bestStreak) bestStreak = currentStreak;

  // Trailing 28 days: completed days vs. 4 × weekly target.
  let recentCompleted = 0;
  for (let i = 0; i < 28; i++) {
    if (completeOn(addDaysKey(todayKey, -i))) recentCompleted++;
  }
  const recentExpected = 4 * perWeek;

  return {
    todayValue,
    todayComplete,
    todayProgress,
    scheduledToday,
    currentStreak,
    bestStreak,
    weekCompletions,
    weekTarget: perWeek,
    weekProgress: Math.min(1, weekCompletions / perWeek),
    weekComplete,
    recentRate: Math.min(1, recentCompleted / recentExpected),
    recentCompleted,
    recentExpected,
    totalCompletions,
  };
}

