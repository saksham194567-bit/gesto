import { beforeEach, describe, expect, it } from "vitest";
import {
  bulkTasks,
  completeTask,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  reopenTask,
  updateTask,
} from "@/lib/server/services/tasks";
import { createGoal, deleteGoal } from "@/lib/server/services/goals";
import { getDb } from "@/lib/server/db";
import { createUser, expectApiError, freshDb } from "./helpers";

let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("owner@example.com")).id;
  otherId = (await createUser("other@example.com")).id;
});

describe("task CRUD", () => {
  it("creates, reads, updates and deletes a task", () => {
    const task = createTask(userId, {
      title: "Write the brief",
      description: "Two pages",
      priority: "high",
      dueDate: "2026-03-12",
      dueTime: "09:30",
      category: " Work ",
    });
    expect(task).toMatchObject({
      title: "Write the brief",
      description: "Two pages",
      status: "todo",
      priority: "high",
      dueDate: "2026-03-12",
      dueTime: "09:30",
      category: "Work",
      completedAt: null,
      recurrence: null,
    });

    const updated = updateTask(userId, task.id, { title: "Write the brief v2", status: "in_progress", priority: "urgent" });
    expect(updated.title).toBe("Write the brief v2");
    expect(updated.status).toBe("in_progress");
    expect(updated.priority).toBe("urgent");
    expect(updated.updatedAt).toBeGreaterThan(task.updatedAt);

    deleteTask(userId, task.id);
    expect(() => getTask(userId, task.id)).toThrow();
    expect(listTasks(userId, {}).tasks).toHaveLength(0);
  });

  it("requires a due date before a due time and clears time when the date is removed", () => {
    expect(() => createTask(userId, { title: "Bad", dueTime: "09:00" })).toThrowError(/due date/i);
    const task = createTask(userId, { title: "Timed", dueDate: "2026-03-12", dueTime: "09:00" });
    const cleared = updateTask(userId, task.id, { dueDate: null });
    expect(cleared.dueDate).toBeNull();
    expect(cleared.dueTime).toBeNull();
  });

  it("tracks completion and reopening timestamps", () => {
    const task = createTask(userId, { title: "Ship" }, 1_000);
    const done = updateTask(userId, task.id, { status: "done" }, 2_000);
    expect(done.completedAt).toBe(2_000);
    const reopened = reopenTask(userId, task.id, 3_000);
    expect(reopened.status).toBe("todo");
    expect(reopened.completedAt).toBeNull();
    // Reopening a task that isn't done is a no-op
    expect(reopenTask(userId, task.id, 4_000).updatedAt).toBe(reopened.updatedAt);
  });

  it("rejects stale writes when baseUpdatedAt does not match", async () => {
    const task = createTask(userId, { title: "Original" }, 1_000);
    const first = updateTask(userId, task.id, { title: "First edit" }, 2_000);
    await expectApiError(
      Promise.resolve().then(() => updateTask(userId, task.id, { title: "Second edit", baseUpdatedAt: task.updatedAt })),
      409,
      "stale_write",
    );
    const current = getTask(userId, task.id);
    expect(current.title).toBe("First edit");
    // Matching the latest timestamp succeeds.
    const ok = updateTask(userId, task.id, { title: "Third edit", baseUpdatedAt: first.updatedAt }, 3_000);
    expect(ok.title).toBe("Third edit");
  });

  it("links tasks to the user's own goals only", () => {
    const goal = createGoal(userId, { title: "Run a marathon" });
    const task = createTask(userId, { title: "Buy shoes", goalId: goal.id });
    expect(task.goalId).toBe(goal.id);
    expect(task.goalTitle).toBe("Run a marathon");

    const otherGoal = createGoal(otherId, { title: "Theirs" });
    expect(() => createTask(userId, { title: "Sneaky", goalId: otherGoal.id })).toThrowError(/goal/i);
    expect(() => updateTask(userId, task.id, { goalId: otherGoal.id })).toThrowError(/goal/i);

    // Deleting the goal unlinks the task instead of deleting it.
    deleteGoal(userId, goal.id);
    const after = getTask(userId, task.id);
    expect(after.goalId).toBeNull();
    expect(after.goalTitle).toBeNull();
  });

  it("creates idempotently when a client supplies an existing id", () => {
    const id = crypto.randomUUID();
    const first = createTask(userId, { id, title: "Offline task" });
    expect(first.id).toBe(id);
    expect(() => createTask(userId, { id, title: "Offline task" })).toThrowError(/already exists/i);
  });
});

