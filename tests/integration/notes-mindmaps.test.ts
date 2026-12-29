import { beforeEach, describe, expect, it } from "vitest";
import { createNote, deleteNote, getNote, listNotes, noteSnippet, updateNote } from "@/lib/server/services/notes";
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
import { createUser, expectApiError, freshDb } from "./helpers";

let userId: string;
let otherId: string;

beforeEach(async () => {
  freshDb();
  userId = (await createUser("notes@example.com")).id;
  otherId = (await createUser("notes-other@example.com")).id;
});

describe("notes", () => {
  it("creates, reads, updates and deletes a note", () => {
    const note = createNote(userId, { title: "Morning pages", content: "First thought", tags: ["Mind", "mind", "Daily"] }, 1_000);
    expect(note).toMatchObject({ title: "Morning pages", content: "First thought", tags: ["mind", "daily"], pinned: false });

    // Autosave-style partial updates
    const saved = updateNote(userId, note.id, { content: "Second thought" }, 2_000);
    expect(saved.content).toBe("Second thought");
    expect(saved.title).toBe("Morning pages");
    expect(saved.updatedAt).toBe(2000);

    const pinned = updateNote(userId, note.id, { pinned: true }, 3_000);
    expect(pinned.pinned).toBe(true);

    deleteNote(userId, note.id);
    expect(() => getNote(userId, note.id)).toThrowError(/not found/i);
  });

  it("is idempotent for replayed client ids and never overwrites another user's note", async () => {
    const id = crypto.randomUUID();
    const first = createNote(userId, { id, title: "Offline note", content: "Body" });
    const replay = createNote(userId, { id, title: "Offline note", content: "Body" });
    expect(replay.id).toBe(first.id);
    expect(listNotes(userId, {}).notes).toHaveLength(1);

    // Same id used by a different user must not touch the first user's note.
    await expectApiError(Promise.resolve().then(() => createNote(otherId, { id, title: "Hijack" })), 404);
    expect(getNote(userId, first.id).title).toBe("Offline note");
  });

  it("lists pinned first and supports search, tag filter and sorting", () => {
    createNote(userId, { title: "Project plan", content: "Roadmap for launch", tags: ["work"] }, 100);
    createNote(userId, { title: "Groceries", content: "Milk, eggs", tags: ["home"], pinned: true }, 200);
    createNote(userId, { title: "", content: "# Heading\n\nSome **markdown** body with `code`", tags: ["work", "draft"] }, 300);
    createNote(otherId, { title: "Project plan of other", content: "Roadmap", tags: ["work"] }, 400);

    const all = listNotes(userId, {});
    // Default order: pinned first, then most recently updated.
    expect(all.notes.map((n) => n.title)).toEqual(["Groceries", "", "Project plan"]);
    expect(all.tags).toEqual(["draft", "home", "work"]);

    expect(listNotes(userId, { q: "roadmap" }).notes.map((n) => n.title)).toEqual(["Project plan"]);
    expect(listNotes(userId, { q: "milk" }).notes.map((n) => n.title)).toEqual(["Groceries"]);
    expect(listNotes(userId, { tag: "work" }).notes).toHaveLength(2);
    expect(listNotes(userId, { pinned: "1" }).notes.map((n) => n.title)).toEqual(["Groceries"]);
    // Untitled notes sort after titled ones.
    expect(listNotes(userId, { sort: "title" }).notes.map((n) => n.title)).toEqual(["Groceries", "Project plan", ""]);
    expect(listNotes(userId, { sort: "created" }).notes[0].title).toBe("");
  });

  it("builds plain-text snippets for previews", () => {
    expect(noteSnippet("## Title\n\n**Bold** and `code`", 100)).toBe("Title Bold and code");
    expect(noteSnippet("x".repeat(50), 10)).toBe("xxxxxxxxx…");
  });

  it("updates tags with normalisation and clears them", () => {
    const note = createNote(userId, { title: "Tagged", tags: ["a"] });
    expect(updateNote(userId, note.id, { tags: ["B", "b", "C"] }).tags).toEqual(["b", "c"]);
    expect(updateNote(userId, note.id, { tags: [] }).tags).toEqual([]);
  });
});

