import "server-only";
import { getDb } from "@/lib/server/db";
import { getPreferences } from "@/lib/server/auth/session";
import { addDaysKey, startOfDayUtc, todayKey } from "@/lib/domain/dates";
import { escapeLike } from "@/lib/server/services/tasks";
import { listOccurrences } from "@/lib/server/services/events";
import { noteSnippet } from "@/lib/server/services/notes";
import type { Priority, TaskStatus } from "@/lib/domain/constants";
import type { GoalStatus } from "@/lib/domain/goals";
import type { SearchResults } from "@/lib/types";

/** Deterministic, SQL-backed search across the user's planner records. No AI. */
export function searchAll(userId: string, rawQuery: string, now: number = Date.now()): SearchResults {
  const q = rawQuery.trim().slice(0, 100);
  const empty: SearchResults = {
    query: q,
    tasks: [],
    events: [],
    habits: [],
    goals: [],
    notes: [],
    mindMaps: [],
    total: 0,
  };
  if (!q) return empty;
  const db = getDb();
  const like = `%${escapeLike(q)}%`;
  const prefs = getPreferences(userId);
  const tz = prefs.timezone;

  const tasks = (
    db
      .prepare(
        `SELECT id, title, status, due_date, priority FROM tasks
         WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR IFNULL(category, '') LIKE ? ESCAPE '\\')
         ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, updated_at DESC LIMIT 6`,
      )
      .all(userId, like, like, like) as { id: string; title: string; status: TaskStatus; due_date: string | null; priority: Priority }[]
  ).map((r) => ({ id: r.id, title: r.title, status: r.status, dueDate: r.due_date, priority: r.priority }));

  // Events: match master text, then show the next occurrence within 60 days.
  const eventMasters = db
    .prepare(
      `SELECT id, title FROM events
       WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\')
       ORDER BY starts_at DESC LIMIT 12`,
    )
    .all(userId, like, like, like) as { id: string; title: string }[];
  const events: SearchResults["events"] = [];
  if (eventMasters.length > 0) {
    const today = todayKey(tz, now);
    const from = startOfDayUtc(today, tz);
    const to = startOfDayUtc(addDaysKey(today, 60), tz);
    const occs = listOccurrences(userId, from, to);
    for (const master of eventMasters) {
      const next = occs.find((o) => o.eventId === master.id);
      if (next) {
        events.push({
          eventId: next.eventId,
          occurrenceDate: next.occurrenceDate,
          title: next.title,
          startsAt: next.startsAt,
          allDay: next.allDay,
        });
      }
      if (events.length >= 5) break;
    }
  }

  const habits = (
    db
      .prepare(
        `SELECT id, name, archived_at FROM habits
         WHERE user_id = ? AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
         ORDER BY archived_at IS NOT NULL, sort_order ASC LIMIT 5`,
      )
      .all(userId, like, like) as { id: string; name: string; archived_at: number | null }[]
  ).map((r) => ({ id: r.id, name: r.name, archived: r.archived_at !== null }));

  const goals = (
    db
      .prepare(
        `SELECT id, title, status FROM goals
         WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')
         ORDER BY updated_at DESC LIMIT 5`,
      )
      .all(userId, like, like, like) as { id: string; title: string; status: GoalStatus }[]
  ).map((r) => ({ id: r.id, title: r.title, status: r.status }));

  const notes = (
    db
      .prepare(
        `SELECT id, title, content, tags, updated_at FROM notes
         WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')
         ORDER BY pinned DESC, updated_at DESC LIMIT 6`,
      )
      .all(userId, like, like, like) as { id: string; title: string; content: string; tags: string; updated_at: number }[]
  ).map((r) => {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(r.tags);
      if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === "string");
    } catch {
      /* ignore */
    }
    return { id: r.id, title: r.title || "Untitled note", snippet: noteSnippet(r.content, 120), tags, updatedAt: r.updated_at };
  });

  const mapRows = db
    .prepare(
      `SELECT m.id, m.title,
        (SELECT n.title FROM mind_map_nodes n WHERE n.map_id = m.id AND n.user_id = m.user_id AND n.title LIKE ? ESCAPE '\\' ORDER BY n.sort_order LIMIT 1) AS matched_node
       FROM mind_maps m
       WHERE m.user_id = ? AND (m.title LIKE ? ESCAPE '\\' OR m.description LIKE ? ESCAPE '\\'
         OR EXISTS (SELECT 1 FROM mind_map_nodes n WHERE n.map_id = m.id AND n.user_id = m.user_id AND (n.title LIKE ? ESCAPE '\\' OR n.note LIKE ? ESCAPE '\\')))
       ORDER BY m.updated_at DESC LIMIT 5`,
    )
    .all(like, userId, like, like, like, like) as { id: string; title: string; matched_node: string | null }[];
  const mindMaps = mapRows.map((r) => ({ id: r.id, title: r.title, matchedNode: r.matched_node }));

  const total = tasks.length + events.length + habits.length + goals.length + notes.length + mindMaps.length;
  return { query: q, tasks, events, habits, goals, notes, mindMaps, total };
}
