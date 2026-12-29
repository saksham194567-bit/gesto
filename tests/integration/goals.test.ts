import { beforeEach, describe, expect, it } from "vitest";
import {
  addMilestone,
  createGoal,
  deleteGoal,
  deleteMilestone,
  getGoal,
  listGoals,
  updateGoal,
  updateMilestone,
} from "@/lib/server/services/goals";
import { createTask, updateTask } from "@/lib/server/services/tasks";
import { createUser, expectApiError, freshDb } from "./helpers";

let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("goals@example.com")).id;
  otherId = (await createUser("goals-other@example.com")).id;
});

describe("milestone-based goals", () => {
  it("derives progress from milestones and auto-completes the goal", () => {
    const goal = createGoal(userId, { title: "Launch Gesto", category: "Career", targetDate: "2026-06-01" });
    expect(goal).toMatchObject({ status: "active", progressMode: "milestones", progress: { percent: 0, totalMilestones: 0, detail: "No milestones yet" } });

    let cur = addMilestone(userId, goal.id, { title: "Design", dueDate: "2026-04-01" });
    cur = addMilestone(userId, cur.id, { title: "Build" });
    cur = addMilestone(userId, cur.id, { title: "Launch" });
    expect(cur.milestones.map((m) => m.title)).toEqual(["Design", "Build", "Launch"]);
    expect(cur.progress).toMatchObject({ percent: 0, completedMilestones: 0, totalMilestones: 3 });

    cur = updateMilestone(userId, cur.milestones[0].id, { completed: true }, 5_000);
    expect(cur.progress.percent).toBe(33);
    expect(cur.status).toBe("active");
    expect(cur.completedAt).toBeNull();

    cur = updateMilestone(userId, cur.milestones[1].id, { completed: true }, 6_000);
    expect(cur.progress.percent).toBe(67);
    cur = updateMilestone(userId, cur.milestones[2].id, { completed: true }, 7_000);
    expect(cur.progress.percent).toBe(100);
    expect(cur.status).toBe("completed");
    expect(cur.completedAt).toBe(7_000);

    // Un-completing a milestone reopens the goal (completed history is cleared)
    cur = updateMilestone(userId, cur.milestones[2].id, { completed: false }, 8_000);
    expect(cur.status).toBe("active");
    expect(cur.completedAt).toBeNull();
    expect(cur.progress.percent).toBe(67);
  });

  it("reopens a completed goal when a milestone is deleted", () => {
    const goal = createGoal(userId, { title: "Certify" });
    let cur = addMilestone(userId, goal.id, { title: "Exam" });
    cur = updateMilestone(userId, cur.milestones[0].id, { completed: true }, 1_000);
    expect(cur.status).toBe("completed");
    cur = deleteMilestone(userId, cur.milestones[0].id, 2_000);
    expect(cur.status).toBe("active");
    expect(cur.progress.percent).toBe(0);
  });
});

describe("metric goals", () => {
  it("requires a target value", () => {
    expect(() => createGoal(userId, { title: "Read", progressMode: "metric" })).toThrowError(/target/i);
    expect(() => updateGoal(userId, createGoal(userId, { title: "Weight" }).id, { progressMode: "metric" })).toThrowError(/target/i);
  });

  it("tracks current vs target and completes at 100%", () => {
    const goal = createGoal(userId, { title: "Read books", progressMode: "metric", targetValue: 12, metricUnit: "books", currentValue: 3 });
    expect(goal.progress).toMatchObject({ percent: 25, detail: "3 / 12" });

    let cur = updateGoal(userId, goal.id, { currentValue: 11 }, 1_000);
    expect(cur.progress.percent).toBe(92);
    expect(cur.status).toBe("active");

    cur = updateGoal(userId, goal.id, { currentValue: 12 }, 2_000);
    expect(cur.progress.percent).toBe(100);
    expect(cur.status).toBe("completed");
    expect(cur.completedAt).toBe(2_000);

    // Lowering the value reopens it
    cur = updateGoal(userId, goal.id, { currentValue: 10 }, 3_000);
    expect(cur.status).toBe("active");
    expect(cur.completedAt).toBeNull();
  });

  it("respects explicit status changes (pause, archive, manual complete)", () => {
    const goal = createGoal(userId, { title: "Side project", progressMode: "metric", targetValue: 10, currentValue: 0 });
    const paused = updateGoal(userId, goal.id, { status: "paused" });
    expect(paused.status).toBe("paused");
    // Progress updates do not auto-complete or reopen a paused goal
    const stillPaused = updateGoal(userId, goal.id, { currentValue: 10 });
    expect(stillPaused.status).toBe("paused");
    expect(stillPaused.progress.percent).toBe(100);

    const archived = updateGoal(userId, goal.id, { status: "archived" });
    expect(archived.status).toBe("archived");
    const manual = updateGoal(userId, goal.id, { status: "completed" }, 4_000);
    expect(manual.status).toBe("completed");
    expect(manual.completedAt).toBe(4_000);
  });
});

