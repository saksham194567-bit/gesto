/**
 * Timezone-aware date helpers shared by server and client.
 *
 * Conventions used across Gesto:
 *  - Instants (events, timestamps) are Unix epoch milliseconds (UTC).
 *  - "Date keys" are 'YYYY-MM-DD' strings in the *user's* (or event's) local
 *    calendar. They are never converted through the browser's local timezone.
 *  - Wall-clock times are 'HH:MM' strings in 24h format.
 */

export type TimeFormat = "12h" | "24h";
export type DateFormat = "us" | "eu" | "iso";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  weekday: number; // 0 = Sunday … 6 = Saturday
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function safeTimeZone(tz: string | null | undefined): string {
  return isValidTimeZone(tz) ? tz : "UTC";
}

/** Returns the available IANA time zones (falls back to a curated list). */
export function listTimeZones(): string[] {
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (k: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (supported && supported.length > 0) return supported;
  } catch {
    /* ignore */
  }
  return [
    "UTC",
    "Pacific/Honolulu",
    "America/Los_Angeles",
    "America/Denver",
    "America/Chicago",
    "America/New_York",
    "America/Toronto",
    "America/Sao_Paulo",
    "Europe/London",
    "Europe/Paris",
    "Europe/Berlin",
    "Europe/Madrid",
    "Europe/Istanbul",
    "Africa/Lagos",
    "Africa/Johannesburg",
    "Africa/Nairobi",
    "Asia/Dubai",
    "Asia/Karachi",
    "Asia/Kolkata",
    "Asia/Dhaka",
    "Asia/Bangkok",
    "Asia/Singapore",
    "Asia/Shanghai",
    "Asia/Tokyo",
    "Asia/Seoul",
    "Australia/Perth",
    "Australia/Sydney",
    "Pacific/Auckland",
  ];
}

/** Local wall-clock parts of an instant in a time zone. */
export function getZonedParts(ms: number, timeZone: string): ZonedParts {
  const tz = safeTimeZone(timeZone);
  const parts = partsFormatter(tz).formatToParts(new Date(ms));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let weekday = 0;
  for (const p of parts) {
    switch (p.type) {
      case "year":
        year = Number(p.value);
        break;
      case "month":
        month = Number(p.value);
        break;
      case "day":
        day = Number(p.value);
        break;
      case "hour":
        hour = Number(p.value) % 24;
        break;
      case "minute":
        minute = Number(p.value);
        break;
      case "second":
        second = Number(p.value);
        break;
      case "weekday":
        weekday = Math.max(0, WEEKDAY_SHORT.indexOf(p.value));
        break;
    }
  }
  return { year, month, day, hour, minute, second, weekday };
}

function pad(n: number, len = 2): string {
  return String(n).padStart(len, "0");
}

