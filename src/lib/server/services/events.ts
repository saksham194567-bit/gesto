import "server-only";
import { getDb } from "@/lib/server/db";
import { badRequest, conflict, notFound } from "@/lib/server/errors";
import { getPreferences } from "@/lib/server/auth/session";
import { newId } from "@/lib/server/auth/tokens";
import {
  addDaysKey,
  diffDaysKeys,
  getZonedParts,
  isDateKey,
  parseDateKey,
  safeTimeZone,
  startOfDayUtc,
  toDateKey,
  weekdayOfKey,
  zonedToUtc,
} from "@/lib/domain/dates";
import {
  expandEvent,
  generateOccurrenceDates,
  parseRecurrence,
  serializeRecurrence,
  sortOccurrences,
  type EventColor,
  type EventExceptionLike,
  type EventLike,
  type EventOccurrence,
  type RecurrenceRule,
} from "@/lib/domain/recurrence";
import type { EventMasterDTO } from "@/lib/types";
import type { z } from "zod";
import type { eventCreateSchema, eventUpdateSchema } from "@/lib/validation/schemas";

interface EventRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  location: string;
  color: EventColor;
  all_day: number;
  starts_at: number;
  ends_at: number;
  timezone: string;
  recurrence: string | null;
  created_at: number;
  updated_at: number;
}

interface ExceptionRow {
  id: string;
  event_id: string;
  user_id: string;
  occurrence_date: string;
  cancelled: number;
  title: string | null;
  description: string | null;
  location: string | null;
  color: EventColor | null;
  all_day: number | null;
  starts_at: number | null;
  ends_at: number | null;
  created_at: number;
  updated_at: number;
}

function rowToEventLike(row: EventRow): EventLike {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    location: row.location,
    color: row.color,
    allDay: row.all_day === 1,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    recurrence: row.recurrence,
  };
}

function rowToException(row: ExceptionRow): EventExceptionLike {
  return {
    eventId: row.event_id,
    occurrenceDate: row.occurrence_date,
    cancelled: row.cancelled === 1,
    title: row.title,
    description: row.description,
    location: row.location,
    color: row.color,
    allDay: row.all_day === null ? null : row.all_day === 1,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  };
}

