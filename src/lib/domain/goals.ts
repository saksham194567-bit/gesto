/**
 * Goal progress calculations. Progress is always derived from persisted
 * milestone / metric records — never stored as a mutable percentage.
 */
export type GoalMode = "milestones" | "metric";
export type GoalStatus = "active" | "paused" | "completed" | "archived";

export const GOAL_STATUSES: GoalStatus[] = ["active", "paused", "completed", "archived"];
export const GOAL_MODES: GoalMode[] = ["milestones", "metric"];
export const GOAL_CATEGORY_SUGGESTIONS = [
  "Personal",
  "Career",
  "Health",
  "Finance",
  "Learning",
  "Creative",
  "Relationships",
  "Other",
];

export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
};

export interface GoalLike {
  progressMode: GoalMode;
  targetValue: number | null;
  currentValue: number;
}

export interface MilestoneLike {
  completedAt: number | null;
}

export interface GoalProgress {
  /** Integer 0–100. */
  percent: number;
  completedMilestones: number;
  totalMilestones: number;
  /** Human readable derivation, e.g. "3 of 5 milestones" or "12 / 20 books". */
  detail: string;
}

export function computeGoalProgress(goal: GoalLike, milestones: MilestoneLike[]): GoalProgress {
  const total = milestones.length;
  const done = milestones.filter((m) => m.completedAt !== null).length;

  if (goal.progressMode === "metric") {
    const target = Number(goal.targetValue);
    const current = Number(goal.currentValue);
    let percent = 0;
    if (Number.isFinite(target) && target > 0 && Number.isFinite(current) && current > 0) {
      const ratio = current / target;
      percent = ratio >= 1 ? 100 : Math.max(0, Math.min(99, Math.round(ratio * 100)));
    }
    const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
    return {
      percent,
      completedMilestones: done,
      totalMilestones: total,
      detail:
        Number.isFinite(target) && target > 0
          ? `${fmt(Math.max(0, current))} / ${fmt(target)}`
          : "No target set",
    };
  }

  // Milestone-based: completed ÷ total, 0 when there are no milestones yet.
  const percent = total === 0 ? 0 : Math.max(0, Math.min(100, Math.round((done / total) * 100)));
  return {
    percent,
    completedMilestones: done,
    totalMilestones: total,
    detail: total === 0 ? "No milestones yet" : `${done} of ${total} milestones`,
  };
}

/** Whether the goal's measurable/milestone target has been fully reached. */
export function goalTargetReached(goal: GoalLike, milestones: MilestoneLike[]): boolean {
  if (goal.progressMode === "metric") {
    const target = Number(goal.targetValue);
    return Number.isFinite(target) && target > 0 && Number(goal.currentValue) >= target;
  }
  return milestones.length > 0 && milestones.every((m) => m.completedAt !== null);
}
