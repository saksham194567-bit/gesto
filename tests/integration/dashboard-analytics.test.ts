import { beforeEach, describe, expect, it } from "vitest";
import { getDashboard } from "@/lib/server/services/dashboard";
import { getAnalytics, resolveRange } from "@/lib/server/services/analytics";
import { completeTask, createTask } from "@/lib/server/services/tasks";
import { createEvent } from "@/lib/server/services/events";
import { createHabit, recordHabitEntry } from "@/lib/server/services/habits";
import { addMilestone, createGoal, updateMilestone } from "@/lib/server/services/goals";
import { createNote } from "@/lib/server/services/notes";
import { addMindMapNode, createMindMap } from "@/lib/server/services/mindmaps";
import { createUser, freshDb } from "./helpers";

const NOW = Date.UTC(2026, 2, 10, 12, 0); // Tuesday 2026-03-10 12:00 UTC
let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("dash@example.com")).id;
  otherId = (await createUser("dash-other@example.com")).id;
});

function seed() {
  const doneToday = createTask(userId, { title: "Finish report", dueDate: "2026-03-10", dueTime: "09:00", priority: "high" }, NOW);
  completeTask(userId, doneToday.id, NOW);
  createTask(userId, { title: "Review notes", dueDate: "2026-03-10", priority: "medium" }, NOW);
  createTask(userId, { title: "Pay invoice", dueDate: "2026-03-05", priority: "urgent" }, NOW); // overdue
  createTask(userId, { title: "Plan sprint", dueDate: "2026-03-15", priority: "low" }, NOW); // upcoming
  createTask(userId, { title: "Old done task", dueDate: "2026-03-01", status: "done", priority: "low" }, NOW);

  const habit = createHabit(userId, { name: "Meditate", icon: "sparkles" }, NOW);
  recordHabitEntry(userId, habit.id, { date: "2026-03-10", value: 1 }, NOW);

  const goal = createGoal(userId, { title: "Read 10 books", progressMode: "metric", targetValue: 10, currentValue: 4, category: "Learning" }, NOW);
  const msGoal = createGoal(userId, { title: "Launch site", category: "Career" }, NOW);
  // Two milestones so completing one leaves the goal active at 50%.
  let withMs = addMilestone(userId, msGoal.id, { title: "Design" });
  withMs = addMilestone(userId, withMs.id, { title: "Build" });
  updateMilestone(userId, withMs.milestones[0].id, { completed: true }, NOW);

  createNote(userId, { title: "Launch checklist", content: "Ship the thing" }, NOW);
  const map = createMindMap(userId, { title: "Ideas map" }, NOW);
  addMindMapNode(userId, map.id, { parentId: map.nodes[0].id, title: "Branch one" });

  createEvent(userId, { title: "Deep work", allDay: false, startsAt: Date.UTC(2026, 2, 10, 9), endsAt: Date.UTC(2026, 2, 10, 10, 30), timezone: "UTC" }, NOW);
  createEvent(userId, { title: "Holiday", allDay: true, startsAt: Date.UTC(2026, 2, 10, 12), endsAt: Date.UTC(2026, 2, 10, 13), timezone: "UTC" }, NOW);

  // Data belonging to another user that must never leak in.
  createTask(otherId, { title: "Foreign task", dueDate: "2026-03-10" }, NOW);
  createHabit(otherId, { name: "Foreign habit" }, NOW);
  createGoal(otherId, { title: "Foreign goal" }, NOW);
  createNote(otherId, { title: "Foreign note" }, NOW);
  createEvent(otherId, { title: "Foreign event", allDay: false, startsAt: Date.UTC(2026, 2, 10, 9), endsAt: Date.UTC(2026, 2, 10, 10) }, NOW);
  return { doneToday, goal, msGoal };
}