export function dateKeyFromParts(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Local calendar date key ('YYYY-MM-DD') of an instant in a time zone. */
export function toDateKey(ms: number, timeZone: string): string {
  const p = getZonedParts(ms, timeZone);
  return dateKeyFromParts(p.year, p.month, p.day);
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { year: y, month: m, day: d };
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { year, month, day } = parseDateKey(value);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** UTC midnight for a date key (for pure calendar arithmetic only). */
export function dateKeyToUtcMs(key: string): number {
  const { year, month, day } = parseDateKey(key);
  return Date.UTC(year, month - 1, day);
}

export function addDaysKey(key: string, days: number): string {
  const dt = new Date(dateKeyToUtcMs(key) + days * DAY_MS);
  return dateKeyFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Whole calendar days between two date keys (a - b). */
export function diffDaysKeys(a: string, b: string): number {
  return Math.round((dateKeyToUtcMs(a) - dateKeyToUtcMs(b)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOfKey(key: string): number {
  return new Date(dateKeyToUtcMs(key)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Start of the week containing `key`, given the user's week-start preference. */
export function startOfWeekKey(key: string, weekStartsOn: 0 | 1 = 1): string {
  const wd = weekdayOfKey(key);
  const delta = (wd - weekStartsOn + 7) % 7;
  return addDaysKey(key, -delta);
}

/** Difference in milliseconds between the zone's local clock and UTC at an instant. */
export function getTimeZoneOffsetMs(ms: number, timeZone: string): number {
  const whole = Math.floor(ms / 1000) * 1000;
  const p = getZonedParts(whole, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - whole;
}

/**
 * Converts a local wall-clock date/time in a time zone to a UTC instant.
 * Ambiguous times (DST fall-back) resolve to the later instant; nonexistent
 * times (DST spring-forward gap) shift forward by the gap size.
 */
export function zonedToUtc(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number {
  const tz = safeTimeZone(timeZone);
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let ts = guess - getTimeZoneOffsetMs(guess, tz);
  for (let i = 0; i < 3; i++) {
    const offset = getTimeZoneOffsetMs(ts, tz);
    const next = guess - offset;
    if (next === ts) return ts;
    ts = Math.max(ts, next);
  }
  return ts;
}

/** Local midnight (start of day) of a date key in a time zone, as UTC ms. */
export function startOfDayUtc(dateKey: string, timeZone: string): number {
  const { year, month, day } = parseDateKey(dateKey);
  return zonedToUtc(timeZone, year, month, day, 0, 0, 0);
}

/** UTC instant for a date key + 'HH:MM' wall-clock time in a time zone. */
export function dateKeyTimeToUtc(dateKey: string, time: string | null, timeZone: string): number {
  const { year, month, day } = parseDateKey(dateKey);
  if (!time) return zonedToUtc(timeZone, year, month, day, 0, 0, 0);
  const [h, m] = time.split(":").map(Number);
  return zonedToUtc(timeZone, year, month, day, h || 0, m || 0, 0);
}

/** Current date key in a time zone. */
export function todayKey(timeZone: string, now: number = Date.now()): string {
  return toDateKey(now, timeZone);
}

/** Current wall-clock time 'HH:MM' in a time zone. */
export function nowTimeKey(timeZone: string, now: number = Date.now()): string {
  const p = getZonedParts(now, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

export function isTimeString(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Formats 'HH:MM' (24h) according to the user's time format preference. */
export function formatTimeOfDay(time: string, format: TimeFormat = "24h"): string {
  const [hRaw, m] = time.split(":").map(Number);
  const h = Number.isFinite(hRaw) ? hRaw : 0;
  if (format === "24h") return `${pad(h)}:${pad(m || 0)}`;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m || 0)} ${suffix}`;
}

/** Formats an instant as a wall-clock time in the given time zone. */
export function formatInstantTime(
  ms: number,
  timeZone: string,
  format: TimeFormat = "24h",
): string {
  const p = getZonedParts(ms, timeZone);
  return formatTimeOfDay(`${pad(p.hour)}:${pad(p.minute)}`, format);
}

export function formatDateKey(
  key: string,
  format: DateFormat = "us",
  opts: { weekday?: "short" | "long" | "none"; omitYear?: boolean } = {},
): string {
  const { year, month, day } = parseDateKey(key);
  const wd = weekdayOfKey(key);
  let core: string;
  if (format === "iso") core = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  else if (format === "eu") core = `${day} ${MONTH_SHORT[month - 1]}${opts.omitYear ? "" : ` ${year}`}`;
  else core = `${MONTH_SHORT[month - 1]} ${day}${opts.omitYear ? "" : `, ${year}`}`;
  if (opts.weekday && opts.weekday !== "none") {
    const label = opts.weekday === "long" ? WEEKDAY_LONG[wd] : WEEKDAY_SHORT[wd];
    core = format === "eu" || format === "iso" ? `${label}, ${core}` : `${label}, ${core}`;
  }
  return core;
}

export function formatMonthYear(year: number, month: number): string {
  return `${MONTH_LONG[month - 1]} ${year}`;
}

export function formatInstantDate(
  ms: number,
  timeZone: string,
  format: DateFormat = "us",
): string {
  return formatDateKey(toDateKey(ms, timeZone), format);
}

export function formatInstantDateTime(
  ms: number,
  timeZone: string,
  timeFormat: TimeFormat = "24h",
  dateFormat: DateFormat = "us",
): string {
  return `${formatInstantDate(ms, timeZone, dateFormat)} · ${formatInstantTime(ms, timeZone, timeFormat)}`;
}

/** e.g. "Today", "Tomorrow", "Yesterday", or a formatted date. */
export function relativeDayLabel(
  dateKey: string,
  today: string,
  dateFormat: DateFormat = "us",
  opts: { weekday?: "short" | "long" | "none" } = {},
): string {
  const diff = diffDaysKeys(dateKey, today);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return formatDateKey(dateKey, dateFormat, {
    weekday: opts.weekday ?? (Math.abs(diff) < 7 ? "short" : "none"),
    omitYear: dateKey.slice(0, 4) === today.slice(0, 4),
  });
}

/** "just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", or a date. */
export function formatRelativeTime(
  ms: number,
  nowMs: number,
  timeZone: string,
  dateFormat: DateFormat = "us",
): string {
  const diff = nowMs - ms;
  if (diff < 45_000 && diff > -45_000) return "just now";
  if (diff >= 45_000 && diff < HOUR_MS) return `${Math.max(1, Math.round(diff / MINUTE_MS))} min ago`;
  if (diff >= HOUR_MS && diff < DAY_MS) return `${Math.round(diff / HOUR_MS)} h ago`;
  if (diff < 0) return formatInstantDate(ms, timeZone, dateFormat);
  const dayDiff = diffDaysKeys(toDateKey(nowMs, timeZone), toDateKey(ms, timeZone));
  if (dayDiff <= 0) return "just now";
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) return `${dayDiff} days ago`;
  return formatInstantDate(ms, timeZone, dateFormat);
}

/**
 * Calendar grid (weeks × 7) for a month. `month` is 1-12.
 * Returns date keys starting from the week containing the 1st.
 */
export function monthGrid(
  year: number,
  month: number,
  weekStartsOn: 0 | 1 = 1,
  fixedWeeks = false,
): string[][] {
  const first = Date.UTC(year, month - 1, 1);
  const firstWeekday = new Date(first).getUTCDay();
  const lead = (firstWeekday - weekStartsOn + 7) % 7;
  const total = daysInMonth(year, month);
  const cells = Math.ceil((lead + total) / 7) * 7;
  const weeks: string[][] = [];
  const start = first - lead * DAY_MS;
  const weekCount = fixedWeeks ? Math.max(6, cells / 7) : cells / 7;
  for (let w = 0; w < weekCount; w++) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start + (w * 7 + d) * DAY_MS);
      row.push(dateKeyFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()));
    }
    weeks.push(row);
  }
  return weeks;
}

/** Weekday labels ordered according to the week-start preference. */
export function weekdayLabels(weekStartsOn: 0 | 1 = 1, long = false): string[] {
  const names = long ? WEEKDAY_LONG : WEEKDAY_SHORT;
  const out: string[] = [];
  for (let i = 0; i < 7; i++) out.push(names[(i + weekStartsOn) % 7]);
  return out;
}

/** "1h 30m" / "45m" / "2h" */
export function formatDurationMinutes(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${rem}m`;
}

/** Compact "9:00 – 10:30 AM" style range label for timed events. */
export function formatTimeRange(
  startMs: number,
  endMs: number,
  timeZone: string,
  format: TimeFormat = "24h",
): string {
  return `${formatInstantTime(startMs, timeZone, format)} – ${formatInstantTime(endMs, timeZone, format)}`;
}

/** Human label for an all-day event spanning [startKey, endKeyExclusive). */
export function formatAllDayRange(
  startKey: string,
  endKeyExclusive: string,
  dateFormat: DateFormat = "us",
): string {
  const endInclusive = addDaysKey(endKeyExclusive, -1);
  if (startKey === endInclusive) return "All day";
  return `${formatDateKey(startKey, dateFormat, { omitYear: true })} – ${formatDateKey(endInclusive, dateFormat, { omitYear: true })}`;
}

export function greetingForHour(hour: number): string {
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}
