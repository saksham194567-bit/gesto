import { beforeEach, describe, expect, it } from "vitest";
import {
  conflictsForEvent,
  createEvent,
  deleteEvent,
  findEventConflicts,
  getCalendarActivity,
  getEventMaster,
  listOccurrences,
  normalizeEventTiming,
  updateEvent,
} from "@/lib/server/services/events";
import { createTask } from "@/lib/server/services/tasks";
import { startOfDayUtc } from "@/lib/domain/dates";
import { createUser, expectApiError, freshDb } from "./helpers";

let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("cal@example.com")).id;
  otherId = (await createUser("cal-other@example.com")).id;
});

const utc = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);

describe("event timing normalisation", () => {
  it("normalises all-day events to local midnight boundaries", () => {
    // 10:00–11:00 local on 10 March in New York → single all-day day.
    const t = normalizeEventTiming(true, utc(2026, 3, 10, 14), utc(2026, 3, 10, 15), "America/New_York");
    expect(t.startsAt).toBe(startOfDayUtc("2026-03-10", "America/New_York"));
    expect(t.endsAt).toBe(startOfDayUtc("2026-03-11", "America/New_York"));
    // 10 March 10:00 → 12 March 09:00 local → three whole days [Mar 10, Mar 13).
    const multi = normalizeEventTiming(true, utc(2026, 3, 10, 14), utc(2026, 3, 12, 13), "America/New_York");
    expect(multi.startsAt).toBe(startOfDayUtc("2026-03-10", "America/New_York"));
    expect(multi.endsAt).toBe(startOfDayUtc("2026-03-13", "America/New_York"));
  });

  it("rejects timed events whose end is not after their start", () => {
    expect(() => normalizeEventTiming(false, 1000, 1000, "UTC")).toThrowError(/after the start/i);
    expect(() => normalizeEventTiming(false, 2000, 1000, "UTC")).toThrowError(/after the start/i);
  });
});

describe("event CRUD with per-user timezone", () => {
  it("stores a timed event and returns it with its master data", () => {
    const ev = createEvent(userId, {
      title: "Design review",
      description: "Bring the mockups",
      location: "Studio",
      color: "violet",
      allDay: false,
      startsAt: utc(2026, 3, 10, 14),
      endsAt: utc(2026, 3, 10, 15, 30),
      timezone: "Europe/Berlin",
      recurrence: null,
    });
    expect(ev).toMatchObject({ title: "Design review", color: "violet", allDay: false, timezone: "Europe/Berlin", recurrence: null });
    expect(getEventMaster(userId, ev.id).id).toBe(ev.id);
    expect(listOccurrences(userId, utc(2026, 3, 10), utc(2026, 3, 11))).toHaveLength(1);
    expect(listOccurrences(userId, utc(2026, 3, 11), utc(2026, 3, 12))).toHaveLength(0);
  });

  it("defaults the timezone to the user's preference", () => {
    const ev = createEvent(userId, { title: "Late call", allDay: false, startsAt: utc(2026, 3, 10, 20), endsAt: utc(2026, 3, 10, 21) });
    expect(ev.timezone).toBe("UTC");
  });

  it("creates all-day events anchored to midnight in the event timezone", () => {
    const ev = createEvent(userId, {
      title: "Offsite",
      allDay: true,
      startsAt: utc(2026, 3, 10, 14),
      endsAt: utc(2026, 3, 10, 16),
      timezone: "America/New_York",
      recurrence: null,
    });
    expect(ev.startsAt).toBe(startOfDayUtc("2026-03-10", "America/New_York"));
    expect(ev.endsAt).toBe(startOfDayUtc("2026-03-11", "America/New_York"));
  });

  it("validates recurrence against the start date", () => {
    expect(() =>
      createEvent(userId, {
        title: "Bad repeat",
        allDay: false,
        startsAt: utc(2026, 3, 10, 9),
        endsAt: utc(2026, 3, 10, 10),
        recurrence: { freq: "daily", interval: 1, until: "2026-03-01" },
      }),
    ).toThrowError(/end date/i);
  });

  it("deletes an event and reports a 404 for anything missing", () => {
    const ev = createEvent(userId, { title: "Temp", allDay: false, startsAt: utc(2026, 3, 10, 9), endsAt: utc(2026, 3, 10, 10) });
    deleteEvent(userId, ev.id, "all", null);
    expect(() => getEventMaster(userId, ev.id)).toThrowError(/not found/i);
  });
});

