import "server-only";
import { getDb } from "@/lib/server/db";
import { notFound } from "@/lib/server/errors";
import { newId } from "@/lib/server/auth/tokens";
import { escapeLike } from "@/lib/server/services/tasks";
import type { NoteDTO, NoteListResponse } from "@/lib/types";
import type { z } from "zod";
import type { noteCreateSchema, noteListQuerySchema, noteUpdateSchema } from "@/lib/validation/schemas";

interface NoteRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  tags: string;
  pinned: number;
  created_at: number;
  updated_at: number;
}

function parseTags(json: string): string[] {
  try {
    const raw = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    return raw.filter((t): t is string => typeof t === "string");
  } catch {
    return [];
  }
}

export function mapNote(row: NoteRow): NoteDTO {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tags: parseTags(row.tags),
    pinned: row.pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function noteSnippet(content: string, length = 140): string {
  const flat = content
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/[#>*_`~\-\[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > length ? `${flat.slice(0, length - 1).trimEnd()}…` : flat;
}

/** Defence in depth: tags are stored trimmed, lower-cased and de-duplicated even if a caller skips the schema. */
function normalizeTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().toLowerCase().slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

function allTags(userId: string): string[] {
  const rows = getDb().prepare("SELECT tags FROM notes WHERE user_id = ?").all(userId) as { tags: string }[];
  const set = new Set<string>();
  for (const r of rows) for (const t of parseTags(r.tags)) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function listNotes(userId: string, query: z.infer<typeof noteListQuerySchema> = {}): NoteListResponse {
  const where: string[] = ["user_id = ?"];
  const params: (string | number)[] = [userId];
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  if (query.tag) {
    const tag = query.tag.toLowerCase();
    where.push("tags LIKE ? ESCAPE '\\'");
    params.push(`%"${escapeLike(tag)}"%`);
  }
  if (query.pinned === "1") where.push("pinned = 1");
  if (query.pinned === "0") where.push("pinned = 0");

  let orderBy: string;
  switch (query.sort) {
    case "created":
      orderBy = "created_at DESC";
      break;
    case "title":
      orderBy = "CASE WHEN title = '' THEN 1 ELSE 0 END, title COLLATE NOCASE ASC";
      break;
    case "updated":
    default:
      orderBy = "pinned DESC, updated_at DESC";
  }
  const rows = getDb()
    .prepare(`SELECT * FROM notes WHERE ${where.join(" AND ")} ORDER BY ${orderBy}`)
    .all(...params) as NoteRow[];
  return { notes: rows.map(mapNote), tags: allTags(userId) };
}

export function getNote(userId: string, noteId: string): NoteDTO {
  const row = getDb().prepare("SELECT * FROM notes WHERE id = ? AND user_id = ?").get(noteId, userId) as NoteRow | undefined;
  if (!row) throw notFound("Note");
  return mapNote(row);
}

export function createNote(userId: string, input: z.infer<typeof noteCreateSchema>, now: number = Date.now()): NoteDTO {
  const db = getDb();
  const id = input.id ?? newId();
  const existing = db.prepare("SELECT user_id FROM notes WHERE id = ?").get(id) as { user_id: string } | undefined;
  if (existing) {
    // Replaying a queued create for a note that already exists is idempotent.
    if (existing.user_id === userId) return getNote(userId, id);
    throw notFound("Note");
  }
  const title = input.title ?? "";
  const content = input.content ?? "";
  db.prepare(
    `INSERT INTO notes (id, user_id, title, content, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, title, content, JSON.stringify(normalizeTags(input.tags ?? [])), input.pinned ? 1 : 0, now, now);
  return getNote(userId, id);
}

export function updateNote(userId: string, noteId: string, input: z.infer<typeof noteUpdateSchema>, now: number = Date.now()): NoteDTO {
  const db = getDb();
  const row = db.prepare("SELECT * FROM notes WHERE id = ? AND user_id = ?").get(noteId, userId) as NoteRow | undefined;
  if (!row) throw notFound("Note");
  db.prepare("UPDATE notes SET title = ?, content = ?, tags = ?, pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
    input.title ?? row.title,
    input.content ?? row.content,
    input.tags !== undefined ? JSON.stringify(normalizeTags(input.tags)) : row.tags,
    input.pinned !== undefined ? (input.pinned ? 1 : 0) : row.pinned,
    Math.max(now, row.updated_at + 1),
    noteId,
    userId,
  );
  return getNote(userId, noteId);
}

export function deleteNote(userId: string, noteId: string): void {
  const res = getDb().prepare("DELETE FROM notes WHERE id = ? AND user_id = ?").run(noteId, userId);
  if (res.changes === 0) throw notFound("Note");
}