describe("goal listing, search, filtering and linked tasks", () => {
  beforeEach(() => {
    const a = createGoal(userId, { title: "Run a marathon", category: "Health", targetDate: "2026-10-01", progressMode: "metric", targetValue: 42, currentValue: 21 }, 100);
    // Completed through its milestones so its progress is a real 100%.
    const b = createGoal(userId, { title: "Publish book", category: "Creative", status: "active" }, 200);
    let withMs = addMilestone(userId, b.id, { title: "Draft" });
    withMs = addMilestone(userId, withMs.id, { title: "Publish" });
    updateMilestone(userId, withMs.milestones[0].id, { completed: true }, 250);
    updateMilestone(userId, withMs.milestones[1].id, { completed: true }, 300);
    createGoal(userId, { title: "Learn Rust", category: "Learning", status: "paused" }, 400);
    const task = createTask(userId, { title: "Buy running shoes", goalId: a.id });
    createTask(userId, { title: "Draft outline", goalId: a.id });
    updateTask(userId, task.id, { status: "done" });
  });

  it("lists with derived progress and linked task counts", () => {
    const all = listGoals(userId, {});
    expect(all.goals).toHaveLength(3);
    expect(all.categories).toEqual(["Creative", "Health", "Learning"]);
    const marathon = all.goals.find((g) => g.title === "Run a marathon")!;
    expect(marathon.progress.percent).toBe(50);
    expect(marathon.linkedTasks).toEqual({ total: 2, done: 1 });
  });

  it("filters by status, category and text", () => {
    expect(listGoals(userId, { status: "active" }).goals.map((g) => g.title)).toEqual(["Run a marathon"]);
    expect(listGoals(userId, { status: "completed,paused" }).goals).toHaveLength(2);
    expect(listGoals(userId, { category: "health" }).goals.map((g) => g.title)).toEqual(["Run a marathon"]);
    expect(listGoals(userId, { q: "rust" }).goals.map((g) => g.title)).toEqual(["Learn Rust"]);
  });

  it("sorts by progress, target date, title and creation", () => {
    expect(listGoals(userId, { sort: "progress_asc" }).goals[0].progress.percent).toBe(0);
    expect(listGoals(userId, { sort: "progress" }).goals[0].title).toBe("Publish book");
    expect(listGoals(userId, { sort: "target" }).goals[0].title).toBe("Run a marathon");
    expect(listGoals(userId, { sort: "title" }).goals.map((g) => g.title)).toEqual(["Learn Rust", "Publish book", "Run a marathon"]);
    expect(listGoals(userId, { sort: "created" }).goals.map((g) => g.title)).toEqual(["Learn Rust", "Publish book", "Run a marathon"]);
  });

  it("deletes a goal and its milestones", () => {
    const goal = createGoal(userId, { title: "Temporary" });
    const withMs = addMilestone(userId, goal.id, { title: "Step 1" });
    deleteGoal(userId, goal.id);
    expect(() => getGoal(userId, goal.id)).toThrowError(/not found/i);
    expect(() => updateMilestone(userId, withMs.milestones[0].id, { completed: true })).toThrowError(/not found/i);
  });
});
