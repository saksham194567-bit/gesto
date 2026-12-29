import "server-only";
import { getDb } from "@/lib/server/db";
import { badRequest, notFound } from "@/lib/server/errors";
import { getPreferences } from "@/lib/server/auth/session";
import { newId } from "@/lib/server/auth/tokens";
import { todayKey } from "@/lib/domain/dates";
import {
  computeHabitStats,
  isHabitScheduled,
  parseHabitFrequency,
  serializeHabitFrequency,
  type HabitColor,
  type HabitFrequency,
} from "@/lib/domain/habits";
import type { Accent } from "@/lib/domain/constants";
import type { HabitDTO, HabitEntryDTO, HabitListResponse, HabitWithStats } from "@/lib/types";
import type { z } from "zod";
import type { habitCreateSchema, habitEntrySchema, habitUpdateSchema } from "@/lib/validation/schemas";

interface HabitRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  kind: "binary" | "quantitative";
  target_value: number;
  unit: string;
  step_value: number;
  frequency: string;
  archived_at: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface EntryRow {
  id: string;
  habit_id: string;
  user_id: string;
  date: string;
  value: number;
  created_at: number;
  updated_at: number;
}

function mapHabit(row: HabitRow): HabitDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color as Accent,
    kind: row.kind,
    targetValue: row.target_value,
    unit: row.unit,
    stepValue: row.step_value,
    frequency: parseHabitFrequency(row.frequency),
    archivedAt: row.archived_at,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntry(row: EntryRow): HabitEntryDTO {
  return { id: row.id, habitId: row.habit_id, date: row.date, value: row.value };
}

function normalizeFrequency(freq: HabitFrequency): HabitFrequency {
  if (freq.type === "weekly") {
    const days = [...new Set(freq.days)].sort((a, b) => a - b);
    return { type: "weekly", days };
  }
  if (freq.type === "flexible") return { type: "flexible", timesPerWeek: freq.timesPerWeek };
  return { type: "daily" };
}

function statsFor(habit: HabitDTO, entries: { date: string; value: number }[], today: string, weekStartsOn: 0 | 1) {
  return computeHabitStats(
    {
      id: habit.id,
      name: habit.name,
      kind: habit.kind,
      targetValue: habit.targetValue,
      stepValue: habit.stepValue,
      unit: habit.unit,
      frequency: habit.frequency,
      createdAt: habit.createdAt,
    },
    entries,
    today,
    weekStartsOn,
  );
}

export function listHabits(
  userId: string,
  opts: { from?: string; to?: string; includeArchived?: boolean; now?: number } = {},
): HabitListResponse {
  const prefs = getPreferences(userId);
  const today = todayKey(prefs.timezone, opts.now);
  const db = getDb();
  const rows = (
    opts.includeArchived
      ? db.prepare("SELECT * FROM habits WHERE user_id = ? ORDER BY archived_at IS NOT NULL, sort_order ASC, created_at ASC").all(userId)
      : db.prepare("SELECT * FROM habits WHERE user_id = ? AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC").all(userId)
  ) as HabitRow[];
  const allEntries = db
    .prepare("SELECT habit_id, date, value FROM habit_entries WHERE user_id = ? ORDER BY date ASC")
    .all(userId) as { habit_id: string; date: string; value: number }[];
  const entriesByHabit = new Map<string, { date: string; value: number }[]>();
  for (const e of allEntries) {
    const list = entriesByHabit.get(e.habit_id);
    if (list) list.push(e);
    else entriesByHabit.set(e.habit_id, [e]);
  }
  const habits: HabitWithStats[] = rows.map((row) => {
    const dto = mapHabit(row);
    const entries = entriesByHabit.get(dto.id) ?? [];
    const stats = statsFor(dto, entries, today, prefs.weekStartsOn);
    const ranged = entries
      .filter((e) => (!opts.from || e.date >= opts.from) && (!opts.to || e.date <= opts.to))
      .map((e) => ({ date: e.date, value: e.value }));
    return { ...dto, entries: toEntryDTOs(dto.id, ranged), stats };
  });
  return { habits, today };
}

function toEntryDTOs(habitId: string, entries: { date: string; value: number }[]): HabitEntryDTO[] {
  // Entries inside the display window don't need their DB ids on the client.
  return entries.map((e) => ({ id: `${habitId}:${e.date}`, habitId, date: e.date, value: e.value }));
}