function mapMaster(row: EventRow): EventMasterDTO {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    location: row.location,
    color: row.color,
    allDay: row.all_day === 1,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    recurrence: parseRecurrence(row.recurrence),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getEventRow(userId: string, id: string): EventRow | undefined {
  return getDb().prepare("SELECT * FROM events WHERE id = ? AND user_id = ?").get(id, userId) as EventRow | undefined;
}

function getExceptionRows(userId: string, eventId?: string): ExceptionRow[] {
  if (eventId) {
    return getDb().prepare("SELECT * FROM event_exceptions WHERE user_id = ? AND event_id = ?").all(userId, eventId) as ExceptionRow[];
  }
  return getDb().prepare("SELECT * FROM event_exceptions WHERE user_id = ?").all(userId) as ExceptionRow[];
}

// ── Normalisation ────────────────────────────────────────────────────────────

const MAX_ALL_DAY_SPAN_DAYS = 3660;

/** Normalises all-day boundaries to local midnight [start, end) in `tz`. */
export function normalizeEventTiming(
  allDay: boolean,
  startsAt: number,
  endsAt: number,
  tz: string,
): { startsAt: number; endsAt: number } {
  if (!allDay) {
    if (endsAt <= startsAt) {
      throw badRequest("End time must be after the start time.", { endsAt: "End must be after start" });
    }
    return { startsAt, endsAt };
  }
  const startKey = toDateKey(startsAt, tz);
  let spanDays = 1;
  if (endsAt > startsAt) {
    const lastKey = toDateKey(endsAt - 1, tz);
    spanDays = Math.max(1, diffDaysKeys(lastKey, startKey) + 1);
  }
  if (spanDays > MAX_ALL_DAY_SPAN_DAYS) {
    throw badRequest("All-day events can span at most 10 years.", { endsAt: "That range is too long" });
  }
  return {
    startsAt: startOfDayUtc(startKey, tz),
    endsAt: startOfDayUtc(addDaysKey(startKey, spanDays), tz),
  };
}

function normalizeRule(rule: RecurrenceRule | null | undefined, startKey: string): string | null {
  if (!rule) return null;
  const next: RecurrenceRule = { freq: rule.freq, interval: Math.min(99, Math.max(1, rule.interval || 1)) };
  if (rule.freq === "weekly") {
    const days = rule.byWeekday && rule.byWeekday.length > 0 ? [...new Set(rule.byWeekday)].sort((a, b) => a - b) : [weekdayOfKey(startKey)];
    next.byWeekday = days;
  }
  if (rule.until) {
    if (rule.until < startKey) {
      throw badRequest("The repeat end date can't be before the first occurrence.", { recurrence: "End date is before the event starts" });
    }
    next.until = rule.until;
  }
  if (rule.count) next.count = rule.count;
  return serializeRecurrence(next);
}

// ── Queries ──────────────────────────────────────────────────────────────────

/** Expands all events of a user overlapping [rangeStartMs, rangeEndMs). */
export function listOccurrences(userId: string, rangeStartMs: number, rangeEndMs: number): EventOccurrence[] {
  if (!Number.isFinite(rangeStartMs) || !Number.isFinite(rangeEndMs) || rangeEndMs <= rangeStartMs) {
    return [];
  }
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM events WHERE user_id = ? AND starts_at < ? ORDER BY starts_at ASC")
    .all(userId, rangeEndMs) as EventRow[];
  if (rows.length === 0) return [];
  const exceptions = getExceptionRows(userId).map(rowToException);
  const byEvent = new Map<string, EventExceptionLike[]>();
  for (const ex of exceptions) {
    const list = byEvent.get(ex.eventId);
    if (list) list.push(ex);
    else byEvent.set(ex.eventId, [ex]);
  }
  const out: EventOccurrence[] = [];
  for (const row of rows) {
    out.push(...expandEvent(rowToEventLike(row), byEvent.get(row.id) ?? [], rangeStartMs, rangeEndMs));
  }
  return sortOccurrences(out);
}

export function getEventMaster(userId: string, id: string): EventMasterDTO {
  const row = getEventRow(userId, id);
  if (!row) throw notFound("Event");
  return mapMaster(row);
}

/** Whether `dateKey` is an occurrence date of the series (ignoring exceptions). */
export function isOccurrenceDate(master: EventLike, dateKey: string): boolean {
  const rule = parseRecurrence(master.recurrence);
  if (!rule) return false;
  const tz = safeTimeZone(master.timezone);
  const startKey = toDateKey(master.startsAt, tz);
  if (dateKey < startKey) return false;
  for (const key of generateOccurrenceDates(rule, startKey, dateKey)) {
    if (key === dateKey) return true;
  }
  return false;
}

/** Base (non-overridden) timing of one occurrence of an event. */
export function occurrenceBaseTiming(
  master: EventLike,
  occurrenceDate: string,
): { startsAt: number; endsAt: number } | null {
  const tz = safeTimeZone(master.timezone);
  const startKey = toDateKey(master.startsAt, tz);
  const rule = parseRecurrence(master.recurrence);
  if (!rule) {
    return occurrenceDate === startKey ? { startsAt: master.startsAt, endsAt: master.endsAt } : null;
  }
  if (!isOccurrenceDate(master, occurrenceDate)) return null;
  const { year, month, day } = parseDateKey(occurrenceDate);
  if (master.allDay) {
    const span = Math.max(1, diffDaysKeys(toDateKey(master.endsAt, tz), startKey));
    return {
      startsAt: startOfDayUtc(occurrenceDate, tz),
      endsAt: startOfDayUtc(addDaysKey(occurrenceDate, span), tz),
    };
  }
  const startParts = getZonedParts(master.startsAt, tz);
  const startsAt = zonedToUtc(tz, year, month, day, startParts.hour, startParts.minute, startParts.second);
  return { startsAt, endsAt: startsAt + Math.max(0, master.endsAt - master.startsAt) };
}

// ── Mutations ────────────────────────────────────────────────────────────────

export function createEvent(
  userId: string,
  input: z.infer<typeof eventCreateSchema>,
  now: number = Date.now(),
): EventMasterDTO {
  const db = getDb();
  const id = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM events WHERE id = ?").get(id)) {
    throw conflict("An event with this identifier already exists.", "duplicate_id");
  }
  const tz = safeTimeZone(input.timezone ?? getPreferences(userId).timezone);
  const allDay = input.allDay ?? false;
  const timing = normalizeEventTiming(allDay, input.startsAt, input.endsAt, tz);
  const startKey = toDateKey(timing.startsAt, tz);
  const recurrence = normalizeRule(input.recurrence ?? null, startKey);

  db.prepare(
    `INSERT INTO events (id, user_id, title, description, location, color, all_day, starts_at, ends_at, timezone, recurrence, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    input.title,
    input.description ?? "",
    input.location ?? "",
    input.color ?? "emerald",
    allDay ? 1 : 0,
    timing.startsAt,
    timing.endsAt,
    tz,
    recurrence,
    now,
    now,
  );
  return getEventMaster(userId, id);
}

export interface UpdateEventResult {
  event: EventMasterDTO;
  mode: "master" | "occurrence";
  clearedExceptions: number;
}

function upsertException(
  userId: string,
  eventId: string,
  occurrenceDate: string,
  fields: {
    cancelled?: boolean;
    title?: string | null;
    description?: string | null;
    location?: string | null;
    color?: string | null;
    allDay?: boolean | null;
    startsAt?: number | null;
    endsAt?: number | null;
  },
  now: number,
): void {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM event_exceptions WHERE event_id = ? AND user_id = ? AND occurrence_date = ?")
    .get(eventId, userId, occurrenceDate) as ExceptionRow | undefined;
  const merged = {
    cancelled: fields.cancelled === undefined ? (existing?.cancelled ?? 0) : fields.cancelled ? 1 : 0,
    title: fields.title === undefined ? (existing?.title ?? null) : fields.title,
    description: fields.description === undefined ? (existing?.description ?? null) : fields.description,
    location: fields.location === undefined ? (existing?.location ?? null) : fields.location,
    color: fields.color === undefined ? (existing?.color ?? null) : fields.color,
    allDay: fields.allDay === undefined ? (existing?.all_day ?? null) : fields.allDay === null ? null : fields.allDay ? 1 : 0,
    startsAt: fields.startsAt === undefined ? (existing?.starts_at ?? null) : fields.startsAt,
    endsAt: fields.endsAt === undefined ? (existing?.ends_at ?? null) : fields.endsAt,
  };
  if (existing) {
    db.prepare(
      `UPDATE event_exceptions SET cancelled = ?, title = ?, description = ?, location = ?, color = ?, all_day = ?, starts_at = ?, ends_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      merged.cancelled,
      merged.title,
      merged.description,
      merged.location,
      merged.color,
      merged.allDay,
      merged.startsAt,
      merged.endsAt,
      now,
      existing.id,
      userId,
    );
  } else {
    db.prepare(
      `INSERT INTO event_exceptions (id, event_id, user_id, occurrence_date, cancelled, title, description, location, color, all_day, starts_at, ends_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId(),
      eventId,
      userId,
      occurrenceDate,
      merged.cancelled,
      merged.title,
      merged.description,
      merged.location,
      merged.color,
      merged.allDay,
      merged.startsAt,
      merged.endsAt,
      now,
      now,
    );
  }
}

export function updateEvent(
  userId: string,
  id: string,
  input: z.infer<typeof eventUpdateSchema>,
  now: number = Date.now(),
): UpdateEventResult {
  const db = getDb();
  const row = getEventRow(userId, id);
  if (!row) throw notFound("Event");
  const master = rowToEventLike(row);
  const rule = parseRecurrence(row.recurrence);
  const scope = input.scope ?? "all";

  // ── Single occurrence edit on a recurring event ────────────────────────────
  if (scope === "single" && rule) {
    const occurrenceDate = input.occurrenceDate;
    if (!occurrenceDate || !isDateKey(occurrenceDate)) {
      throw badRequest("Choose which occurrence to edit.", { occurrenceDate: "Occurrence date is required" });
    }
    if (!isOccurrenceDate(master, occurrenceDate)) {
      throw badRequest("That occurrence isn't part of this repeating event anymore.", {
        occurrenceDate: "Occurrence not found in this series",
      });
    }
    const existing = db
      .prepare("SELECT * FROM event_exceptions WHERE event_id = ? AND user_id = ? AND occurrence_date = ?")
      .get(id, userId, occurrenceDate) as ExceptionRow | undefined;
    if (existing?.cancelled) {
      throw badRequest("That occurrence was deleted. Edit the whole series instead.");
    }
    const base = occurrenceBaseTiming(master, occurrenceDate);
    if (!base) throw badRequest("That occurrence isn't part of this repeating event anymore.");
    const currentStart = existing?.starts_at ?? base.startsAt;
    const currentEnd = existing?.ends_at ?? base.endsAt;
    const currentAllDay = existing?.all_day === null || existing?.all_day === undefined ? master.allDay : existing.all_day === 1;

    let nextAllDay = currentAllDay;
    let nextStart = currentStart;
    let nextEnd = currentEnd;
    const timingChanged = input.startsAt !== undefined || input.endsAt !== undefined || input.allDay !== undefined;

    if (timingChanged) {
      nextAllDay = input.allDay ?? currentAllDay;
      const resultingEnd = input.endsAt ?? (input.startsAt !== undefined ? input.startsAt + (currentEnd - currentStart) : currentEnd);
      nextStart = input.startsAt ?? currentStart;
      nextEnd = resultingEnd;
      if (!nextAllDay && nextEnd <= nextStart) {
        throw badRequest("End time must be after the start time.", { endsAt: "End must be after start" });
      }
      const tz = safeTimeZone(row.timezone);
      const normalized = normalizeEventTimingWithZeroSpan(nextAllDay, nextStart, nextEnd, tz);
      nextStart = normalized.startsAt;
      nextEnd = normalized.endsAt;
    }

    upsertException(
      userId,
      id,
      occurrenceDate,
      {
        cancelled: false,
        title: input.title !== undefined ? input.title : undefined,
        description: input.description !== undefined ? input.description : undefined,
        location: input.location !== undefined ? input.location : undefined,
        color: input.color !== undefined ? input.color : undefined,
        allDay: timingChanged ? nextAllDay : undefined,
        startsAt: timingChanged ? nextStart : undefined,
        endsAt: timingChanged ? nextEnd : undefined,
      },
      now,
    );
    return { event: getEventMaster(userId, id), mode: "occurrence", clearedExceptions: 0 };
  }

  // ── Whole series / single non-recurring event ──────────────────────────────
  const tz = safeTimeZone(input.timezone ?? row.timezone);
  const allDay = input.allDay ?? master.allDay;
  const rawStart = input.startsAt ?? row.starts_at;
  const rawEnd = input.endsAt ?? (input.startsAt !== undefined ? input.startsAt + (row.ends_at - row.starts_at) : row.ends_at);
  const timingChanged = input.startsAt !== undefined || input.endsAt !== undefined || input.allDay !== undefined || input.timezone !== undefined;
  const timing = timingChanged
    ? normalizeEventTimingWithZeroSpan(allDay, rawStart, rawEnd, tz)
    : { startsAt: row.starts_at, endsAt: row.ends_at };

  const oldStartKey = toDateKey(row.starts_at, safeTimeZone(row.timezone));
  const newStartKey = toDateKey(timing.startsAt, tz);
  const nextRuleInput = input.recurrence === undefined ? rule : input.recurrence;
  const nextRecurrence = nextRuleInput ? normalizeRule(nextRuleInput, newStartKey) : null;

  // Per-occurrence edits are keyed by original occurrence dates. If the series
  // start date or its rule changes, those keys no longer line up, so we clear
  // them (and report how many) instead of silently misapplying them.
  let clearedExceptions = 0;
  const removedRecurrence = rule !== null && nextRecurrence === null;
  const seriesReshaped =
    rule !== null && !removedRecurrence && (oldStartKey !== newStartKey || nextRecurrence !== row.recurrence);

  const run = db.transaction(() => {
    db.prepare(
      `UPDATE events SET title = ?, description = ?, location = ?, color = ?, all_day = ?, starts_at = ?, ends_at = ?, timezone = ?, recurrence = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      input.title ?? row.title,
      input.description ?? row.description,
      input.location ?? row.location,
      input.color ?? row.color,
      allDay ? 1 : 0,
      timing.startsAt,
      timing.endsAt,
      tz,
      nextRecurrence,
      Math.max(now, row.updated_at + 1),
      id,
      userId,
    );
    if (seriesReshaped) {
      clearedExceptions = db.prepare("DELETE FROM event_exceptions WHERE event_id = ? AND user_id = ?").run(id, userId).changes;
    } else if (removedRecurrence) {
      clearedExceptions = db
        .prepare("DELETE FROM event_exceptions WHERE event_id = ? AND user_id = ? AND occurrence_date != ?")
        .run(id, userId, newStartKey).changes;
    }
  });
  run.immediate();
  return { event: getEventMaster(userId, id), mode: "master", clearedExceptions };
}