describe("recurrence expansion, overrides and deletes", () => {
  let series: ReturnType<typeof createEvent>;

  beforeEach(() => {
    // Weekly on Mondays, starting Mon 2026-03-09 at 09:00 UTC.
    series = createEvent(userId, {
      title: "Weekly sync",
      description: "Team",
      location: "Room 1",
      color: "emerald",
      allDay: false,
      startsAt: utc(2026, 3, 9, 9),
      endsAt: utc(2026, 3, 9, 10),
      timezone: "UTC",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1] },
    });
  });

  it("expands occurrences without creating duplicate rows", () => {
    const occ = listOccurrences(userId, utc(2026, 3, 1), utc(2026, 4, 1));
    expect(occ.map((o) => o.occurrenceDate)).toEqual(["2026-03-09", "2026-03-16", "2026-03-23", "2026-03-30"]);
    expect(occ.every((o) => o.eventId === series.id && o.isRecurring)).toBe(true);
    // Same occurrences appear when querying adjacent ranges (no duplication).
    const firstHalf = listOccurrences(userId, utc(2026, 3, 1), utc(2026, 3, 20));
    const secondHalf = listOccurrences(userId, utc(2026, 3, 15), utc(2026, 4, 1));
    const ids = new Set([...firstHalf, ...secondHalf].map((o) => `${o.eventId}:${o.occurrenceDate}`));
    expect(ids.size).toBe(4);
  });

  it("edits a single occurrence without touching the series", () => {
    const res = updateEvent(userId, series.id, {
      scope: "single",
      occurrenceDate: "2026-03-16",
      title: "Weekly sync (moved)",
      startsAt: utc(2026, 3, 16, 14),
      endsAt: utc(2026, 3, 16, 15),
      color: "amber",
    });
    expect(res.mode).toBe("occurrence");
    const occ = listOccurrences(userId, utc(2026, 3, 15), utc(2026, 3, 17));
    expect(occ).toHaveLength(1);
    expect(occ[0]).toMatchObject({
      occurrenceDate: "2026-03-16",
      title: "Weekly sync (moved)",
      startsAt: utc(2026, 3, 16, 14),
      endsAt: utc(2026, 3, 16, 15),
      color: "amber",
      isException: true,
    });
    // Other weeks are unchanged
    const next = listOccurrences(userId, utc(2026, 3, 23), utc(2026, 3, 24))[0];
    expect(next).toMatchObject({ title: "Weekly sync", startsAt: utc(2026, 3, 23, 9), color: "emerald", isException: false });
    expect(getEventMaster(userId, series.id).title).toBe("Weekly sync");
  });

  it("rejects editing an occurrence date that is not part of the series", async () => {
    await expectApiError(
      Promise.resolve().then(() => updateEvent(userId, series.id, { scope: "single", occurrenceDate: "2026-03-17", title: "Nope" })),
      400,
    );
    expect(getEventMaster(userId, series.id).timezone).toBe("UTC");
  });

  it("cancels a single occurrence and keeps the rest", () => {
    const res = deleteEvent(userId, series.id, "single", "2026-03-23");
    expect(res.mode).toBe("occurrence");
    const occ = listOccurrences(userId, utc(2026, 3, 1), utc(2026, 4, 1));
    expect(occ.map((o) => o.occurrenceDate)).toEqual(["2026-03-09", "2026-03-16", "2026-03-30"]);
    // The master still exists
    expect(getEventMaster(userId, series.id).title).toBe("Weekly sync");
  });

  it("updates the whole series and clears incompatible exceptions", () => {
    updateEvent(userId, series.id, { scope: "single", occurrenceDate: "2026-03-16", title: "Override" });
    deleteEvent(userId, series.id, "single", "2026-03-23");
    // Renaming only keeps exceptions intact
    const renamed = updateEvent(userId, series.id, { scope: "all", title: "Renamed sync" });
    expect(renamed.clearedExceptions).toBe(0);
    // Mar 16 keeps its override; Mar 23 stays cancelled.
    let occ = listOccurrences(userId, utc(2026, 3, 15), utc(2026, 3, 24));
    expect(occ.map((o) => o.title)).toEqual(["Override"]);

    // Shifting the series start invalidates date-keyed exceptions → cleared and reported.
    const shifted = updateEvent(userId, series.id, { scope: "all", startsAt: utc(2026, 3, 10, 9), endsAt: utc(2026, 3, 10, 10) });
    expect(shifted.clearedExceptions).toBe(2);
    occ = listOccurrences(userId, utc(2026, 3, 1), utc(2026, 4, 1));
    // Tue 10 March is not a Monday, so the first weekly occurrence is Mon 16 March.
    expect(occ.map((o) => o.occurrenceDate)).toEqual(["2026-03-16", "2026-03-23", "2026-03-30"]);
    expect(occ.every((o) => o.title === "Renamed sync" && !o.isException)).toBe(true);
  });

  it("converts a series to a single event when recurrence is removed", () => {
    deleteEvent(userId, series.id, "single", "2026-03-16");
    const res = updateEvent(userId, series.id, { scope: "all", recurrence: null, title: "One-time sync" });
    expect(res.clearedExceptions).toBe(1);
    expect(res.event.recurrence).toBeNull();
    const occ = listOccurrences(userId, utc(2026, 3, 1), utc(2026, 4, 1));
    expect(occ).toHaveLength(1);
    expect(occ[0]).toMatchObject({ occurrenceDate: "2026-03-09", title: "One-time sync" });
  });

  it("deletes the entire series with scope all", () => {
    const res = deleteEvent(userId, series.id, "all", null);
    expect(res.mode).toBe("master");
    expect(listOccurrences(userId, utc(2026, 3, 1), utc(2026, 4, 1))).toHaveLength(0);
  });

  it("applies single-occurrence edits to timezone-local wall clock", () => {
    const ny = createEvent(userId, {
      title: "NY standup",
      allDay: false,
      startsAt: utc(2026, 3, 5, 14), // 09:00 EST
      endsAt: utc(2026, 3, 5, 14, 30),
      timezone: "America/New_York",
      recurrence: { freq: "daily", interval: 1 },
    });
    updateEvent(userId, ny.id, { scope: "single", occurrenceDate: "2026-03-09", startsAt: utc(2026, 3, 9, 15), endsAt: utc(2026, 3, 9, 15, 45) });
    const occ = listOccurrences(userId, utc(2026, 3, 9), utc(2026, 3, 10));
    const mar9 = occ.find((o) => o.eventId === ny.id)!;
    expect(mar9.occurrenceDate).toBe("2026-03-09");
    expect(mar9.startsAt).toBe(utc(2026, 3, 9, 15));
    expect(mar9.endsAt).toBe(utc(2026, 3, 9, 15, 45));
    // Mar 8 (DST switch) still lands at 09:00 local = 13:00Z
    const mar8 = listOccurrences(userId, utc(2026, 3, 8), utc(2026, 3, 9)).find((o) => o.eventId === ny.id)!;
    expect(mar8.startsAt).toBe(utc(2026, 3, 8, 13));
  });
});

