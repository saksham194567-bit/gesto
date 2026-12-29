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
import { createEvent, deleteEvent, getEventMaster, listOccurrences, updateEvent } from "@/lib/server/services/events";
import {
  createHabit,
  deleteHabit,
  deleteHabitEntry,
  getHabitWithStats,
  listHabits,
  recordHabitEntry,
  updateHabit,
} from "@/lib/server/services/habits";
import { createNote, deleteNote, getNote, listNotes, updateNote } from "@/lib/server/services/notes";
import {
  addMindMapNode,
  createMindMap,
  deleteMindMap,
  deleteMindMapNode,
  getMindMap,
  listMindMaps,
  updateMindMap,
  updateMindMapNode,
} from "@/lib/server/services/mindmaps";
import { getDashboard } from "@/lib/server/services/dashboard";
import { getAnalytics } from "@/lib/server/services/analytics";
import { searchAll } from "@/lib/server/services/search";
import { exportAccount } from "@/lib/server/services/export-service";
import { createUser, expectApiError, freshDb, nextIp } from "./helpers";

let alice: Awaited<ReturnType<typeof createUser>>;
let bob: Awaited<ReturnType<typeof createUser>>;
let data: {
  taskId: string;
  goalId: string;
  milestoneId: string;
  eventId: string;
  habitId: string;
  noteId: string;
  mapId: string;
  nodeId: string;
};
const NOW = Date.UTC(2026, 2, 10, 12, 0);

beforeEach(async () => {
  freshDb();
  alice = await createUser("alice@example.com", { displayName: "Alice" });
  bob = await createUser("bob@example.com", { displayName: "Bob" });

  const goal = createGoal(alice.id, { title: "Alice goal", progressMode: "milestones" }, NOW);
  const withMs = addMilestone(alice.id, goal.id, { title: "Alice milestone" });
  const task = createTask(alice.id, { title: "Alice task", dueDate: "2026-03-10", goalId: goal.id }, NOW);
  const event = createEvent(alice.id, {
    title: "Alice event",
    allDay: false,
    startsAt: Date.UTC(2026, 2, 10, 9),
    endsAt: Date.UTC(2026, 2, 10, 10),
    recurrence: { freq: "daily", interval: 1 },
  }, NOW);
  // Alice cancels one occurrence to exercise exception isolation too.
  deleteEvent(alice.id, event.id, "single", "2026-03-11", NOW);
  const habit = createHabit(alice.id, { name: "Alice habit" }, NOW);
  recordHabitEntry(alice.id, habit.id, { date: "2026-03-10", value: 1 }, NOW);
  const note = createNote(alice.id, { title: "Alice note", content: "Private" }, NOW);
  const map = createMindMap(alice.id, { title: "Alice map" }, NOW);
  const node = addMindMapNode(alice.id, map.id, { parentId: map.nodes[0].id, title: "Alice branch" });

  data = {
    taskId: task.id,
    goalId: goal.id,
    milestoneId: withMs.milestones[0].id,
    eventId: event.id,
    habitId: habit.id,
    noteId: note.id,
    mapId: map.id,
    nodeId: node.id,
  };
});

