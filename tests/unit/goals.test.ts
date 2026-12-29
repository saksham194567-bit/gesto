import { describe, expect, it } from "vitest";
import { computeGoalProgress, goalTargetReached } from "@/lib/domain/goals";

describe("milestone-based goal progress", () => {
  const goal = { progressMode: "milestones" as const, targetValue: null, currentValue: 0 };

  it("is 0 when there are no milestones", () => {
    expect(computeGoalProgress(goal, [])).toEqual({
      percent: 0,
      completedMilestones: 0,
      totalMilestones: 0,
      detail: "No milestones yet",
    });
  });

  it("derives the percentage from completed milestones", () => {
    const progress = computeGoalProgress(goal, [
      { completedAt: 1000 },
      { completedAt: null },
      { completedAt: null },
    ]);
    expect(progress.percent).toBe(33);
    expect(progress.detail).toBe("1 of 3 milestones");
  });

  it("reaches 100% only when every milestone is complete", () => {
    expect(goalTargetReached(goal, [{ completedAt: 1 }, { completedAt: 2 }])).toBe(true);
    expect(goalTargetReached(goal, [{ completedAt: 1 }, { completedAt: null }])).toBe(false);
    expect(goalTargetReached(goal, [])).toBe(false);
  });
});

describe("metric goal progress", () => {
  const goal = (targetValue: number | null, currentValue: number) => ({
    progressMode: "metric" as const,
    targetValue,
    currentValue,
  });

  it("computes the ratio and caps at 100%", () => {
    expect(computeGoalProgress(goal(20, 12), []).percent).toBe(60);
    expect(computeGoalProgress(goal(20, 12), []).detail).toBe("12 / 20");
    expect(computeGoalProgress(goal(20, 25), []).percent).toBe(100);
    expect(computeGoalProgress(goal(20, 0), []).percent).toBe(0);
  });

  it("never rounds 99.x% up to a misleading 100%", () => {
    expect(computeGoalProgress(goal(1000, 999), []).percent).toBe(99);
    expect(goalTargetReached(goal(1000, 999), [])).toBe(false);
  });

  it("handles missing or invalid targets gracefully", () => {
    expect(computeGoalProgress(goal(null, 5), []).percent).toBe(0);
    expect(goalTargetReached(goal(null, 5), [])).toBe(false);
    expect(computeGoalProgress(goal(0, 5), []).percent).toBe(0);
  });

  it("formats fractional progress without trailing zeros", () => {
    expect(computeGoalProgress(goal(10, 2.5), []).detail).toBe("2.5 / 10");
  });
});