export function getHabitWithStats(userId: string, habitId: string, now: number = Date.now()): HabitWithStats {
  const prefs = getPreferences(userId);
  const today = todayKey(prefs.timezone, now);
  const db = getDb();
  const row = db.prepare("SELECT * FROM habits WHERE id = ? AND user_id = ?").get(habitId, userId) as HabitRow | undefined;
  if (!row) throw notFound("Habit");
  const entries = db
    .prepare("SELECT date, value FROM habit_entries WHERE habit_id = ? AND user_id = ? ORDER BY date ASC")
    .all(habitId, userId) as { date: string; value: number }[];
  const dto = mapHabit(row);
  const stats = statsFor(dto, entries, today, prefs.weekStartsOn);
  const from = opts_from(today);
  return {
    ...dto,
    stats,
    entries: toEntryDTOs(dto.id, entries.filter((e) => e.date >= from).map((e) => ({ date: e.date, value: e.value }))),
  };
}

function opts_from(today: string): string {
  // 120 days back is plenty for the detail view history strip.
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 119));
  return dt.toISOString().slice(0, 10);
}

export function createHabit(
  userId: string,
  input: z.infer<typeof habitCreateSchema>,
  now: number = Date.now(),
): HabitWithStats {
  const db = getDb();
  const id = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM habits WHERE id = ?").get(id)) {
    throw badRequest("A habit with this identifier already exists. Refresh and try again.", undefined, "duplicate_id");
  }
  const kind = input.kind ?? "binary";
  const frequency = normalizeFrequency(input.frequency ?? { type: "daily" });
  const targetValue = kind === "binary" ? 1 : Math.max(0.0001, input.targetValue ?? 1);
  const unit = kind === "binary" ? "" : (input.unit ?? "").trim();
  const stepValue = kind === "binary" ? 1 : Math.max(0.0001, input.stepValue ?? 1);
  const maxOrder = (db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS m FROM habits WHERE user_id = ?").get(userId) as { m: number }).m;

  db.prepare(
    `INSERT INTO habits (id, user_id, name, description, icon, color, kind, target_value, unit, step_value, frequency, archived_at, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  ).run(
    id,
    userId,
    input.name,
    input.description ?? "",
    input.icon ?? "sparkles",
    (input.color ?? "emerald") as HabitColor,
    kind,
    targetValue,
    unit,
    stepValue,
    serializeHabitFrequency(frequency),
    maxOrder + 1,
    now,
    now,
  );
  return getHabitWithStats(userId, id, now);
}

export function updateHabit(
  userId: string,
  habitId: string,
  input: z.infer<typeof habitUpdateSchema>,
  now: number = Date.now(),
): HabitWithStats {
  const db = getDb();
  const row = db.prepare("SELECT * FROM habits WHERE id = ? AND user_id = ?").get(habitId, userId) as HabitRow | undefined;
  if (!row) throw notFound("Habit");

  const kind = input.kind ?? row.kind;
  let targetValue: number;
  let unit: string;
  let stepValue: number;
  if (kind === "binary") {
    targetValue = 1;
    unit = "";
    stepValue = 1;
  } else {
    targetValue = input.targetValue ?? (row.kind === "quantitative" ? row.target_value : 1);
    unit = (input.unit ?? (row.kind === "quantitative" ? row.unit : "")).trim();
    stepValue = input.stepValue ?? (row.kind === "quantitative" ? row.step_value : 1);
  }
  if (!(targetValue > 0)) throw badRequest("Target must be greater than 0.", { targetValue: "Enter a value greater than 0" });
  if (!(stepValue > 0)) throw badRequest("Step must be greater than 0.", { stepValue: "Enter a value greater than 0" });

  const frequency = input.frequency ? normalizeFrequency(input.frequency) : parseHabitFrequency(row.frequency);
  let archivedAt = row.archived_at;
  if (input.archived === true && archivedAt === null) archivedAt = now;
  if (input.archived === false) archivedAt = null;

  db.prepare(
    `UPDATE habits SET name = ?, description = ?, icon = ?, color = ?, kind = ?, target_value = ?, unit = ?, step_value = ?, frequency = ?, archived_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(
    input.name ?? row.name,
    input.description ?? row.description,
    input.icon ?? row.icon,
    input.color ?? row.color,
    kind,
    targetValue,
    unit,
    stepValue,
    serializeHabitFrequency(frequency),
    archivedAt,
    Math.max(now, row.updated_at + 1),
    habitId,
    userId,
  );
  return getHabitWithStats(userId, habitId, now);
}

export function deleteHabit(userId: string, habitId: string): void {
  const res = getDb().prepare("DELETE FROM habits WHERE id = ? AND user_id = ?").run(habitId, userId);
  if (res.changes === 0) throw notFound("Habit");
}

/**
 * Records or corrects a habit entry for a local date.
 * - `value` sets the absolute total for the day, `delta` increments it.
 * - Totals that reach zero delete the entry (no empty rows are kept).
 * - Future dates are rejected.
 */
export function recordHabitEntry(
  userId: string,
  habitId: string,
  input: z.infer<typeof habitEntrySchema>,
  now: number = Date.now(),
): HabitWithStats {
  const db = getDb();
  const prefs = getPreferences(userId);
  const today = todayKey(prefs.timezone, now);
  if (input.date > today) {
    throw badRequest("You can't log a habit for a future date.", { date: "Pick today or an earlier date" });
  }
  const run = db.transaction(() => {
    const row = db.prepare("SELECT * FROM habits WHERE id = ? AND user_id = ?").get(habitId, userId) as HabitRow | undefined;
    if (!row) throw notFound("Habit");
    if (row.archived_at !== null) {
      throw badRequest("This habit is archived. Restore it before logging entries.", undefined, "habit_archived");
    }
    const existing = db
      .prepare("SELECT * FROM habit_entries WHERE habit_id = ? AND user_id = ? AND date = ?")
      .get(habitId, userId, input.date) as EntryRow | undefined;
    const current = existing?.value ?? 0;
    let desired: number;
    if (row.kind === "binary") {
      if (input.value !== undefined) desired = input.value >= 1 ? 1 : 0;
      else desired = current + (input.delta ?? 0) >= 1 ? 1 : 0;
    } else {
      desired = input.value !== undefined ? input.value : current + (input.delta ?? 0);
      desired = Math.round(Math.max(0, desired) * 1000) / 1000;
    }
    if (desired <= 0) {
      db.prepare("DELETE FROM habit_entries WHERE habit_id = ? AND user_id = ? AND date = ?").run(habitId, userId, input.date);
    } else if (existing) {
      db.prepare("UPDATE habit_entries SET value = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(desired, now, existing.id, userId);
    } else {
      db.prepare(
        "INSERT INTO habit_entries (id, habit_id, user_id, date, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(newId(), habitId, userId, input.date, desired, now, now);
    }
  });
  run.immediate();
  return getHabitWithStats(userId, habitId, now);
}

/** Clears an entry for a date (used by "undo" / corrections). */
export function deleteHabitEntry(
  userId: string,
  habitId: string,
  date: string,
  now: number = Date.now(),
): HabitWithStats {
  const db = getDb();
  const habit = db.prepare("SELECT id FROM habits WHERE id = ? AND user_id = ?").get(habitId, userId);
  if (!habit) throw notFound("Habit");
  db.prepare("DELETE FROM habit_entries WHERE habit_id = ? AND user_id = ? AND date = ?").run(habitId, userId, date);
  return getHabitWithStats(userId, habitId, now);
}

/** Suggested starter habits (not created automatically; shown as quick-add options). */
export const STARTER_HABITS: {
  name: string;
  icon: string;
  color: HabitColor;
  kind: "binary" | "quantitative";
  targetValue: number;
  unit: string;
  stepValue: number;
  frequency: HabitFrequency;
  description: string;
}[] = [
  { name: "Workout", icon: "dumbbell", color: "emerald", kind: "quantitative", targetValue: 30, unit: "min", stepValue: 10, frequency: { type: "weekly", days: [1, 3, 5] }, description: "Move your body" },
  { name: "Water", icon: "droplets", color: "sky", kind: "quantitative", targetValue: 8, unit: "glasses", stepValue: 1, frequency: { type: "daily" }, description: "Stay hydrated" },
  { name: "Sleep", icon: "moon", color: "violet", kind: "quantitative", targetValue: 8, unit: "hours", stepValue: 0.5, frequency: { type: "daily" }, description: "Rest and recover" },
  { name: "Reading", icon: "book-open", color: "amber", kind: "quantitative", targetValue: 20, unit: "pages", stepValue: 5, frequency: { type: "daily" }, description: "Learn something new" },
];

export function isScheduledFor(freq: HabitFrequency, dateKey: string): boolean {
  return isHabitScheduled(freq, dateKey);
}