describe("dashboard", () => {
  it("returns real empty states for a new user", () => {
    const dash = getDashboard(userId, NOW);
    expect(dash.today).toBe("2026-03-10");
    expect(dash.focus).toEqual({ tasks: [], total: 0, completed: 0, overdue: 0, percent: 0 });
    expect(dash.upcoming).toEqual([]);
    expect(dash.allOpenCount).toBe(0);
    expect(dash.totalTaskCount).toBe(0);
    expect(dash.habits).toEqual([]);
    expect(dash.goals).toEqual([]);
    expect(dash.notes).toEqual([]);
    expect(dash.mindMap).toBeNull();
    expect(dash.activity).toEqual({});
  });

  it("derives every value from the user's persisted records only", () => {
    seed();
    const dash = getDashboard(userId, NOW);

    // Focus = open tasks first (overdue then today), completed ones last
    expect(dash.focus.tasks.map((t) => t.title)).toEqual(["Pay invoice", "Review notes", "Finish report"]);
    expect(dash.focus.tasks[2].status).toBe("done");
    expect(dash.focus.total).toBe(3);
    expect(dash.focus.completed).toBe(1);
    expect(dash.focus.overdue).toBe(1);
    expect(dash.focus.percent).toBe(33);

    expect(dash.upcoming.map((t) => t.title)).toEqual(["Plan sprint"]);
    expect(dash.allOpenCount).toBe(3);
    expect(dash.totalTaskCount).toBe(5);

    expect(dash.habits).toHaveLength(1);
    expect(dash.habits[0].name).toBe("Meditate");
    expect(dash.habits[0].stats.todayComplete).toBe(true);
    expect(dash.habits[0].entries.map((e) => e.date)).toEqual(["2026-03-10"]);

    expect(dash.goals.map((g) => g.title).sort()).toEqual(["Launch site", "Read 10 books"]);
    expect(dash.goals.find((g) => g.title === "Read 10 books")?.progress.percent).toBe(40);
    expect(dash.goals.find((g) => g.title === "Launch site")?.progress.percent).toBe(50);

    expect(dash.notes.map((n) => n.title)).toEqual(["Launch checklist"]);
    expect(dash.mindMap?.summary.title).toBe("Ideas map");
    expect(dash.mindMap?.nodes).toHaveLength(2);

    // Calendar activity for the month grid includes today's 2 events + 2 due tasks
    expect(dash.activity["2026-03-10"]).toEqual({ events: 2, tasks: 2 });
    expect(dash.activity["2026-03-05"]).toEqual({ events: 0, tasks: 1 });
  });
});

