import { describe, expect, it } from "vitest";
import {
  describeRecurrence,
  expandEvent,
  findConflicts,
  generateOccurrenceDates,
  nextRecurrenceDateKey,
  parseRecurrence,
  serializeRecurrence,
  type EventLike,
  type RecurrenceRule,
} from "@/lib/domain/recurrence";
import { startOfDayUtc } from "@/lib/domain/dates";

const DAY = 86_400_000;

function take(rule: RecurrenceRule, startKey: string, limitKey: string): string[] {
  return [...generateOccurrenceDates(rule, startKey, limitKey)];
}

function baseEvent(overrides: Partial<EventLike> = {}): EventLike {
  return {
    id: "evt-1",
    title: "Standup",
    description: "",
    location: "",
    color: "emerald",
    allDay: false,
    startsAt: Date.UTC(2026, 0, 5, 9, 0), // Mon 5 Jan 2026 09:00 UTC
    endsAt: Date.UTC(2026, 0, 5, 10, 0),
    timezone: "UTC",
    recurrence: null,
    ...overrides,
  };
}

describe("recurrence parse/serialize", () => {
  it("round-trips a rule and clamps interval", () => {
    const json = serializeRecurrence({ freq: "weekly", interval: 2, byWeekday: [5, 1, 1, 3], until: "2026-12-31" });
    const parsed = parseRecurrence(json);
    expect(parsed).toEqual({ freq: "weekly", interval: 2, byWeekday: [1, 3, 5], until: "2026-12-31" });
  });

  it("returns null for garbage", () => {
    expect(parseRecurrence(null)).toBeNull();
    expect(parseRecurrence("not json")).toBeNull();
    expect(parseRecurrence('{"freq":"hourly","interval":1}')).toBeNull();
  });

  it("describes rules for humans", () => {
    expect(describeRecurrence(null)).toBe("Does not repeat");
    expect(describeRecurrence({ freq: "daily", interval: 1 })).toBe("Daily");
    expect(describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 3] })).toBe("Weekly on Mon, Wed");
    expect(describeRecurrence({ freq: "monthly", interval: 2, count: 5 })).toBe("Every 2 months, 5 times");
  });
});

describe("generateOccurrenceDates", () => {
  it("daily with interval", () => {
    expect(take({ freq: "daily", interval: 2 }, "2026-01-05", "2026-01-20")).toEqual([
      "2026-01-05",
      "2026-01-07",
      "2026-01-09",
      "2026-01-11",
      "2026-01-13",
      "2026-01-15",
      "2026-01-17",
      "2026-01-19",
    ]);
  });

  it("weekly on multiple weekdays", () => {
    expect(take({ freq: "weekly", interval: 1, byWeekday: [1, 3] }, "2026-01-05", "2026-01-20")).toEqual([
      "2026-01-05",
      "2026-01-07",
      "2026-01-12",
      "2026-01-14",
      "2026-01-19",
    ]);
  });

  it("weekly every 2 weeks keeps the same week parity", () => {
    expect(take({ freq: "weekly", interval: 2, byWeekday: [1] }, "2026-01-05", "2026-02-02")).toEqual([
      "2026-01-05",
      "2026-01-19",
      "2026-02-02",
    ]);
  });

  it("respects count", () => {
    expect(take({ freq: "daily", interval: 1, count: 3 }, "2026-01-05", "2026-01-31")).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
    ]);
  });

  it("respects until (inclusive)", () => {
    expect(take({ freq: "daily", interval: 1, until: "2026-01-08" }, "2026-01-05", "2026-01-31")).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
      "2026-01-08",
    ]);
  });

  it("monthly clamps to the last day of shorter months", () => {
    expect(take({ freq: "monthly", interval: 1 }, "2026-01-31", "2026-05-31")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
  });

  it("yearly clamps leap day to Feb 28 in non-leap years", () => {
    expect(take({ freq: "yearly", interval: 1 }, "2028-02-29", "2032-12-31")).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ]);
  });

  it("terminates for very distant limits", () => {
    const dates = take({ freq: "daily", interval: 1, count: 2 }, "2026-01-01", "2999-12-31");
    expect(dates).toEqual(["2026-01-01", "2026-01-02"]);
  });
});