describe("mind maps", () => {
  it("creates a map with a central node and returns a summary list", () => {
    const map = createMindMap(userId, { title: "Launch plan", description: "Q2" }, 1_000);
    expect(map.nodes).toHaveLength(1);
    expect(map.nodes[0]).toMatchObject({ parentId: null, title: "Launch plan" });
    expect(map.viewport).toBeNull();
    const list = listMindMaps(userId);
    expect(list).toEqual([expect.objectContaining({ id: map.id, title: "Launch plan", nodeCount: 1, updatedAt: 1_000 })]);
    expect(listMindMaps(otherId)).toHaveLength(0);
  });

  it("adds, renames and deletes branches as a subtree", () => {
    const map = createMindMap(userId, { title: "Ideas" });
    const root = map.nodes[0];
    const career = addMindMapNode(userId, map.id, { parentId: root.id, title: "Career" });
    const portfolio = addMindMapNode(userId, map.id, { parentId: career.id, title: "Portfolio" });
    const deep = addMindMapNode(userId, map.id, { parentId: portfolio.id, title: "Case studies" });
    addMindMapNode(userId, map.id, { parentId: root.id, title: "Health" });

    let detail = getMindMap(userId, map.id);
    expect(detail.nodes).toHaveLength(5);

    const renamed = updateMindMapNode(userId, map.id, portfolio.id, { title: "Portfolio site", note: "Ship by May" });
    expect(renamed).toMatchObject({ title: "Portfolio site", note: "Ship by May" });

    const removed = deleteMindMapNode(userId, map.id, career.id);
    expect(removed.deletedIds.sort()).toEqual([career.id, portfolio.id, deep.id].sort());
    detail = getMindMap(userId, map.id);
    expect(detail.nodes.map((n) => n.title).sort()).toEqual(["Health", "Ideas"].sort());
  });

  it("refuses to delete the central idea", async () => {
    const map = createMindMap(userId, { title: "Root test" });
    await expectApiError(Promise.resolve().then(() => deleteMindMapNode(userId, map.id, map.nodes[0].id)), 400, "root_node");
    expect(getMindMap(userId, map.id).nodes).toHaveLength(1);
  });

  it("validates the parent belongs to the same map and user", async () => {
    const mine = createMindMap(userId, { title: "Mine" });
    const theirs = createMindMap(otherId, { title: "Theirs" });
    await expectApiError(Promise.resolve().then(() => addMindMapNode(userId, mine.id, { parentId: theirs.nodes[0].id, title: "Sneaky" })), 400);
    await expectApiError(Promise.resolve().then(() => addMindMapNode(userId, theirs.id, { parentId: theirs.nodes[0].id, title: "Sneaky" })), 404);
    expect(getMindMap(otherId, theirs.id).nodes).toHaveLength(1);
  });

  it("saves and restores the viewport without bumping content timestamps", () => {
    const map = createMindMap(userId, { title: "Viewport" }, 1_000);
    const saved = updateMindMap(userId, map.id, { viewport: { x: 120.5, y: -40, zoom: 1.25 } }, 9_999);
    expect(saved.viewport).toEqual({ x: 120.5, y: -40, zoom: 1.25 });
    expect(saved.updatedAt).toBe(1_000);
    expect(getMindMap(userId, map.id).viewport).toEqual({ x: 120.5, y: -40, zoom: 1.25 });

    const renamed = updateMindMap(userId, map.id, { title: "Viewport renamed" }, 10_000);
    expect(renamed.updatedAt).toBe(10_000);
    const cleared = updateMindMap(userId, map.id, { viewport: null });
    expect(cleared.viewport).toBeNull();
  });

  it("renames and deletes maps, cascading nodes", () => {
    const map = createMindMap(userId, { title: "Draft" });
    addMindMapNode(userId, map.id, { parentId: map.nodes[0].id, title: "Branch" });
    const renamed = updateMindMap(userId, map.id, { title: "Final", description: "Done" });
    expect(renamed.title).toBe("Final");
    deleteMindMap(userId, map.id);
    expect(() => getMindMap(userId, map.id)).toThrowError(/not found/i);
    expect(listMindMaps(userId)).toHaveLength(0);
  });
});