describe("analytics", () => {
  it("resolves the four ranges deterministically", () => {
    expect(resolveRange("7d", "2026-03-10")).toMatchObject({ from: "2026-03-04", to: "2026-03-10", bucket: "day" });
    expect(resolveRange("30d", "2026-03-10")).toMatchObject({ from: "2026-02-09", to: "2026-03-10", bucket: "day" });
    expect(resolveRange("90d", "2026-03-10")).toMatchObject({ from: "2025-12-11", to: "2026-03-10", bucket: "day" });
    const year = resolveRange("12m", "2026-03-10");
    expect(year).toMatchObject({ from: "2025-04-01", to: "2026-03-10", bucket: "month" });
  });

  it("returns zeros and nulls for a brand-new user", () => {
    const a = getAnalytics(userId, "30d", NOW);
    expect(a.range.key).toBe("30d");
    expect(a.summary).toEqual({
      tasksCompleted: 0,
      tasksCreated: 0,
      openTasks: 0,
      overdueTasks: 0,
      overdueRate: null,
      habitRate: null,
      goalAvgProgress: null,
      activeGoals: 0,
      completedGoals: 0,
      eventsInRange: 0,
      scheduledMinutes: 0,
    });
    expect(a.buckets).toHaveLength(30);
    expect(a.habits).toEqual([]);
    expect(a.goals).toEqual([]);
    expect(a.upcomingDeadlines).toEqual([]);
    expect(a.definitions).toHaveLength(6);
  });

  it("computes summary metrics and buckets from persisted data", () => {
    seed();
    const a = getAnalytics(userId, "30d", NOW);

    expect(a.summary.tasksCompleted).toBe(2); // Finish report + Old done task
    expect(a.summary.tasksCreated).toBe(5);
    expect(a.summary.openTasks).toBe(3);
    expect(a.summary.overdueTasks).toBe(1);
    expect(a.summary.overdueRate).toBeCloseTo(1 / 3);
    // Daily habit: 1 completion / 30 scheduled days
    expect(a.summary.habitRate).toBeCloseTo(1 / 30);
    expect(a.summary.goalAvgProgress).toBe(45); // (40 + 50) / 2
    expect(a.summary.activeGoals).toBe(2);
    expect(a.summary.completedGoals).toBe(0);
    expect(a.summary.eventsInRange).toBe(2);
    expect(a.summary.scheduledMinutes).toBe(90);

    const today = a.buckets[a.buckets.length - 1];
    expect(today.key).toBe("2026-03-10");
    expect(today.tasksCompleted).toBe(2);
    expect(today.tasksCreated).toBe(5);
    expect(today.habitCompletions).toBe(1);
    expect(today.events).toBe(2);

    expect(a.tasksByPriority.find((p) => p.priority === "urgent")).toEqual({ priority: "urgent", open: 1, completedInRange: 0 });
    expect(a.habits).toHaveLength(1);
    expect(a.habits[0]).toMatchObject({ name: "Meditate", completions: 1, expected: 30, currentStreak: 1, archived: false });
    expect(a.goals.map((g) => g.title).sort()).toEqual(["Launch site", "Read 10 books"]);

    // Upcoming deadlines (today → next 14 days), sorted by date then time then kind.
    expect(a.upcomingDeadlines.map((d) => `${d.kind}:${d.title}`)).toEqual([
      "task:Review notes",
      "event:Holiday",
      "event:Deep work",
      "task:Plan sprint",
    ]);
  });

  it("never includes another user's records", () => {
    seed();
    const theirs = getAnalytics(otherId, "30d", NOW);
    expect(theirs.summary.tasksCreated).toBe(1);
    expect(theirs.summary.tasksCompleted).toBe(0);
    expect(theirs.habits.map((h) => h.name)).toEqual(["Foreign habit"]);
    expect(theirs.goals.map((g) => g.title)).toEqual(["Foreign goal"]);
    expect(theirs.summary.eventsInRange).toBe(1);
  });

  it("buckets by month for the 12 month range", () => {
    seed();
    const a = getAnalytics(userId, "12m", NOW);
    expect(a.buckets).toHaveLength(12);
    expect(a.buckets[0].key).toBe("2025-04");
    expect(a.buckets[11].key).toBe("2026-03");
    expect(a.range.bucket).toBe("month");
    const march = a.buckets[11];
    expect(march.from).toBe("2026-03-01");
    expect(march.to).toBe("2026-03-10");
    expect(march.tasksCompleted).toBe(2);
    expect(march.events).toBe(2);

    const week = getAnalytics(userId, "7d", NOW);
    expect(week.buckets).toHaveLength(7);
    expect(week.buckets[0].key).toBe("2026-03-04");
    expect(week.summary.tasksCompleted).toBe(2);
    // Habit rate over 7 days: 1/7
    expect(week.summary.habitRate).toBeCloseTo(1 / 7);
  });

  it("handles goals and habits with no schedule completion", () => {
    createHabit(userId, { name: "Weekly run", frequency: { type: "weekly", days: [1] } }, NOW); // Mondays only
    const a = getAnalytics(userId, "7d", NOW);
    // 2026-03-04..2026-03-10 contains one Monday (Mar 9)
    expect(a.habits[0].expected).toBe(1);
    expect(a.habits[0].completions).toBe(0);
    expect(a.summary.habitRate).toBe(0);
  });
});
