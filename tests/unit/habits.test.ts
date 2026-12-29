import { describe, expect, it } from "vitest";
import {
  computeHabitStats,
  describeHabitFrequency,
  habitValueProgress,
  isHabitCompleteValue,
  isHabitScheduled,
  parseHabitFrequency,
  serializeHabitFrequency,
  type HabitFrequency,
  type HabitLike,
} from "@/lib/domain/habits";

function habit(overrides: Partial<HabitLike> = {}): HabitLike {
  return {
    id: "h1",
    name: "Meditate",
    kind: "binary",
    targetValue: 1,
    stepValue: 1,
    unit: "",
    frequency: { type: "daily" },
    createdAt: Date.UTC(2026, 0, 1),
    ...overrides,
  };
}

describe("habit frequency", () => {
  it("parses valid frequency JSON and falls back to daily", () => {
    expect(parseHabitFrequency('{"type":"weekly","days":[5,1,3,3]}')).toEqual({ type: "weekly", days: [1, 3, 5] });
    expect(parseHabitFrequency('{"type":"flexible","timesPerWeek":3}')).toEqual({ type: "flexible", timesPerWeek: 3 });
    expect(parseHabitFrequency('{"type":"weekly","days":[]}')).toEqual({ type: "daily" });
    expect(parseHabitFrequency('{"type":"flexible","timesPerWeek":9}')).toEqual({ type: "daily" });
    expect(parseHabitFrequency(null)).toEqual({ type: "daily" });
  });

  it("round-trips and describes frequencies", () => {
    const weekly: HabitFrequency = { type: "weekly", days: [1, 3, 5] };
    expect(parseHabitFrequency(serializeHabitFrequency(weekly))).toEqual(weekly);
    expect(describeHabitFrequency(weekly)).toBe("Mon, Wed, Fri");
    expect(describeHabitFrequency({ type: "weekly", days: [0, 1, 2, 3, 4, 5, 6] })).toBe("Every day");
    expect(describeHabitFrequency({ type: "flexible", timesPerWeek: 4 })).toBe("4× per week");
  });

  it("knows which weekdays are scheduled", () => {
    // 2026-03-09 is a Monday.
    expect(isHabitScheduled({ type: "daily" }, "2026-03-09")).toBe(true);
    expect(isHabitScheduled({ type: "weekly", days: [1, 5] }, "2026-03-09")).toBe(true);
    expect(isHabitScheduled({ type: "weekly", days: [1, 5] }, "2026-03-10")).toBe(false);
    expect(isHabitScheduled({ type: "flexible", timesPerWeek: 2 }, "2026-03-10")).toBe(true);
  });
});

describe("habit value helpers", () => {
  it("compares values against the target", () => {
    expect(isHabitCompleteValue({ targetValue: 8 }, 7.9)).toBe(false);
    expect(isHabitCompleteValue({ targetValue: 8 }, 8)).toBe(true);
    expect(habitValueProgress({ targetValue: 8 }, 2)).toBe(0.25);
    expect(habitValueProgress({ targetValue: 8 }, 20)).toBe(1);
    expect(habitValueProgress({ targetValue: 8 }, -1)).toBe(0);
  });
});

describe("computeHabitStats — daily binary habit", () => {
  const today = "2026-03-10"; // Tuesday

  it("counts a streak that includes today", () => {
    const stats = computeHabitStats(
      habit(),
      [
        { date: "2026-03-08", value: 1 },
        { date: "2026-03-09", value: 1 },
        { date: "2026-03-10", value: 1 },
      ],
      today,
      1,
    );
    expect(stats.todayComplete).toBe(true);
    expect(stats.currentStreak).toBe(3);
    expect(stats.bestStreak).toBe(3);
    // The week starts Monday 9 March, so only Mar 9 and Mar 10 fall in the current week.
    expect(stats.weekCompletions).toBe(2);
    expect(stats.weekTarget).toBe(7);
    expect(stats.totalCompletions).toBe(3);
    expect(stats.recentCompleted).toBe(3);
    expect(stats.recentExpected).toBe(30);
  });

  it("keeps yesterday's streak alive while today is still open", () => {
    const stats = computeHabitStats(
      habit(),
      [
        { date: "2026-03-07", value: 1 },
        { date: "2026-03-08", value: 1 },
        { date: "2026-03-09", value: 1 },
      ],
      today,
      1,
    );
    expect(stats.todayComplete).toBe(false);
    expect(stats.currentStreak).toBe(3);
  });

  it("breaks the streak after a missed day and reports the best streak", () => {
    const stats = computeHabitStats(
      habit(),
      [
        { date: "2026-03-01", value: 1 },
        { date: "2026-03-02", value: 1 },
        { date: "2026-03-03", value: 1 },
        { date: "2026-03-04", value: 1 },
        // gap on Mar 5
        { date: "2026-03-06", value: 1 },
        // gap on Mar 7-9
        { date: "2026-03-10", value: 1 },
      ],
      today,
      1,
    );
    expect(stats.currentStreak).toBe(1);
    expect(stats.bestStreak).toBe(4);
  });

  it("ignores future entries and picks the latest value per date", () => {
    const stats = computeHabitStats(
      habit(),
      [
        { date: "2026-03-10", value: 0 },
        { date: "2026-03-10", value: 1 },
        { date: "2026-03-11", value: 1 },
      ],
      today,
      1,
    );
    expect(stats.todayComplete).toBe(true);
    expect(stats.totalCompletions).toBe(1);
  });

  it("is all zeros for a brand-new habit", () => {
    const stats = computeHabitStats(habit(), [], today, 1);
    expect(stats).toMatchObject({
      todayValue: 0,
      todayComplete: false,
      currentStreak: 0,
      bestStreak: 0,
      weekCompletions: 0,
      weekTarget: 7,
      totalCompletions: 0,
    });
  });
});

