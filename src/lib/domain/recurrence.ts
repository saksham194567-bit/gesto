/**
 * Calendar recurrence engine.
 *
 * Occurrences of recurring events are *virtual*: they are expanded on read
 * from the master event + its recurrence rule. This guarantees that listing
 * events never duplicates rows. Single-occurrence edits/deletions are stored
 * as exceptions keyed by (event, original occurrence date).
 */
import {
  addDaysKey,
  dateKeyFromParts,
  daysInMonth,
  diffDaysKeys,
  getZonedParts,
  parseDateKey,
  safeTimeZone,
  startOfDayUtc,
  startOfWeekKey,
  toDateKey,
  weekdayOfKey,
  zonedToUtc,
} from "./dates";

export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number; // 1..99
  byWeekday?: number[]; // weekly only, 0 = Sunday … 6 = Saturday
  until?: string; // inclusive last date key in the event's timezone
  count?: number; // max number of occurrences
}

export const RECURRENCE_FREQS: RecurrenceFreq[] = ["daily", "weekly", "monthly", "yearly"];

export function parseRecurrence(json: string | null | undefined): RecurrenceRule | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as Partial<RecurrenceRule>;
    if (!raw || typeof raw !== "object") return null;
    if (!RECURRENCE_FREQS.includes(raw.freq as RecurrenceFreq)) return null;
    const interval = Math.min(99, Math.max(1, Math.floor(Number(raw.interval) || 1)));
    const rule: RecurrenceRule = { freq: raw.freq as RecurrenceFreq, interval };
    if (rule.freq === "weekly") {
      const days = Array.isArray(raw.byWeekday)
        ? [...new Set(raw.byWeekday.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(
            (a, b) => a - b,
          )
        : [];
      if (days.length > 0) rule.byWeekday = days;
    }
    if (typeof raw.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.until)) rule.until = raw.until;
    if (Number.isFinite(raw.count) && (raw.count as number) > 0) {
      rule.count = Math.min(1000, Math.floor(raw.count as number));
    }
    return rule;
  } catch {
    return null;
  }
}

export function serializeRecurrence(rule: RecurrenceRule): string {
  return JSON.stringify(rule);
}

export function describeRecurrence(rule: RecurrenceRule | null): string {
  if (!rule) return "Does not repeat";
  const every = rule.interval === 1 ? "" : `every ${rule.interval} `;
  let base: string;
  switch (rule.freq) {
    case "daily":
      base = rule.interval === 1 ? "Daily" : `Every ${rule.interval} days`;
      break;
    case "weekly": {
      const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const days =
        rule.byWeekday && rule.byWeekday.length > 0
          ? rule.byWeekday.map((d) => names[d]).join(", ")
          : "weekly";
      base = rule.interval === 1 ? `Weekly on ${days}` : `Every ${rule.interval} weeks on ${days}`;
      break;
    }
    case "monthly":
      base = rule.interval === 1 ? "Monthly" : `Every ${rule.interval} months`;
      break;
    case "yearly":
      base = rule.interval === 1 ? "Yearly" : `Every ${rule.interval} years`;
      break;
    default:
      base = every + String(rule.freq);
  }
  const extras: string[] = [];
  if (rule.until) extras.push(`until ${rule.until}`);
  if (rule.count) extras.push(`${rule.count} times`);
  return extras.length ? `${base}, ${extras.join(", ")}` : base;
}

const MAX_ITERATIONS = 20_000;

/**
 * Yields occurrence start date keys ('YYYY-MM-DD', in the event timezone)
 * in chronological order, starting at `startKey` (inclusive).
 * Stops after `limitKey` (inclusive), or when `count`/`until` is reached.
 */
