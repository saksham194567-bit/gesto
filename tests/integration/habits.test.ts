import { beforeEach, describe, expect, it } from "vitest";
import {
  createHabit,
  deleteHabit,
  deleteHabitEntry,
  getHabitWithStats,
  listHabits,
  recordHabitEntry,
  updateHabit,
} from "@/lib/server/services/habits";
import { updatePreferences } from "@/lib/server/services/auth-service";
import { createUser, expectApiError, freshDb } from "./helpers";

let userId: string;
let otherId: string;
const NOW = Date.UTC(2026, 2, 10, 12, 0); // 2026-03-10 UTC

beforeEach(async () => {
  freshDb();
  userId = (await createUser("habits@example.com")).id;
  otherId = (await createUser("habits-other@example.com")).id;
});

describe("habit CRUD and archive", () => {
  it("creates a binary habit with defaults", () => {
    const h = createHabit(userId, { name: "Meditate" }, NOW);
    expect(h).toMatchObject({ name: "Meditate", kind: "binary", targetValue: 1, unit: "", frequency: { type: "daily" }, archivedAt: null });
    expect(h.stats.todayComplete).toBe(false);
    expect(h.stats.currentStreak).toBe(0);
  });

  it("creates a quantitative habit with target, unit, step and weekly schedule", () => {
    const h = createHabit(
      userId,
      { name: "Run", kind: "quantitative", targetValue: 5, unit: "km", stepValue: 0.5, color: "sky", icon: "footprints", frequency: { type: "weekly", days: [1, 3, 5] } },
      NOW,
    );
    expect(h).toMatchObject({ kind: "quantitative", targetValue: 5, unit: "km", stepValue: 0.5, color: "sky", icon: "footprints" });
    expect(h.frequency).toEqual({ type: "weekly", days: [1, 3, 5] });
  });

  it("updates fields and switches kind", () => {
    const h = createHabit(userId, { name: "Water" }, NOW);
    const q = updateHabit(userId, h.id, { kind: "quantitative", targetValue: 8, unit: "glasses", stepValue: 1, name: "Hydrate" }, NOW + 10);
    expect(q).toMatchObject({ name: "Hydrate", kind: "quantitative", targetValue: 8, unit: "glasses" });
    const back = updateHabit(userId, h.id, { kind: "binary" }, NOW + 20);
    expect(back).toMatchObject({ kind: "binary", targetValue: 1, unit: "" });
  });

  it("archives and restores a habit", () => {
    const h = createHabit(userId, { name: "Read" }, NOW);
    const archived = updateHabit(userId, h.id, { archived: true }, NOW + 100);
    expect(archived.archivedAt).toBe(NOW + 100);
    expect(listHabits(userId, { now: NOW }).habits).toHaveLength(0);
    expect(listHabits(userId, { includeArchived: true, now: NOW }).habits).toHaveLength(1);
    // Archived habits reject new entries
    return expectApiError(
      Promise.resolve().then(() => recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 1 }, NOW)),
      400,
      "habit_archived",
    ).then(() => {
      const restored = updateHabit(userId, h.id, { archived: false }, NOW + 200);
      expect(restored.archivedAt).toBeNull();
    });
  });

  it("deletes a habit and its entries", () => {
    const h = createHabit(userId, { name: "Journal" }, NOW);
    recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 1 }, NOW);
    deleteHabit(userId, h.id);
    expect(() => getHabitWithStats(userId, h.id, NOW)).toThrowError(/not found/i);
    expect(listHabits(userId, { now: NOW }).habits).toHaveLength(0);
  });
});