/** Like normalizeEventTiming but a zero-length all-day input means one day; timed stays strict. */
function normalizeEventTimingWithZeroSpan(allDay: boolean, startsAt: number, endsAt: number, tz: string) {
  if (allDay) return normalizeEventTiming(true, startsAt, Math.max(startsAt, endsAt), tz);
  return normalizeEventTiming(false, startsAt, endsAt, tz);
}

export function deleteEvent(
  userId: string,
  id: string,
  scope: "single" | "all",
  occurrenceDate: string | null,
  now: number = Date.now(),
): { mode: "master" | "occurrence" } {
  const db = getDb();
  const row = getEventRow(userId, id);
  if (!row) throw notFound("Event");
  const rule = parseRecurrence(row.recurrence);
  if (scope === "single" && rule) {
    if (!occurrenceDate || !isOccurrenceDate(rowToEventLike(row), occurrenceDate)) {
      throw badRequest("Choose which occurrence to delete.", { occurrenceDate: "Occurrence date is required" });
    }
    upsertException(
      userId,
      id,
      occurrenceDate,
      { cancelled: true, title: null, description: null, location: null, color: null, allDay: null, startsAt: null, endsAt: null },
      now,
    );
    return { mode: "occurrence" };
  }
  db.prepare("DELETE FROM events WHERE id = ? AND user_id = ?").run(id, userId);
  return { mode: "master" };
}