describe("conflict detection", () => {
  it("detects overlapping timed events but not adjacent or all-day ones", () => {
    const a = createEvent(userId, { title: "A", allDay: false, startsAt: utc(2026, 3, 10, 9), endsAt: utc(2026, 3, 10, 10) });
    const b = createEvent(userId, { title: "B", allDay: false, startsAt: utc(2026, 3, 10, 9, 30), endsAt: utc(2026, 3, 10, 10, 30) });
    const adjacent = createEvent(userId, { title: "Adjacent", allDay: false, startsAt: utc(2026, 3, 10, 10, 30), endsAt: utc(2026, 3, 10, 11) });
    createEvent(userId, { title: "Offsite", allDay: true, startsAt: utc(2026, 3, 10, 12), endsAt: utc(2026, 3, 10, 13) });

    const conflictsForB = conflictsForEvent(userId, b.id);
    expect(conflictsForB.map((c) => c.title)).toEqual(["A"]);
    expect(conflictsForEvent(userId, a.id).map((c) => c.title)).toEqual(["B"]);
    expect(conflictsForEvent(userId, adjacent.id)).toEqual([]);

    // Another user's events never conflict.
    const theirs = createEvent(otherId, { title: "Theirs", allDay: false, startsAt: utc(2026, 3, 10, 9), endsAt: utc(2026, 3, 10, 10) });
    expect(findEventConflicts(userId, { eventId: "x", occurrenceDate: "2026-03-10", allDay: false, startsAt: utc(2026, 3, 10, 9), endsAt: utc(2026, 3, 10, 10) }, utc(2026, 3, 10), utc(2026, 3, 11))).toHaveLength(2);
    expect(conflictsForEvent(otherId, theirs.id)).toEqual([]);
  });

  it("reports the moved occurrence of a recurring series as the conflict", () => {
    const series = createEvent(userId, {
      title: "Recurring",
      allDay: false,
      startsAt: utc(2026, 3, 9, 9),
      endsAt: utc(2026, 3, 9, 10),
      recurrence: { freq: "weekly", interval: 1 },
    });
    updateEvent(userId, series.id, { scope: "single", occurrenceDate: "2026-03-16", startsAt: utc(2026, 3, 16, 15), endsAt: utc(2026, 3, 16, 16) });
    const clash = createEvent(userId, { title: "Clash", allDay: false, startsAt: utc(2026, 3, 16, 15, 30), endsAt: utc(2026, 3, 16, 16, 30) });
    const conflicts = conflictsForEvent(userId, clash.id);
    expect(conflicts.map((c) => `${c.eventId}:${c.occurrenceDate}`)).toEqual([`${series.id}:2026-03-16`]);
  });
});

