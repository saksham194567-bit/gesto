import "server-only";
import { getDb } from "@/lib/server/db";
import { badRequest, conflict, notFound } from "@/lib/server/errors";
import { getPreferences } from "@/lib/server/auth/session";
import { newId } from "@/lib/server/auth/tokens";
import { addDaysKey, todayKey } from "@/lib/domain/dates";
import { nextRecurrenceDateKey, type RecurrenceFreq } from "@/lib/domain/recurrence";
import {
  PRIORITIES,
  TASK_RECURRENCES,
  TASK_STATUSES,
  type Priority,
  type TaskRecurrence,
  type TaskStatus,
} from "@/lib/domain/constants";
import type { TaskDTO, TaskListResponse } from "@/lib/types";
import type { z } from "zod";
import type {
  taskBulkSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
} from "@/lib/validation/schemas";

interface TaskRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  due_time: string | null;
  category: string | null;
  goal_id: string | null;
  recurrence: TaskRecurrence | null;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
  goal_title?: string | null;
}

function mapTask(row: TaskRow): TaskDTO {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    dueTime: row.due_time,
    category: row.category,
    goalId: row.goal_id,
    goalTitle: row.goal_title ?? null,
    recurrence: row.recurrence,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

const BASE_SELECT = `
  SELECT t.*, g.title AS goal_title
  FROM tasks t
  LEFT JOIN goals g ON g.id = t.goal_id AND g.user_id = t.user_id
`;

function assertGoalOwned(userId: string, goalId: string | null | undefined): void {
  if (!goalId) return;
  const row = getDb().prepare("SELECT id FROM goals WHERE id = ? AND user_id = ?").get(goalId, userId);
  if (!row) throw badRequest("That goal no longer exists.", { goalId: "Select one of your goals" });
}

export function getTaskRow(userId: string, id: string): TaskRow | undefined {
  return getDb()
    .prepare(`${BASE_SELECT} WHERE t.id = ? AND t.user_id = ?`)
    .get(id, userId) as TaskRow | undefined;
}

export function getTask(userId: string, id: string): TaskDTO {
  const row = getTaskRow(userId, id);
  if (!row) throw notFound("Task");
  return mapTask(row);
}

export function listUserCategories(userId: string): string[] {
  const rows = getDb()
    .prepare(
      "SELECT DISTINCT category FROM tasks WHERE user_id = ? AND category IS NOT NULL AND category != '' ORDER BY category COLLATE NOCASE",
    )
    .all(userId) as { category: string }[];
  return rows.map((r) => r.category);
}

export function listTasks(userId: string, query: z.infer<typeof taskListQuerySchema>): TaskListResponse {
  const where: string[] = ["t.user_id = ?"];
  const params: (string | number)[] = [userId];

  if (query.status) {
    const wanted = query.status
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is TaskStatus | "open" => s === "open" || (TASK_STATUSES as string[]).includes(s));
    if (wanted.length > 0 && !wanted.includes("open")) {
      where.push(`t.status IN (${wanted.map(() => "?").join(", ")})`);
      params.push(...wanted);
    } else if (wanted.includes("open") && !wanted.includes("todo")) {
      where.push("t.status != 'done'");
    }
  }
  if (query.priority) {
    const wanted = query.priority
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is Priority => (PRIORITIES as string[]).includes(s));
    if (wanted.length > 0) {
      where.push(`t.priority IN (${wanted.map(() => "?").join(", ")})`);
      params.push(...wanted);
    }
  }
  if (query.category) {
    if (query.category === "__none__") where.push("t.category IS NULL");
    else {
      where.push("t.category = ? COLLATE NOCASE");
      params.push(query.category);
    }
  }
  if (query.goalId) {
    if (query.goalId === "__none__") where.push("t.goal_id IS NULL");
    else if (query.goalId === "__any__") where.push("t.goal_id IS NOT NULL");
    else {
      where.push("t.goal_id = ?");
      params.push(query.goalId);
    }
  }
  if (query.from) {
    where.push("t.due_date IS NOT NULL AND t.due_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("t.due_date IS NOT NULL AND t.due_date <= ?");
    params.push(query.to);
  }
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR IFNULL(t.category, '') LIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }

  let orderBy: string;
  switch (query.sort) {
    case "created":
      orderBy = "t.created_at DESC";
      break;
    case "updated":
      orderBy = "t.updated_at DESC";
      break;
    case "priority":
      orderBy = "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.due_date IS NULL, t.due_date, t.created_at DESC";
      break;
    case "title":
      orderBy = "t.title COLLATE NOCASE ASC";
      break;
    case "due":
    default:
      orderBy = `CASE WHEN t.status = 'done' THEN 1 ELSE 0 END,
        t.due_date IS NULL, t.due_date ASC,
        t.due_time IS NULL, t.due_time ASC,
        CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
        t.created_at DESC`;
  }

  const rows = getDb()
    .prepare(`${BASE_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${orderBy}`)
    .all(...params) as TaskRow[];
  const tasks = rows.map(mapTask);
  return { tasks, categories: listUserCategories(userId), total: tasks.length };
}