// ── Conflict detection (timed events only) ───────────────────────────────────

export function findEventConflicts(
  userId: string,
  candidate: { eventId: string; occurrenceDate: string; allDay: boolean; startsAt: number; endsAt: number },
  rangeStartMs: number,
  rangeEndMs: number,
): { eventId: string; occurrenceDate: string; title: string; startsAt: number; endsAt: number }[] {
  if (candidate.allDay || candidate.endsAt <= candidate.startsAt) return [];
  const occs = listOccurrences(userId, rangeStartMs, rangeEndMs);
  return occs
    .filter(
      (o) =>
        !o.allDay &&
        !(o.eventId === candidate.eventId && o.occurrenceDate === candidate.occurrenceDate) &&
        o.startsAt < candidate.endsAt &&
        o.endsAt > candidate.startsAt,
    )
    .map((o) => ({ eventId: o.eventId, occurrenceDate: o.occurrenceDate, title: o.title, startsAt: o.startsAt, endsAt: o.endsAt }));
}

export interface ConflictDTO {
  eventId: string;
  occurrenceDate: string;
  title: string;
  startsAt: number;
  endsAt: number;
}

/**
 * Conflicts for a freshly created/updated event. Without `occurrenceDate` the
 * first occurrence (as currently overridden) is checked; with it, that
 * specific occurrence of the series is checked.
 */