export function* generateOccurrenceDates(
  rule: RecurrenceRule,
  startKey: string,
  limitKey: string,
): Generator<string> {
  const interval = Math.min(99, Math.max(1, Math.floor(rule.interval || 1)));
  let emitted = 0;
  let iterations = 0;
  const accept = (key: string): "emit" | "stop" => {
    if (rule.until && key > rule.until) return "stop";
    if (rule.count && emitted >= rule.count) return "stop";
    if (key > limitKey) return "stop";
    if (rule.until && rule.until < limitKey && key > rule.until) return "stop";
    return "emit";
  };

  if (rule.freq === "daily") {
    let k = 0;
    while (iterations++ < MAX_ITERATIONS) {
      const key = addDaysKey(startKey, k * interval);
      const verdict = accept(key);
      if (verdict === "stop") return;
      emitted++;
      yield key;
      k++;
    }
    return;
  }

  if (rule.freq === "weekly") {
    const weekStart = startOfWeekKey(startKey, 0);
    const days =
      rule.byWeekday && rule.byWeekday.length > 0
        ? rule.byWeekday
        : [weekdayOfKey(startKey)];
    let week = 0;
    while (iterations++ < MAX_ITERATIONS) {
      const anchor = addDaysKey(weekStart, week * interval * 7);
      if (anchor > limitKey) return;
      for (const day of days) {
        const key = addDaysKey(anchor, day);
        if (key < startKey) continue;
        const verdict = accept(key);
        if (verdict === "stop") return;
        emitted++;
        yield key;
      }
      week++;
    }
    return;
  }

  if (rule.freq === "monthly") {
    const { year, month, day } = parseDateKey(startKey);
    let k = 0;
    while (iterations++ < MAX_ITERATIONS) {
      const totalMonths = year * 12 + (month - 1) + k * interval;
      const y = Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      if (dateKeyFromParts(y, m, 1) > limitKey) return;
      // Months shorter than the start day clamp to their last day (e.g. Jan 31 → Feb 28).
      const key = dateKeyFromParts(y, m, Math.min(day, daysInMonth(y, m)));
      const verdict = accept(key);
      if (verdict === "stop") return;
      emitted++;
      yield key;
      k++;
    }
    return;
  }

  // yearly
  const { year, month, day } = parseDateKey(startKey);
  let k = 0;
  while (iterations++ < MAX_ITERATIONS) {
    const y = year + k * interval;
    if (dateKeyFromParts(y, month, 1) > limitKey) return;
    // Feb 29 clamps to Feb 28 in non-leap years, mirroring monthly clamping.
    const key = dateKeyFromParts(y, month, Math.min(day, daysInMonth(y, month)));
    const verdict = accept(key);
    if (verdict === "stop") return;
    emitted++;
    yield key;
    k++;
  }
}

export type EventColor = "emerald" | "mint" | "sky" | "violet" | "amber" | "rose";
export const EVENT_COLORS: EventColor[] = ["emerald", "mint", "sky", "violet", "amber", "rose"];

export interface EventLike {
  id: string;
  title: string;
  description: string;
  location: string;
  color: EventColor;
  allDay: boolean;
  startsAt: number;
  endsAt: number;
  timezone: string;
  recurrence: string | null;
}

export interface EventExceptionLike {
  eventId: string;
  occurrenceDate: string;
  cancelled: boolean;
  title: string | null;
  description: string | null;
  location: string | null;
  color: EventColor | null;
  allDay: boolean | null;
  startsAt: number | null;
  endsAt: number | null;
}

export interface EventOccurrence {
  eventId: string;
  /** Original start date key of this occurrence in the event's timezone. Stable identity. */
  occurrenceDate: string;
  title: string;
  description: string;
  location: string;
  color: EventColor;
  allDay: boolean;
  startsAt: number;
  endsAt: number;
  timezone: string;
  recurrence: RecurrenceRule | null;
  isRecurring: boolean;
  isException: boolean;
  /** Date key (event tz) on which this occurrence currently starts. */
  startDateKey: string;
}

/**
 * Expands one event into occurrences overlapping [rangeStartMs, rangeEndMs).
 * `exceptions` must only belong to this event (extra ones are ignored).
 */
