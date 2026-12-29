import "server-only";
import { getDb } from "@/lib/server/db";
import { badRequest, notFound } from "@/lib/server/errors";
import { newId } from "@/lib/server/auth/tokens";
import { collectSubtreeIds } from "@/lib/domain/mindmap";
import type { MindMapDetailDTO, MindMapNodeDTO, MindMapSummaryDTO } from "@/lib/types";
import type { z } from "zod";
import type {
  mindMapCreateSchema,
  mindMapNodeCreateSchema,
  mindMapNodeUpdateSchema,
  mindMapUpdateSchema,
  viewportSchema,
} from "@/lib/validation/schemas";

interface MapRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  viewport: string | null;
  created_at: number;
  updated_at: number;
}

interface NodeRow {
  id: string;
  map_id: string;
  user_id: string;
  parent_id: string | null;
  title: string;
  note: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

function parseViewport(json: string | null): { x: number; y: number; zoom: number } | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as { x?: unknown; y?: unknown; zoom?: unknown };
    if (typeof raw.x === "number" && typeof raw.y === "number" && typeof raw.zoom === "number" && raw.zoom > 0) {
      return { x: raw.x, y: raw.y, zoom: raw.zoom };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function mapNode(row: NodeRow): MindMapNodeDTO {
  return {
    id: row.id,
    mapId: row.map_id,
    parentId: row.parent_id,
    title: row.title,
    note: row.note,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getMapRow(userId: string, id: string): MapRow | undefined {
  return getDb().prepare("SELECT * FROM mind_maps WHERE id = ? AND user_id = ?").get(id, userId) as MapRow | undefined;
}

export function listMindMaps(userId: string): MindMapSummaryDTO[] {
  const rows = getDb()
    .prepare(
      `SELECT m.id, m.title, m.description, m.created_at, m.updated_at,
              (SELECT COUNT(*) FROM mind_map_nodes n WHERE n.map_id = m.id AND n.user_id = m.user_id) AS node_count
       FROM mind_maps m WHERE m.user_id = ? ORDER BY m.updated_at DESC`,
    )
    .all(userId) as { id: string; title: string; description: string; created_at: number; updated_at: number; node_count: number }[];
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    nodeCount: r.node_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function getMindMap(userId: string, mapId: string): MindMapDetailDTO {
  const row = getMapRow(userId, mapId);
  if (!row) throw notFound("Mind map");
  const nodes = getDb()
    .prepare("SELECT * FROM mind_map_nodes WHERE map_id = ? AND user_id = ? ORDER BY sort_order ASC, created_at ASC, id ASC")
    .all(mapId, userId) as NodeRow[];
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    nodeCount: nodes.length,
    viewport: parseViewport(row.viewport),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    nodes: nodes.map(mapNode),
  };
}

export function createMindMap(userId: string, input: z.infer<typeof mindMapCreateSchema>, now: number = Date.now()): MindMapDetailDTO {
  const db = getDb();
  const mapId = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM mind_maps WHERE id = ?").get(mapId)) {
    throw badRequest("A mind map with this identifier already exists. Refresh and try again.", undefined, "duplicate_id");
  }
  const title = input.title?.trim() || "Untitled map";
  const rootTitle = input.title?.trim() || "Central idea";
  const run = db.transaction(() => {
    db.prepare("INSERT INTO mind_maps (id, user_id, title, description, viewport, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)").run(
      mapId,
      userId,
      title,
      input.description ?? "",
      now,
      now,
    );
    db.prepare(
      "INSERT INTO mind_map_nodes (id, map_id, user_id, parent_id, title, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, '', 0, ?, ?)",
    ).run(newId(), mapId, userId, rootTitle, now, now);
  });
  run();
  return getMindMap(userId, mapId);
}

export function updateMindMap(userId: string, mapId: string, input: z.infer<typeof mindMapUpdateSchema>, now: number = Date.now()): MindMapDetailDTO {
  const db = getDb();
  const row = getMapRow(userId, mapId);
  if (!row) throw notFound("Mind map");
  const contentChanged = input.title !== undefined || input.description !== undefined;
  let viewportJson = row.viewport;
  if (input.viewport !== undefined) {
    viewportJson = input.viewport === null ? null : JSON.stringify(input.viewport);
  }
  db.prepare("UPDATE mind_maps SET title = ?, description = ?, viewport = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
    input.title ?? row.title,
    input.description ?? row.description,
    viewportJson,
    contentChanged ? Math.max(now, row.updated_at + 1) : row.updated_at,
    mapId,
    userId,
  );
  return getMindMap(userId, mapId);
}

export function deleteMindMap(userId: string, mapId: string): void {
  const res = getDb().prepare("DELETE FROM mind_maps WHERE id = ? AND user_id = ?").run(mapId, userId);
  if (res.changes === 0) throw notFound("Mind map");
}

function touchMap(userId: string, mapId: string, now: number): void {
  getDb()
    .prepare("UPDATE mind_maps SET updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND user_id = ?")
    .run(now, mapId, userId);
}

export function addMindMapNode(userId: string, mapId: string, input: z.infer<typeof mindMapNodeCreateSchema>, now: number = Date.now()): MindMapNodeDTO {
  const db = getDb();
  if (!getMapRow(userId, mapId)) throw notFound("Mind map");
  const parent = db
    .prepare("SELECT * FROM mind_map_nodes WHERE id = ? AND map_id = ? AND user_id = ?")
    .get(input.parentId, mapId, userId) as NodeRow | undefined;
  if (!parent) throw badRequest("The parent idea no longer exists.", { parentId: "Pick an existing idea" });

  const maxOrder = (
    db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS m FROM mind_map_nodes WHERE map_id = ? AND user_id = ? AND parent_id = ?").get(mapId, userId, input.parentId) as { m: number }
  ).m;
  const id = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM mind_map_nodes WHERE id = ?").get(id)) {
    throw badRequest("An idea with this identifier already exists. Refresh and try again.", undefined, "duplicate_id");
  }
  const run = db.transaction(() => {
    db.prepare(
      "INSERT INTO mind_map_nodes (id, map_id, user_id, parent_id, title, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?)",
    ).run(id, mapId, userId, input.parentId, input.title?.trim() || "New idea", maxOrder + 1, now, now);
    touchMap(userId, mapId, now);
  });
  run();
  const row = db.prepare("SELECT * FROM mind_map_nodes WHERE id = ? AND user_id = ?").get(id, userId) as NodeRow;
  return mapNode(row);
}

export function updateMindMapNode(
  userId: string,
  mapId: string,
  nodeId: string,
  input: z.infer<typeof mindMapNodeUpdateSchema>,
  now: number = Date.now(),
): MindMapNodeDTO {
  const db = getDb();
  if (!getMapRow(userId, mapId)) throw notFound("Mind map");
  const row = db
    .prepare("SELECT * FROM mind_map_nodes WHERE id = ? AND map_id = ? AND user_id = ?")
    .get(nodeId, mapId, userId) as NodeRow | undefined;
  if (!row) throw notFound("Idea");
  const run = db.transaction(() => {
    db.prepare("UPDATE mind_map_nodes SET title = ?, note = ?, sort_order = ?, updated_at = ? WHERE id = ? AND map_id = ? AND user_id = ?").run(
      input.title ?? row.title,
      input.note ?? row.note,
      input.sortOrder ?? row.sort_order,
      Math.max(now, row.updated_at + 1),
      nodeId,
      mapId,
      userId,
    );
    touchMap(userId, mapId, now);
  });
  run();
  const updated = db.prepare("SELECT * FROM mind_map_nodes WHERE id = ? AND user_id = ?").get(nodeId, userId) as NodeRow;
  return mapNode(updated);
}

export function deleteMindMapNode(userId: string, mapId: string, nodeId: string, now: number = Date.now()): { deletedIds: string[] } {
  const db = getDb();
  if (!getMapRow(userId, mapId)) throw notFound("Mind map");
  const rows = db.prepare("SELECT id, parent_id FROM mind_map_nodes WHERE map_id = ? AND user_id = ?").all(mapId, userId) as {
    id: string;
    parent_id: string | null;
  }[];
  const target = rows.find((r) => r.id === nodeId);
  if (!target) throw notFound("Idea");
  if (target.parent_id === null) {
    throw badRequest("The central idea can't be deleted. Delete the whole map instead.", undefined, "root_node");
  }
  const ids = collectSubtreeIds(
    rows.map((r) => ({ id: r.id, parentId: r.parent_id, title: "", sortOrder: 0 })),
    nodeId,
  );
  const run = db.transaction(() => {
    // Explicit subtree delete (also covered by ON DELETE CASCADE on parent_id).
    const stmt = db.prepare("DELETE FROM mind_map_nodes WHERE id = ? AND map_id = ? AND user_id = ?");
    for (const id of ids) stmt.run(id, mapId, userId);
    touchMap(userId, mapId, now);
  });
  run();
  return { deletedIds: ids };
}

export type ViewportInput = z.infer<typeof viewportSchema>;
