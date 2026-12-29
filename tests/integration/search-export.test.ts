import { beforeEach, describe, expect, it } from "vitest";
import { searchAll } from "@/lib/server/services/search";
import { exportAccount } from "@/lib/server/services/export-service";
import { createTask } from "@/lib/server/services/tasks";
import { createEvent } from "@/lib/server/services/events";
import { createHabit, recordHabitEntry } from "@/lib/server/services/habits";
import { addMilestone, createGoal } from "@/lib/server/services/goals";
import { createNote } from "@/lib/server/services/notes";
import { addMindMapNode, createMindMap } from "@/lib/server/services/mindmaps";
import { createUser, freshDb } from "./helpers";

const NOW = Date.UTC(2026, 2, 10, 12, 0);
let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("search@example.com")).id;
  otherId = (await createUser("search-other@example.com")).id;

  createTask(userId, { title: "Aurora launch checklist", description: "Prepare aurora assets", category: "Work", dueDate: "2026-03-12" }, NOW);
  createEvent(userId, { title: "Aurora kickoff", allDay: false, startsAt: Date.UTC(2026, 2, 12, 9), endsAt: Date.UTC(2026, 2, 12, 10), description: "aurora" }, NOW);
  const habit = createHabit(userId, { name: "Aurora stretch", description: "Morning stretch" }, NOW);
  recordHabitEntry(userId, habit.id, { date: "2026-03-10", value: 1 }, NOW);
  const goal = createGoal(userId, { title: "Ship Aurora", category: "Career" }, NOW);
  const withMs = addMilestone(userId, goal.id, { title: "Aurora beta" });
  void withMs;
  createNote(userId, { title: "Aurora notes", content: "Thoughts about the aurora launch", tags: ["aurora"] }, NOW);
  const map = createMindMap(userId, { title: "Launch map" }, NOW);
  addMindMapNode(userId, map.id, { parentId: map.nodes[0].id, title: "Aurora branch" });

  // Same keyword for another user
  createTask(otherId, { title: "Aurora foreign task" }, NOW);
  createNote(otherId, { title: "Aurora foreign note" }, NOW);
});

describe("search", () => {
  it("returns nothing for a blank query", () => {
    const res = searchAll(userId, "   ", NOW);
    expect(res.total).toBe(0);
    expect(res.tasks).toEqual([]);
  });

  it("finds matching records across every module, scoped to the user", () => {
    const res = searchAll(userId, "aurora", NOW);
    expect(res.query).toBe("aurora");
    expect(res.tasks.map((t) => t.title)).toEqual(["Aurora launch checklist"]);
    expect(res.events.map((e) => e.title)).toEqual(["Aurora kickoff"]);
    expect(res.events[0].occurrenceDate).toBe("2026-03-12");
    expect(res.habits.map((h) => h.name)).toEqual(["Aurora stretch"]);
    expect(res.goals.map((g) => g.title)).toEqual(["Ship Aurora"]);
    expect(res.notes.map((n) => n.title)).toEqual(["Aurora notes"]);
    expect(res.notes[0].snippet).toContain("aurora launch");
    expect(res.mindMaps.map((m) => m.title)).toEqual(["Launch map"]);
    expect(res.mindMaps[0].matchedNode).toBe("Aurora branch");
    expect(res.total).toBe(6);
    // No foreign records
    expect(res.tasks.some((t) => t.title.includes("foreign"))).toBe(false);
    expect(res.notes.some((n) => n.title.includes("foreign"))).toBe(false);
  });

  it("matches descriptions and categories too, and is case-insensitive", () => {
    expect(searchAll(userId, "MORNING", NOW).habits.map((h) => h.name)).toEqual(["Aurora stretch"]);
    expect(searchAll(userId, "career", NOW).goals.map((g) => g.title)).toEqual(["Ship Aurora"]);
    expect(searchAll(userId, "launch", NOW).notes.map((n) => n.title)).toEqual(["Aurora notes"]);
  });

  it("treats LIKE wildcards literally", () => {
    expect(searchAll(userId, "%", NOW).total).toBe(0);
    expect(searchAll(userId, "_", NOW).total).toBe(0);
  });

  it("scopes results to the calling user", () => {
    const theirs = searchAll(otherId, "aurora", NOW);
    expect(theirs.total).toBe(2);
    expect(theirs.tasks.map((t) => t.title)).toEqual(["Aurora foreign task"]);
    expect(theirs.notes.map((n) => n.title)).toEqual(["Aurora foreign note"]);
  });
});

describe("export", () => {
  it("exports everything the user owns and nothing else", () => {
    const data = exportAccount(userId, NOW);
    expect(data.app).toBe("Gesto");
    expect(data.account.email).toBe("search@example.com");
    expect(data.tasks).toHaveLength(1);
    expect(data.events).toHaveLength(1);
    expect(data.habits).toHaveLength(1);
    expect(data.habits[0].entries).toEqual([{ date: "2026-03-10", value: 1 }]);
    expect(data.goals).toHaveLength(1);
    expect(data.goals[0].milestones.map((m) => m.title)).toEqual(["Aurora beta"]);
    expect(data.goals[0].progressPercent).toBe(0);
    expect(data.notes).toHaveLength(1);
    expect(data.mindMaps).toHaveLength(1);
    expect(data.mindMaps[0].nodes).toHaveLength(2);

    const json = JSON.stringify(data);
    expect(json).not.toContain("foreign");
    expect(json).not.toContain(otherId);
    // Never exports secrets
    expect(json).not.toContain("password");
    expect(json).not.toContain("token");
  });

  it("returns empty collections for a new user", async () => {
    const fresh = await createUser("empty@example.com");
    const data = exportAccount(fresh.id, NOW);
    expect(data.tasks).toEqual([]);
    expect(data.events).toEqual([]);
    expect(data.habits).toEqual([]);
    expect(data.goals).toEqual([]);
    expect(data.notes).toEqual([]);
    expect(data.mindMaps).toEqual([]);
  });
});