describe("expandEvent", () => {
  it("returns a single occurrence for non-recurring events overlapping the range", () => {
    const ev = baseEvent();
    const jan5 = Date.UTC(2026, 0, 5, 0, 0);
    expect(expandEvent(ev, [], jan5, jan5 + DAY)).toHaveLength(1);
    expect(expandEvent(ev, [], jan5 + DAY, jan5 + 2 * DAY)).toHaveLength(0);
  });

  it("expands recurring events without duplicating identities", () => {
    const ev = baseEvent({ recurrence: serializeRecurrence({ freq: "daily", interval: 1 }) });
    const occ = expandEvent(ev, [], Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 8));
    expect(occ.map((o) => o.occurrenceDate)).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
    ]);
    expect(new Set(occ.map((o) => `${o.eventId}:${o.occurrenceDate}`)).size).toBe(occ.length);
  });

  it("preserves local wall-clock time across a DST change", () => {
    // 09:00 America/New_York: 14:00Z before DST, 13:00Z after the 8 March 2026 switch.
    const start = Date.UTC(2026, 2, 6, 14, 0);
    const ev = baseEvent({
      timezone: "America/New_York",
      startsAt: start,
      endsAt: start + 3_600_000,
      recurrence: serializeRecurrence({ freq: "daily", interval: 1 }),
    });
    const occ = expandEvent(ev, [], Date.UTC(2026, 2, 6), Date.UTC(2026, 2, 10));
    expect(occ.map((o) => new Date(o.startsAt).toISOString())).toEqual([
      "2026-03-06T14:00:00.000Z",
      "2026-03-07T14:00:00.000Z",
      "2026-03-08T13:00:00.000Z",
      "2026-03-09T13:00:00.000Z",
    ]);
    expect(occ.every((o) => o.endsAt - o.startsAt === 3_600_000)).toBe(true);
  });

  it("applies a cancelled exception by hiding only that occurrence", () => {
    const ev = baseEvent({ recurrence: serializeRecurrence({ freq: "daily", interval: 1 }) });
    const occ = expandEvent(
      ev,
      [
        {
          eventId: "evt-1",
          occurrenceDate: "2026-01-06",
          cancelled: true,
          title: null,
          description: null,
          location: null,
          color: null,
          allDay: null,
          startsAt: null,
          endsAt: null,
        },
      ],
      Date.UTC(2026, 0, 5),
      Date.UTC(2026, 0, 9),
    );
    expect(occ.map((o) => o.occurrenceDate)).toEqual(["2026-01-05", "2026-01-07", "2026-01-08"]);
  });

  it("applies a per-occurrence override (time, title) keeping the series identity", () => {
    const ev = baseEvent({ recurrence: serializeRecurrence({ freq: "daily", interval: 1 }) });
    const movedStart = Date.UTC(2026, 0, 7, 15, 0);
    const occ = expandEvent(
      ev,
      [
        {
          eventId: "evt-1",
          occurrenceDate: "2026-01-07",
          cancelled: false,
          title: "Standup (late)",
          description: null,
          location: "Room B",
          color: "rose",
          allDay: false,
          startsAt: movedStart,
          endsAt: movedStart + 1_800_000,
        },
      ],
      Date.UTC(2026, 0, 5),
      Date.UTC(2026, 0, 9),
    );
    const moved = occ.find((o) => o.occurrenceDate === "2026-01-07");
    expect(moved).toMatchObject({ title: "Standup (late)", location: "Room B", color: "rose", startsAt: movedStart, isException: true });
    const plain = occ.find((o) => o.occurrenceDate === "2026-01-06");
    expect(plain).toMatchObject({ title: "Standup", isException: false });
  });

  it("expands all-day multi-day events across the covered days", () => {
    const startKey = "2026-02-10";
    const ev = baseEvent({
      allDay: true,
      startsAt: startOfDayUtc(startKey, "UTC"),
      endsAt: startOfDayUtc("2026-02-13", "UTC"),
      recurrence: serializeRecurrence({ freq: "weekly", interval: 1 }),
    });
    const occ = expandEvent(ev, [], Date.UTC(2026, 1, 1), Date.UTC(2026, 1, 28));
    expect(occ.map((o) => [o.occurrenceDate, o.startsAt, o.endsAt])).toEqual([
      ["2026-02-10", Date.UTC(2026, 1, 10), Date.UTC(2026, 1, 13)],
      ["2026-02-17", Date.UTC(2026, 1, 17), Date.UTC(2026, 1, 20)],
      ["2026-02-24", Date.UTC(2026, 1, 24), Date.UTC(2026, 1, 27)],
    ]);
  });

  it("ignores exceptions that belong to a different event", () => {
    const ev = baseEvent({ recurrence: serializeRecurrence({ freq: "daily", interval: 1 }) });
    const occ = expandEvent(
      ev,
      [
        {
          eventId: "other",
          occurrenceDate: "2026-01-05",
          cancelled: true,
          title: null,
          description: null,
          location: null,
          color: null,
          allDay: null,
          startsAt: null,
          endsAt: null,
        },
      ],
      Date.UTC(2026, 0, 5),
      Date.UTC(2026, 0, 7),
    );
    expect(occ).toHaveLength(2);
  });
});