function normalizeDue(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
  fallbackDate: string | null,
  fallbackTime: string | null,
): { dueDate: string | null; dueTime: string | null } {
  const date = dueDate === undefined ? fallbackDate : dueDate;
  let time = dueTime === undefined ? fallbackTime : dueTime;
  if (!date) time = null;
  if (date && time === "" ) time = null;
  if (!date && dueTime) {
    throw badRequest("Add a due date before setting a due time.", { dueTime: "Add a due date first" });
  }
  return { dueDate: date, dueTime: time };
}

export function createTask(userId: string, input: z.infer<typeof taskCreateSchema>, now: number = Date.now()): TaskDTO {
  const db = getDb();
  const id = input.id ?? newId();
  const existing = db.prepare("SELECT user_id FROM tasks WHERE id = ?").get(id) as { user_id: string } | undefined;
  if (existing) {
    throw conflict("A task with this identifier already exists.", "duplicate_id");
  }
  assertGoalOwned(userId, input.goalId);
  const { dueDate, dueTime } = normalizeDue(input.dueDate ?? null, input.dueTime ?? null, null, null);
  const status: TaskStatus = input.status ?? "todo";
  const category = input.category?.trim() ? input.category.trim() : null;

  db.prepare(
    `INSERT INTO tasks (id, user_id, title, description, status, priority, due_date, due_time, category, goal_id, recurrence, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    input.title,
    input.description ?? "",
    status,
    input.priority ?? "medium",
    dueDate,
    dueTime,
    category,
    input.goalId ?? null,
    input.recurrence ?? null,
    status === "done" ? now : null,
    now,
    now,
  );
  return getTask(userId, id);
}

export function updateTaskRow(
  userId: string,
  row: TaskRow,
  input: z.infer<typeof taskUpdateSchema>,
  now: number,
): void {
  const { dueDate, dueTime } = normalizeDue(input.dueDate, input.dueTime, row.due_date, row.due_time);
  if (input.goalId !== undefined) assertGoalOwned(userId, input.goalId);

  const status = input.status ?? row.status;
  let completedAt = row.completed_at;
  if (input.status !== undefined) {
    if (status === "done" && row.status !== "done") completedAt = now;
    if (status !== "done") completedAt = null;
  }
  const category = input.category === undefined ? row.category : input.category?.trim() ? input.category.trim() : null;
  const updatedAt = Math.max(now, row.updated_at + 1);

  getDb()
    .prepare(
      `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, due_date = ?, due_time = ?, category = ?, goal_id = ?, recurrence = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(
      input.title ?? row.title,
      input.description ?? row.description,
      status,
      input.priority ?? row.priority,
      dueDate,
      dueTime,
      category,
      input.goalId === undefined ? row.goal_id : input.goalId,
      input.recurrence === undefined ? row.recurrence : input.recurrence,
      completedAt,
      updatedAt,
      row.id,
      userId,
    );
}

export function updateTask(userId: string, id: string, input: z.infer<typeof taskUpdateSchema>, now: number = Date.now()): TaskDTO {
  const row = getTaskRow(userId, id);
  if (!row) throw notFound("Task");
  if (input.baseUpdatedAt !== undefined && input.baseUpdatedAt !== row.updated_at) {
    throw conflict("This task changed since you last loaded it. Refresh to see the latest version.", "stale_write");
  }
  updateTaskRow(userId, row, input, now);
  return getTask(userId, id);
}

export interface CompleteTaskResult {
  task: TaskDTO;
  nextTask: TaskDTO | null;
}

/**
 * Marks a task done. When the task repeats, the next occurrence is created
 * in the same transaction (the completed occurrence is kept as history).
 */
export function completeTask(userId: string, id: string, now: number = Date.now()): CompleteTaskResult {
  const db = getDb();
  const run = db.transaction((): CompleteTaskResult => {
    const row = getTaskRow(userId, id);
    if (!row) throw notFound("Task");
    if (row.status === "done") {
      return { task: mapTask(row), nextTask: null };
    }
    const tz = getPreferences(userId).timezone;
    let nextTaskId: string | null = null;
    if (row.recurrence && (TASK_RECURRENCES as string[]).includes(row.recurrence)) {
      const today = todayKey(tz, now);
      const nextDate = nextRecurrenceDateKey(row.due_date, row.recurrence as RecurrenceFreq, today);
      nextTaskId = newId();
      db.prepare(
        `INSERT INTO tasks (id, user_id, title, description, status, priority, due_date, due_time, category, goal_id, recurrence, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).run(
        nextTaskId,
        userId,
        row.title,
        row.description,
        row.priority,
        nextDate,
        row.due_time,
        row.category,
        row.goal_id,
        row.recurrence,
        now,
        now,
      );
    }
    db.prepare("UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
      now,
      Math.max(now, row.updated_at + 1),
      id,
      userId,
    );
    return {
      task: getTask(userId, id),
      nextTask: nextTaskId ? getTask(userId, nextTaskId) : null,
    };
  });
  return run();
}

export function reopenTask(userId: string, id: string, now: number = Date.now()): TaskDTO {
  const row = getTaskRow(userId, id);
  if (!row) throw notFound("Task");
  if (row.status !== "done") return mapTask(row);
  getDb()
    .prepare("UPDATE tasks SET status = 'todo', completed_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?")
    .run(Math.max(now, row.updated_at + 1), id, userId);
  return getTask(userId, id);
}

export function deleteTask(userId: string, id: string): void {
  const res = getDb().prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(id, userId);
  if (res.changes === 0) throw notFound("Task");
}

export function bulkTasks(userId: string, input: z.infer<typeof taskBulkSchema>, now: number = Date.now()): { affected: number } {
  const db = getDb();
  const run = db.transaction(() => {
    let affected = 0;
    for (const id of input.ids) {
      const row = getTaskRow(userId, id);
      if (!row) continue; // tasks owned by other users are silently skipped
      if (input.action === "delete") {
        db.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(id, userId);
        affected++;
      } else if (input.action === "complete") {
        completeTask(userId, id, now);
        affected++;
      } else {
        if (row.status === "done") {
          reopenTask(userId, id, now);
          affected++;
        }
      }
    }
    return affected;
  });
  return { affected: run() };
}

// ── Dashboard / calendar helpers ─────────────────────────────────────────────

const PRIORITY_ORDER: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function compareFocusTasks(a: TaskDTO, b: TaskDTO): number {
  const doneA = a.status === "done" ? 1 : 0;
  const doneB = b.status === "done" ? 1 : 0;
  if (doneA !== doneB) return doneA - doneB;
  const da = a.dueDate ?? "9999";
  const db_ = b.dueDate ?? "9999";
  if (da !== db_) return da < db_ ? -1 : 1;
  const ta = a.dueTime ?? "99:99";
  const tb = b.dueTime ?? "99:99";
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (PRIORITY_ORDER[a.priority] !== PRIORITY_ORDER[b.priority]) return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
  return b.createdAt - a.createdAt;
}

/**
 * "Today's focus" = every task due today (any status) + every overdue task
 * that is still open. Progress = completed focus tasks ÷ total focus tasks.
 */
export function getFocusTasks(userId: string, today: string): { tasks: TaskDTO[]; total: number; completed: number; overdue: number; percent: number } {
  const rows = getDb()
    .prepare(
      `${BASE_SELECT}
       WHERE t.user_id = ? AND t.due_date IS NOT NULL
         AND (t.due_date = ? OR (t.due_date < ? AND t.status != 'done'))`,
    )
    .all(userId, today, today) as TaskRow[];
  const tasks = rows.map(mapTask).sort(compareFocusTasks);
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === "done").length;
  const overdue = tasks.filter((t) => t.status !== "done" && t.dueDate !== null && t.dueDate < today).length;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { tasks, total, completed, overdue, percent };
}

export function getUpcomingTasks(userId: string, today: string, days = 7, limit = 8): TaskDTO[] {
  const to = addDaysKey(today, days);
  const rows = getDb()
    .prepare(
      `${BASE_SELECT}
       WHERE t.user_id = ? AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date > ? AND t.due_date <= ?
       ORDER BY t.due_date ASC, t.due_time IS NULL, t.due_time ASC,
         CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END
       LIMIT ?`,
    )
    .all(userId, today, to, limit) as TaskRow[];
  return rows.map(mapTask);
}