export function conflictsForEvent(userId: string, eventId: string, occurrenceDate?: string | null): ConflictDTO[] {
  const row = getEventRow(userId, eventId);
  if (!row) return [];
  const master = rowToEventLike(row);
  const rule = parseRecurrence(row.recurrence);
  const exceptions = getExceptionRows(userId, eventId).map(rowToException);
  let windowStart: number;
  let windowEnd: number;
  if (rule && occurrenceDate && isOccurrenceDate(master, occurrenceDate)) {
    const base = occurrenceBaseTiming(master, occurrenceDate);
    if (!base) return [];
    windowStart = base.startsAt;
    windowEnd = Math.max(base.endsAt, base.startsAt + 1);
  } else {
    windowStart = row.starts_at;
    windowEnd = Math.max(row.ends_at, row.starts_at + 1);
  }
  const mine = expandEvent(master, exceptions, windowStart, windowEnd);
  const out: ConflictDTO[] = [];
  for (const occ of mine) {
    if (occ.allDay) continue;
    const clashes = findEventConflicts(
      userId,
      {
        eventId,
        occurrenceDate: occ.occurrenceDate,
        allDay: occ.allDay,
        startsAt: occ.startsAt,
        endsAt: occ.endsAt,
      },
      occ.startsAt,
      occ.endsAt,
    );
    out.push(...clashes);
  }
  return out;
}