describe("task listing, filters, search and sort", () => {
  beforeEach(() => {
    createTask(userId, { title: "Alpha report", category: "Work", priority: "urgent", dueDate: "2026-03-10", dueTime: "09:00" }, 100);
    createTask(userId, { title: "Beta groceries", category: "Errands", priority: "low", dueDate: "2026-03-11" }, 200);
    createTask(userId, { title: "Gamma 100% done", category: "Work", priority: "medium", dueDate: "2026-03-12", status: "done" }, 300);
    createTask(userId, { title: "No due date task", priority: "high" }, 400);
    createTask(otherId, { title: "Alpha of someone else", category: "Work" }, 500);
  });

  it("returns only the owner's tasks with categories", () => {
    const res = listTasks(userId, {});
    expect(res.total).toBe(4);
    expect(res.tasks.every((t) => t.title !== "Alpha of someone else")).toBe(true);
    expect(res.categories).toEqual(["Errands", "Work"]);
  });

  it("sorts by due date with done tasks last and undated tasks after dated ones", () => {
    const titles = listTasks(userId, { sort: "due" }).tasks.map((t) => t.title);
    expect(titles).toEqual(["Alpha report", "Beta groceries", "No due date task", "Gamma 100% done"]);
  });

  it("sorts by priority, title and creation", () => {
    expect(listTasks(userId, { sort: "priority" }).tasks[0].title).toBe("Alpha report");
    expect(listTasks(userId, { sort: "title" }).tasks.map((t) => t.title)).toEqual([
      "Alpha report",
      "Beta groceries",
      "Gamma 100% done",
      "No due date task",
    ]);
    expect(listTasks(userId, { sort: "created" }).tasks[0].title).toBe("No due date task");
  });

  it("filters by status, priority, category, goal and date range", () => {
    expect(listTasks(userId, { status: "done" }).tasks.map((t) => t.title)).toEqual(["Gamma 100% done"]);
    expect(listTasks(userId, { status: "todo,in_progress" }).total).toBe(3);
    expect(listTasks(userId, { status: "open" }).total).toBe(3);
    expect(listTasks(userId, { priority: "low,urgent" }).total).toBe(2);
    expect(listTasks(userId, { category: "work" }).total).toBe(2);
    expect(listTasks(userId, { category: "__none__" }).tasks.map((t) => t.title)).toEqual(["No due date task"]);
    expect(listTasks(userId, { from: "2026-03-11", to: "2026-03-12" }).total).toBe(2);
  });

  it("escapes LIKE wildcards in search", () => {
    // "100%" must be matched literally, not as a wildcard.
    expect(listTasks(userId, { q: "100%" }).tasks.map((t) => t.title)).toEqual(["Gamma 100% done"]);
    expect(listTasks(userId, { q: "%" }).total).toBe(1);
    expect(listTasks(userId, { q: "_" }).total).toBe(0);
    expect(listTasks(userId, { q: "alpha" }).total).toBe(1);
    expect(listTasks(userId, { q: "work" }).total).toBe(2);
  });
});

describe("recurring tasks", () => {
  const now = Date.UTC(2026, 2, 10, 12, 0); // 2026-03-10 UTC

  it("spawns the next occurrence inside the same completion", () => {
    const task = createTask(userId, { title: "Daily review", dueDate: "2026-03-09", dueTime: "18:00", recurrence: "daily", priority: "high", category: "Work" }, now - 1000);
    const res = completeTask(userId, task.id, now);
    expect(res.task.status).toBe("done");
    expect(res.task.completedAt).toBe(now);
    expect(res.nextTask).not.toBeNull();
    expect(res.nextTask).toMatchObject({
      title: "Daily review",
      status: "todo",
      dueDate: "2026-03-11",
      dueTime: "18:00",
      recurrence: "daily",
      priority: "high",
      category: "Work",
    });
    expect(res.nextTask!.id).not.toBe(task.id);
    // The completed occurrence is kept as history.
    expect(listTasks(userId, {}).tasks).toHaveLength(2);
  });

  it("is idempotent: completing an already-done task does not spawn again", () => {
    const task = createTask(userId, { title: "Weekly", dueDate: "2026-03-10", recurrence: "weekly" }, now - 1000);
    const first = completeTask(userId, task.id, now);
    const second = completeTask(userId, task.id, now + 1000);
    expect(second.nextTask).toBeNull();
    expect(listTasks(userId, {}).tasks).toHaveLength(2);
    expect(first.nextTask?.dueDate).toBe("2026-03-17");
  });

  it("keeps non-recurring completion single", () => {
    const task = createTask(userId, { title: "One off" }, now - 1000);
    const res = completeTask(userId, task.id, now);
    expect(res.nextTask).toBeNull();
    expect(reopenTask(userId, task.id, now + 10).status).toBe("todo");
  });
});

describe("bulk task actions", () => {
  it("completes, reopens and deletes only the caller's tasks", () => {
    const a = createTask(userId, { title: "A" });
    const b = createTask(userId, { title: "B", recurrence: "daily", dueDate: "2026-03-10" });
    const c = createTask(userId, { title: "C", status: "done" });
    const foreign = createTask(otherId, { title: "Not yours" });

    expect(bulkTasks(userId, { ids: [a.id, b.id, foreign.id], action: "complete" }, Date.UTC(2026, 2, 10, 12)).affected).toBe(2);
    expect(getTask(userId, a.id).status).toBe("done");
    expect(getTask(otherId, foreign.id).status).toBe("todo");
    // Completing the recurring task created its next occurrence
    expect(listTasks(userId, {}).tasks.some((t) => t.title === "B" && t.status === "todo")).toBe(true);

    expect(bulkTasks(userId, { ids: [a.id, c.id], action: "reopen" }).affected).toBe(2);
    expect(getTask(userId, a.id).status).toBe("todo");
    expect(getTask(userId, c.id).status).toBe("todo");

    expect(bulkTasks(userId, { ids: [a.id, foreign.id], action: "delete" }).affected).toBe(1);
    expect(() => getTask(userId, a.id)).toThrow();
    expect(getTask(otherId, foreign.id).title).toBe("Not yours");
  });

  it("leaves the database untouched for foreign-only bulk requests", () => {
    const foreign = createTask(otherId, { title: "Theirs" });
    expect(bulkTasks(userId, { ids: [foreign.id], action: "delete" }).affected).toBe(0);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM tasks WHERE id = ?").get(foreign.id) as { n: number }).n).toBe(1);
  });
});