describe("cross-user isolation (Bob cannot touch Alice's records)", () => {
  it("tasks: read, update, complete, reopen, delete are all 404; bulk skips them", async () => {
    await expectApiError(Promise.resolve().then(() => getTask(bob.id, data.taskId)), 404);
    await expectApiError(Promise.resolve().then(() => updateTask(bob.id, data.taskId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => completeTask(bob.id, data.taskId)), 404);
    await expectApiError(Promise.resolve().then(() => reopenTask(bob.id, data.taskId)), 404);
    await expectApiError(Promise.resolve().then(() => deleteTask(bob.id, data.taskId)), 404);
    expect(bulkTasks(bob.id, { ids: [data.taskId], action: "delete" }).affected).toBe(0);
    expect(bulkTasks(bob.id, { ids: [data.taskId], action: "complete" }).affected).toBe(0);

    // Alice's task is intact
    const task = getTask(alice.id, data.taskId);
    expect(task.title).toBe("Alice task");
    expect(task.status).toBe("todo");
    expect(listTasks(bob.id, {}).tasks).toEqual([]);
  });

  it("goals and milestones: read, update, delete and nested writes are 404", async () => {
    await expectApiError(Promise.resolve().then(() => getGoal(bob.id, data.goalId)), 404);
    await expectApiError(Promise.resolve().then(() => updateGoal(bob.id, data.goalId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteGoal(bob.id, data.goalId)), 404);
    await expectApiError(Promise.resolve().then(() => addMilestone(bob.id, data.goalId, { title: "Injected" })), 404);
    await expectApiError(Promise.resolve().then(() => updateMilestone(bob.id, data.milestoneId, { completed: true })), 404);
    await expectApiError(Promise.resolve().then(() => deleteMilestone(bob.id, data.milestoneId)), 404);

    // Bob cannot attach his own milestone to Alice's goal through his own goal either
    const bobGoal = createGoal(bob.id, { title: "Bob goal" });
    await expectApiError(Promise.resolve().then(() => updateMilestone(bob.id, data.milestoneId, { title: "x" })), 404);
    expect(getGoal(alice.id, data.goalId).milestones[0].completedAt).toBeNull();
    expect(getGoal(bob.id, bobGoal.id).milestones).toEqual([]);
    expect(listGoals(bob.id, {}).goals.map((g) => g.id)).toEqual([bobGoal.id]);
  });

  it("calendar: masters and occurrences never leak; mutations are 404", async () => {
    await expectApiError(Promise.resolve().then(() => getEventMaster(bob.id, data.eventId)), 404);
    await expectApiError(Promise.resolve().then(() => updateEvent(bob.id, data.eventId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteEvent(bob.id, data.eventId, "all", null)), 404);
    await expectApiError(Promise.resolve().then(() => deleteEvent(bob.id, data.eventId, "single", "2026-03-10")), 404);

    expect(listOccurrences(bob.id, Date.UTC(2026, 2, 1), Date.UTC(2026, 3, 1))).toEqual([]);
    // Alice still sees her series with the 11 March exception cancelled
    const aliceOcc = listOccurrences(alice.id, Date.UTC(2026, 2, 9), Date.UTC(2026, 2, 13));
    expect(aliceOcc.map((o) => o.occurrenceDate)).toEqual(["2026-03-10", "2026-03-12"]);
  });

  it("habits and entries: read, update, archive, log, clear, delete are 404", async () => {
    await expectApiError(Promise.resolve().then(() => getHabitWithStats(bob.id, data.habitId, NOW)), 404);
    await expectApiError(Promise.resolve().then(() => updateHabit(bob.id, data.habitId, { name: "Hacked" }, NOW)), 404);
    await expectApiError(Promise.resolve().then(() => deleteHabit(bob.id, data.habitId)), 404);
    await expectApiError(Promise.resolve().then(() => recordHabitEntry(bob.id, data.habitId, { date: "2026-03-10", value: 5 }, NOW)), 404);
    await expectApiError(Promise.resolve().then(() => deleteHabitEntry(bob.id, data.habitId, "2026-03-10", NOW)), 404);

    const mine = getHabitWithStats(alice.id, data.habitId, NOW);
    expect(mine.name).toBe("Alice habit");
    expect(mine.entries.find((e) => e.date === "2026-03-10")?.value).toBe(1);
    expect(listHabits(bob.id, { now: NOW }).habits).toEqual([]);
  });

  it("notes: read, update, delete are 404", async () => {
    await expectApiError(Promise.resolve().then(() => getNote(bob.id, data.noteId)), 404);
    await expectApiError(Promise.resolve().then(() => updateNote(bob.id, data.noteId, { content: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteNote(bob.id, data.noteId)), 404);
    expect(getNote(alice.id, data.noteId).content).toBe("Private");
    expect(listNotes(bob.id, {}).notes).toEqual([]);
  });

  it("mind maps and nodes: every read and write is 404", async () => {
    await expectApiError(Promise.resolve().then(() => getMindMap(bob.id, data.mapId)), 404);
    await expectApiError(Promise.resolve().then(() => updateMindMap(bob.id, data.mapId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteMindMap(bob.id, data.mapId)), 404);
    await expectApiError(Promise.resolve().then(() => addMindMapNode(bob.id, data.mapId, { parentId: data.nodeId, title: "Injected" })), 404);
    await expectApiError(Promise.resolve().then(() => updateMindMapNode(bob.id, data.mapId, data.nodeId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteMindMapNode(bob.id, data.mapId, data.nodeId)), 404);
    // Bob's own map cannot be used to reach Alice's node either
    const bobMap = createMindMap(bob.id, { title: "Bob map" });
    await expectApiError(Promise.resolve().then(() => updateMindMapNode(bob.id, bobMap.id, data.nodeId, { title: "Hacked" })), 404);
    await expectApiError(Promise.resolve().then(() => deleteMindMapNode(bob.id, bobMap.id, data.nodeId)), 404);
    await expectApiError(Promise.resolve().then(() => addMindMapNode(bob.id, bobMap.id, { parentId: data.nodeId, title: "x" })), 400);

    expect(getMindMap(alice.id, data.mapId).nodes).toHaveLength(2);
    expect(listMindMaps(bob.id).map((m) => m.id)).toEqual([bobMap.id]);
  });

  it("aggregates, search and export never include the other user's data", () => {
    const bobDash = getDashboard(bob.id, NOW);
    expect(bobDash.focus.total).toBe(0);
    expect(bobDash.habits).toEqual([]);
    expect(bobDash.goals).toEqual([]);
    expect(bobDash.notes).toEqual([]);
    expect(bobDash.mindMap).toBeNull();
    expect(bobDash.totalTaskCount).toBe(0);

    const bobAnalytics = getAnalytics(bob.id, "30d", NOW);
    expect(bobAnalytics.summary.tasksCreated).toBe(0);
    expect(bobAnalytics.summary.eventsInRange).toBe(0);
    expect(bobAnalytics.habits).toEqual([]);
    expect(bobAnalytics.goals).toEqual([]);
    expect(bobAnalytics.upcomingDeadlines).toEqual([]);

    expect(searchAll(bob.id, "Alice", NOW).total).toBe(0);

    const bobExport = JSON.stringify(exportAccount(bob.id, NOW));
    expect(bobExport).not.toContain("Alice");
    expect(bobExport).not.toContain(alice.id);
    expect(bobExport).not.toContain(data.taskId);
    expect(bobExport).not.toContain(data.noteId);
  });

  it("Bob's session rate-limit buckets are independent of Alice's", async () => {
    // A rate limit key that includes the user id must not be shared.
    const { consumeRateLimit } = await import("@/lib/server/auth/rate-limit");
    const r1 = consumeRateLimit(`unit:${alice.id}`, 1, 60_000);
    const r2 = consumeRateLimit(`unit:${bob.id}`, 1, 60_000);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    void nextIp;
  });
});