describe("habit entries, corrections and derived stats", () => {
  it("sets, increments, corrects and clears quantitative entries", () => {
    const h = createHabit(userId, { name: "Water", kind: "quantitative", targetValue: 8, unit: "glasses", stepValue: 2 }, NOW);

    let cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", delta: 2 }, NOW);
    expect(cur.entries.find((e) => e.date === "2026-03-10")?.value).toBe(2);
    expect(cur.stats.todayProgress).toBeCloseTo(0.25);
    expect(cur.stats.todayComplete).toBe(false);

    cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", delta: 4 }, NOW);
    expect(cur.entries.find((e) => e.date === "2026-03-10")?.value).toBe(6);

    // Correction: set an absolute value
    cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 9 }, NOW);
    expect(cur.entries.find((e) => e.date === "2026-03-10")?.value).toBe(9);
    expect(cur.stats.todayComplete).toBe(true);

    // Setting to zero removes the row
    cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 0 }, NOW);
    expect(cur.entries.some((e) => e.date === "2026-03-10")).toBe(false);
    expect(cur.stats.todayComplete).toBe(false);
  });

  it("computes streaks from persisted history and reacts to corrections", () => {
    const h = createHabit(userId, { name: "Meditate" }, NOW);
    recordHabitEntry(userId, h.id, { date: "2026-03-08", value: 1 }, NOW);
    recordHabitEntry(userId, h.id, { date: "2026-03-09", value: 1 }, NOW);
    let cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 1 }, NOW);
    expect(cur.stats.currentStreak).toBe(3);
    expect(cur.stats.bestStreak).toBe(3);
    expect(cur.stats.totalCompletions).toBe(3);

    // Correcting a missed day retroactively rebuilds the streak
    cur = recordHabitEntry(userId, h.id, { date: "2026-03-07", value: 1 }, NOW);
    expect(cur.stats.currentStreak).toBe(4);

    // Removing a past day breaks it
    cur = deleteHabitEntry(userId, h.id, "2026-03-08", NOW);
    // Remaining run: Mar 9 + Mar 10 → streak 2, which is also the best.
    expect(cur.stats.currentStreak).toBe(2);
    expect(cur.stats.bestStreak).toBe(2);
  });

  it("rejects future dates", async () => {
    const h = createHabit(userId, { name: "Stretch" }, NOW);
    await expectApiError(Promise.resolve().then(() => recordHabitEntry(userId, h.id, { date: "2026-03-11", value: 1 }, NOW)), 400);
    expect(getHabitWithStats(userId, h.id, NOW).entries).toHaveLength(0);
  });

  it("treats binary entries as 0/1", () => {
    const h = createHabit(userId, { name: "No sugar" }, NOW);
    let cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 5 }, NOW);
    expect(cur.entries[0].value).toBe(1);
    cur = recordHabitEntry(userId, h.id, { date: "2026-03-10", delta: -1 }, NOW);
    expect(cur.entries).toHaveLength(0);
  });

  it("summarises flexible weekly habits", () => {
    const h = createHabit(userId, { name: "Gym", kind: "quantitative", targetValue: 30, unit: "min", frequency: { type: "flexible", timesPerWeek: 3 } }, NOW);
    recordHabitEntry(userId, h.id, { date: "2026-03-09", value: 30 }, NOW);
    recordHabitEntry(userId, h.id, { date: "2026-03-10", value: 30 }, NOW);
    const cur = getHabitWithStats(userId, h.id, NOW);
    expect(cur.stats.weekCompletions).toBe(2);
    expect(cur.stats.weekTarget).toBe(3);
    expect(cur.stats.weekComplete).toBe(false);
  });

  it("uses the user's timezone to decide what 'today' is", () => {
    // 2026-03-10T20:00Z is already 2026-03-11 01:30 in Asia/Kolkata.
    updatePreferences(userId, { timezone: "Asia/Kolkata" });
    const h = createHabit(userId, { name: "Late", kind: "binary" }, NOW);
    const nowLate = Date.UTC(2026, 2, 10, 20, 0);
    const res = recordHabitEntry(userId, h.id, { date: "2026-03-11", value: 1 }, nowLate);
    expect(res.stats.todayComplete).toBe(true);
    expect(listHabits(userId, { now: nowLate }).today).toBe("2026-03-11");
  });
});