describe("calendar activity", () => {
  it("counts events (including all-day spans) and tasks per local day", () => {
    createEvent(userId, {
      title: "Conference",
      allDay: true,
      startsAt: utc(2026, 3, 10, 12),
      endsAt: utc(2026, 3, 12, 12),
      timezone: "UTC",
    });
    createEvent(userId, {
      title: "Weekly",
      allDay: false,
      startsAt: utc(2026, 3, 10, 9),
      endsAt: utc(2026, 3, 10, 10),
      recurrence: { freq: "weekly", interval: 1, byWeekday: [2, 4] }, // Tue/Thu
    });
    createTask(userId, { title: "T1", dueDate: "2026-03-10" });
    createTask(userId, { title: "T2", dueDate: "2026-03-10" });
    createTask(userId, { title: "T3", dueDate: "2026-03-12" });
    createTask(otherId, { title: "Foreign", dueDate: "2026-03-10" });

    const counts = getCalendarActivity(userId, "2026-03-09", "2026-03-15");
    expect(counts["2026-03-09"]).toBeUndefined();
    // Mar 10: all-day span + timed recurring occurrence = 2 events, 2 tasks
    expect(counts["2026-03-10"]).toEqual({ events: 2, tasks: 2 });
    // Mar 11: all-day span only
    expect(counts["2026-03-11"]).toEqual({ events: 1, tasks: 0 });
    // Mar 12: all-day span + recurring Tue/Thu = 2 events, 1 task
    expect(counts["2026-03-12"]).toEqual({ events: 2, tasks: 1 });
  });
});