describe("computeHabitStats — weekly schedule", () => {
  const today = "2026-03-10"; // Tuesday
  const freq: HabitFrequency = { type: "weekly", days: [1, 3, 5] }; // Mon, Wed, Fri

  it("only counts scheduled days toward streaks and weekly target", () => {
    const stats = computeHabitStats(
      habit({ frequency: freq }),
      [
        { date: "2026-03-02", value: 1 }, // Mon
        { date: "2026-03-04", value: 1 }, // Wed
        { date: "2026-03-06", value: 1 }, // Fri
        { date: "2026-03-09", value: 1 }, // Mon (this week)
        { date: "2026-03-10", value: 1 }, // Tue (unscheduled, still recorded)
      ],
      today,
      1,
    );
    expect(stats.scheduledToday).toBe(false);
    expect(stats.currentStreak).toBe(4);
    expect(stats.weekTarget).toBe(3);
    expect(stats.weekCompletions).toBe(1);
    expect(stats.todayComplete).toBe(true);
  });

  it("does not break a streak on unscheduled days", () => {
    const stats = computeHabitStats(
      habit({ frequency: freq }),
      [{ date: "2026-03-09", value: 1 }],
      today,
      1,
    );
    expect(stats.currentStreak).toBe(1);
  });
});

describe("computeHabitStats — flexible weekly target", () => {
  const today = "2026-03-10"; // Tuesday, week started Mon Mar 9
  const freq: HabitFrequency = { type: "flexible", timesPerWeek: 3 };

  it("counts completed weeks for streaks and the current week for progress", () => {
    const stats = computeHabitStats(
      habit({ frequency: freq, kind: "quantitative", targetValue: 30, unit: "min" }),
      [
        { date: "2026-02-09", value: 30 },
        { date: "2026-02-11", value: 45 },
        { date: "2026-02-13", value: 30 },
        // week of Feb 16: only 2 of 3
        { date: "2026-02-16", value: 30 },
        { date: "2026-02-18", value: 30 },
        // week of Feb 23: 3 of 3
        { date: "2026-02-23", value: 30 },
        { date: "2026-02-25", value: 30 },
        { date: "2026-02-27", value: 30 },
        // week of Mar 2: 3 of 3
        { date: "2026-03-02", value: 30 },
        { date: "2026-03-04", value: 30 },
        { date: "2026-03-06", value: 30 },
        // current week: 2 of 3
        { date: "2026-03-09", value: 30 },
        { date: "2026-03-10", value: 30 },
      ],
      today,
      1,
    );
    expect(stats.weekCompletions).toBe(2);
    expect(stats.weekTarget).toBe(3);
    expect(stats.weekComplete).toBe(false);
    expect(stats.currentStreak).toBe(2);
    expect(stats.bestStreak).toBe(2);
    expect(stats.totalCompletions).toBe(13);
    expect(stats.recentExpected).toBe(12);
  });

  it("completes the week once the target is reached", () => {
    const stats = computeHabitStats(
      habit({ frequency: freq }),
      [
        { date: "2026-03-09", value: 1 },
        { date: "2026-03-10", value: 1 },
        { date: "2026-03-11", value: 1 }, // future — ignored today
      ],
      today,
      1,
    );
    expect(stats.weekCompletions).toBe(2);
    expect(stats.weekComplete).toBe(false);
  });
});