describe("findConflicts", () => {
  const occ = (id: string, startHour: number, lengthMin = 60, allDay = false) => ({
    eventId: id,
    occurrenceDate: "2026-01-05",
    title: id,
    allDay,
    startsAt: Date.UTC(2026, 0, 5, startHour, 0),
    endsAt: Date.UTC(2026, 0, 5, startHour, lengthMin),
  });

  it("flags overlapping timed events but not adjacent ones or itself", () => {
    const list = [occ("a", 9, 60), occ("b", 10, 60), occ("c", 10, 30)];
    // 09:00–10:00 overlaps only "a"; "b" starts exactly at the end and "c" is 10:30.
    expect(findConflicts({ ...occ("new", 9, 60), eventId: "new" }, list).map((o) => o.eventId)).toEqual(["a"]);
    // 09:30–10:30 overlaps "a" (until 10:00), "b" (from 10:00) and "c" (10:00–10:30).
    expect(findConflicts({ ...occ("new", 9, 60), startsAt: Date.UTC(2026, 0, 5, 9, 30), endsAt: Date.UTC(2026, 0, 5, 10, 30), eventId: "new" }, list).map((o) => o.eventId)).toEqual(["a", "b", "c"]);
    // An event never conflicts with itself.
    const self = list.find((o) => o.eventId === "a")!;
    expect(findConflicts(self, list)).toEqual([]);
  });

  it("never reports all-day events as conflicts", () => {
    const list = [occ("holiday", 0, 60, true), occ("call", 9)];
    const candidate = { ...occ("new", 9, 60), eventId: "new" };
    expect(findConflicts(candidate, list).map((o) => o.eventId)).toEqual(["call"]);
    expect(findConflicts({ ...candidate, allDay: true }, list)).toEqual([]);
  });
});

describe("nextRecurrenceDateKey", () => {
  it("recurs from today when the task is overdue", () => {
    expect(nextRecurrenceDateKey("2026-03-01", "daily", "2026-03-10")).toBe("2026-03-11");
    expect(nextRecurrenceDateKey(null, "weekly", "2026-03-10")).toBe("2026-03-17");
  });

  it("recurs from the due date when it is still in the future", () => {
    expect(nextRecurrenceDateKey("2026-03-20", "weekly", "2026-03-10")).toBe("2026-03-27");
    expect(nextRecurrenceDateKey("2026-03-10", "daily", "2026-03-10")).toBe("2026-03-11");
  });

  it("clamps month-end and leap-day recurrences", () => {
    expect(nextRecurrenceDateKey("2026-01-31", "monthly", "2026-01-31")).toBe("2026-02-28");
    expect(nextRecurrenceDateKey("2028-02-29", "yearly", "2028-02-29")).toBe("2029-02-28");
  });
});
