import { describe, expect, it } from "vitest";
import {
  addDaysKey,
  dateKeyTimeToUtc,
  diffDaysKeys,
  formatDateKey,
  formatTimeOfDay,
  formatTimeRange,
  getZonedParts,
  isDateKey,
  isValidTimeZone,
  monthGrid,
  safeTimeZone,
  startOfDayUtc,
  startOfWeekKey,
  toDateKey,
  weekdayLabels,
  zonedToUtc,
} from "@/lib/domain/dates";

describe("date keys", () => {
  it("validates real calendar dates only", () => {
    expect(isDateKey("2026-02-28")).toBe(true);
    expect(isDateKey("2028-02-29")).toBe(true);
    expect(isDateKey("2026-02-29")).toBe(false);
    expect(isDateKey("2026-13-01")).toBe(false);
    expect(isDateKey("2026-2-1")).toBe(false);
    expect(isDateKey(20260201)).toBe(false);
  });

  it("does calendar arithmetic across month and year boundaries", () => {
    expect(addDaysKey("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDaysKey("2028-03-01", -1)).toBe("2028-02-29");
    expect(diffDaysKeys("2026-01-31", "2026-01-01")).toBe(30);
  });

  it("computes week starts for both preferences", () => {
    // 2026-01-01 is a Thursday.
    expect(startOfWeekKey("2026-01-01", 1)).toBe("2025-12-29");
    expect(startOfWeekKey("2026-01-04", 0)).toBe("2026-01-04");
    expect(startOfWeekKey("2026-01-04", 1)).toBe("2025-12-29");
    expect(weekdayLabels(1)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(weekdayLabels(0)[0]).toBe("Sun");
  });

  it("builds month grids aligned to the week start", () => {
    const mondayGrid = monthGrid(2026, 2, 1);
    expect(mondayGrid[0][0]).toBe("2026-01-26");
    expect(mondayGrid.flat()).toContain("2026-02-28");
    expect(mondayGrid.every((w) => w.length === 7)).toBe(true);
    const sundayGrid = monthGrid(2026, 2, 0);
    expect(sundayGrid[0][0]).toBe("2026-02-01");
  });
});

describe("time zones", () => {
  it("validates time zones", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(safeTimeZone("nonsense")).toBe("UTC");
  });

  it("converts local wall-clock time to UTC across offsets", () => {
    // India is UTC+5:30 with no DST.
    const ms = zonedToUtc("Asia/Kolkata", 2026, 6, 15, 9, 30, 0);
    expect(new Date(ms).toISOString()).toBe("2026-06-15T04:00:00.000Z");
    expect(toDateKey(ms, "Asia/Kolkata")).toBe("2026-06-15");
    expect(toDateKey(ms, "UTC")).toBe("2026-06-15");
  });

  it("handles DST transitions in New York", () => {
    // 2026-03-08 02:30 does not exist in New York (spring forward at 2am).
    const gap = zonedToUtc("America/New_York", 2026, 3, 8, 2, 30, 0);
    const p = getZonedParts(gap, "America/New_York");
    expect(p.hour).toBeGreaterThanOrEqual(3);
    // 2026-11-01 01:30 is ambiguous (fall back); must still round-trip to 01:30.
    const ambiguous = zonedToUtc("America/New_York", 2026, 11, 1, 1, 30, 0);
    expect(getZonedParts(ambiguous, "America/New_York").hour).toBe(1);
  });

  it("keeps a date key stable around UTC midnight for far-from-UTC zones", () => {
    // 2026-01-15T22:00Z is already Jan 16 in Tokyo and still Jan 15 in Los Angeles.
    const instant = Date.UTC(2026, 0, 15, 22, 0, 0);
    expect(toDateKey(instant, "Asia/Tokyo")).toBe("2026-01-16");
    expect(toDateKey(instant, "America/Los_Angeles")).toBe("2026-01-15");
  });

  it("startOfDayUtc returns local midnight", () => {
    const midnight = startOfDayUtc("2026-06-15", "Asia/Kolkata");
    expect(new Date(midnight).toISOString()).toBe("2026-06-14T18:30:00.000Z");
    const nextMidnight = startOfDayUtc("2026-06-16", "Asia/Kolkata");
    expect(nextMidnight - midnight).toBe(24 * 3600 * 1000);
  });

  it("dateKeyTimeToUtc combines a key and wall time", () => {
    const ms = dateKeyTimeToUtc("2026-06-15", "14:45", "Europe/Berlin");
    expect(new Date(ms).toISOString()).toBe("2026-06-15T12:45:00.000Z");
  });
});

describe("formatting", () => {
  it("formats times in 12h and 24h", () => {
    expect(formatTimeOfDay("00:05", "24h")).toBe("00:05");
    expect(formatTimeOfDay("00:05", "12h")).toBe("12:05 AM");
    expect(formatTimeOfDay("12:00", "12h")).toBe("12:00 PM");
    expect(formatTimeOfDay("23:59", "12h")).toBe("11:59 PM");
  });

  it("formats dates in the user's preferred style", () => {
    expect(formatDateKey("2026-03-05", "us")).toBe("Mar 5, 2026");
    expect(formatDateKey("2026-03-05", "eu")).toBe("5 Mar 2026");
    expect(formatDateKey("2026-03-05", "iso")).toBe("2026-03-05");
    expect(formatDateKey("2026-03-05", "us", { omitYear: true })).toBe("Mar 5");
  });

  it("formats time ranges", () => {
    const start = Date.UTC(2026, 4, 1, 9, 0);
    const end = Date.UTC(2026, 4, 1, 10, 30);
    expect(formatTimeRange(start, end, "UTC", "24h")).toBe("09:00 – 10:30");
  });
});