// ── Calendar activity (for month dots) ───────────────────────────────────────

export function getCalendarActivity(
  userId: string,
  fromKey: string,
  toKey: string,
): Record<string, { events: number; tasks: number }> {
  const tz = getPreferences(userId).timezone;
  const rangeStart = startOfDayUtc(fromKey, tz);
  const rangeEnd = startOfDayUtc(addDaysKey(toKey, 1), tz);
  const counts: Record<string, { events: number; tasks: number }> = {};
  const bump = (key: string, kind: "events" | "tasks") => {
    if (key < fromKey || key > toKey) return;
    const cur = counts[key] ?? { events: 0, tasks: 0 };
    cur[kind]++;
    counts[key] = cur;
  };
  for (const occ of listOccurrences(userId, rangeStart, rangeEnd)) {
    bump(occ.startDateKey, "events");
    // Multi-day all-day events also mark every day they cover (capped to 60 days).
    if (occ.allDay) {
      const endExclusiveKey = toDateKey(occ.endsAt, safeTimeZone(occ.timezone));
      let key = addDaysKey(occ.startDateKey, 1);
      let guard = 0;
      while (key < endExclusiveKey && guard++ < 60) {
        bump(key, "events");
        key = addDaysKey(key, 1);
      }
    }
  }
  const taskRows = getDb()
    .prepare("SELECT due_date, COUNT(*) AS n FROM tasks WHERE user_id = ? AND due_date IS NOT NULL AND due_date BETWEEN ? AND ? GROUP BY due_date")
    .all(userId, fromKey, toKey) as { due_date: string; n: number }[];
  for (const row of taskRows) {
    const cur = counts[row.due_date] ?? { events: 0, tasks: 0 };
    cur.tasks += row.n;
    counts[row.due_date] = cur;
  }
  return counts;
}