export function expandEvent(
  event: EventLike,
  exceptions: EventExceptionLike[],
  rangeStartMs: number,
  rangeEndMs: number,
): EventOccurrence[] {
  const tz = safeTimeZone(event.timezone);
  const startKey = toDateKey(event.startsAt, tz);
  const rule = parseRecurrence(event.recurrence);
  const exByDate = new Map<string, EventExceptionLike>();
  for (const ex of exceptions) {
    if (ex.eventId === event.id) exByDate.set(ex.occurrenceDate, ex);
  }

  const buildOccurrence = (
    occurrenceDate: string,
    baseStart: number,
    baseEnd: number,
    isException: boolean,
    ex?: EventExceptionLike,
  ): EventOccurrence => {
    const startsAt = ex?.startsAt ?? baseStart;
    const endsAt = ex?.endsAt ?? baseEnd;
    const allDay = ex?.allDay ?? event.allDay;
    const tz2 = tz;
    return {
      eventId: event.id,
      occurrenceDate,
      title: ex?.title ?? event.title,
      description: ex?.description ?? event.description,
      location: ex?.location ?? event.location,
      color: ex?.color ?? event.color,
      allDay,
      startsAt,
      endsAt: Math.max(startsAt, endsAt),
      timezone: tz2,
      recurrence: rule,
      isRecurring: rule !== null,
      isException,
      startDateKey: toDateKey(startsAt, tz2),
    };
  };

  const overlaps = (start: number, end: number): boolean => {
    if (end <= start) return start >= rangeStartMs && start < rangeEndMs;
    return start < rangeEndMs && end > rangeStartMs;
  };

  // Non-recurring: one occurrence (possibly overridden by a single exception).
  if (!rule) {
    const ex = exByDate.get(startKey);
    if (ex?.cancelled) return [];
    const occ = buildOccurrence(startKey, event.startsAt, event.endsAt, Boolean(ex), ex);
    return overlaps(occ.startsAt, occ.endsAt) ? [occ] : [];
  }

  const limitKey = addDaysKey(toDateKey(rangeEndMs, tz), 1);
  const results: EventOccurrence[] = [];

  // Duration & wall-clock time of day come from the master event.
  const duration = Math.max(0, event.endsAt - event.startsAt);
  const timeParts = getZonedParts(event.startsAt, tz);
  const endKeyExclusive = toDateKey(event.endsAt, tz);
  const allDaySpanDays = event.allDay
    ? Math.max(1, diffDaysKeys(endKeyExclusive, startKey))
    : 1;

  for (const occDate of generateOccurrenceDates(rule, startKey, limitKey)) {
    let baseStart: number;
    let baseEnd: number;
    if (event.allDay) {
      baseStart = startOfDayUtc(occDate, tz);
      baseEnd = startOfDayUtc(addDaysKey(occDate, allDaySpanDays), tz);
    } else {
      const { year, month, day } = parseDateKey(occDate);
      baseStart = zonedToUtc(tz, year, month, day, timeParts.hour, timeParts.minute, timeParts.second);
      baseEnd = baseStart + duration;
    }
    const ex = exByDate.get(occDate);
    if (ex?.cancelled) continue;
    const occ = buildOccurrence(occDate, baseStart, baseEnd, Boolean(ex), ex);
    if (overlaps(occ.startsAt, occ.endsAt)) results.push(occ);
  }
  return results;
}

export function sortOccurrences<T extends { startsAt: number; allDay: boolean; title: string }>(
  list: T[],
): T[] {
  return [...list].sort((a, b) => {
    if (a.startsAt !== b.startsAt) return a.startsAt - b.startsAt;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

export interface ConflictCandidate {
  eventId: string;
  occurrenceDate: string;
  title: string;
  allDay: boolean;
  startsAt: number;
  endsAt: number;
}

/** Timed occurrences that overlap the candidate (all-day events never conflict). */
export function findConflicts<T extends ConflictCandidate>(
  candidate: ConflictCandidate,
  occurrences: T[],
): T[] {
  if (candidate.allDay) return [];
  return occurrences.filter(
    (o) =>
      !o.allDay &&
      !(o.eventId === candidate.eventId && o.occurrenceDate === candidate.occurrenceDate) &&
      o.startsAt < candidate.endsAt &&
      o.endsAt > candidate.startsAt,
  );
}

/**
 * Date key of the next occurrence when a recurring task is completed.
 * The next date is always strictly in the future relative to `today`:
 * overdue tasks recur from today instead of piling up in the past.
 */
export function nextRecurrenceDateKey(
  currentDueKey: string | null,
  recurrence: "daily" | "weekly" | "monthly" | "yearly",
  today: string,
): string {
  const base = currentDueKey && currentDueKey >= today ? currentDueKey : today;
  switch (recurrence) {
    case "daily":
      return addDaysKey(base, 1);
    case "weekly":
      return addDaysKey(base, 7);
    case "monthly": {
      const { year, month, day } = parseDateKey(base);
      const total = year * 12 + (month - 1) + 1;
      const y = Math.floor(total / 12);
      const m = (total % 12) + 1;
      return dateKeyFromParts(y, m, Math.min(day, daysInMonth(y, m)));
    }
    case "yearly": {
      const { year, month, day } = parseDateKey(base);
      const y = year + 1;
      return dateKeyFromParts(y, month, Math.min(day, daysInMonth(y, month)));
    }
  }
}
