import "server-only";
import { getDb } from "@/lib/server/db";
import { badRequest, notFound } from "@/lib/server/errors";
import { newId } from "@/lib/server/auth/tokens";
import {
  computeGoalProgress,
  goalTargetReached,
  type GoalMode,
  type GoalStatus,
} from "@/lib/domain/goals";
import type { GoalDTO, GoalListResponse, MilestoneDTO } from "@/lib/types";
import type { z } from "zod";
import type { goalCreateSchema, goalUpdateSchema, milestoneCreateSchema, milestoneUpdateSchema } from "@/lib/validation/schemas";

interface GoalRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: string;
  target_date: string | null;
  status: GoalStatus;
  progress_mode: GoalMode;
  metric_unit: string;
  target_value: number | null;
  current_value: number;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
}

interface MilestoneRow {
  id: string;
  goal_id: string;
  user_id: string;
  title: string;
  due_date: string | null;
  completed_at: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

function mapMilestone(row: MilestoneRow): MilestoneDTO {
  return {
    id: row.id,
    goalId: row.goal_id,
    title: row.title,
    dueDate: row.due_date,
    completedAt: row.completed_at,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildGoalDTO(row: GoalRow, milestones: MilestoneDTO[], linkedTasks: { total: number; done: number }): GoalDTO {
  const progress = computeGoalProgress(
    { progressMode: row.progress_mode, targetValue: row.target_value, currentValue: row.current_value },
    milestones.map((m) => ({ completedAt: m.completedAt })),
  );
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    targetDate: row.target_date,
    status: row.status,
    progressMode: row.progress_mode,
    metricUnit: row.metric_unit,
    targetValue: row.target_value,
    currentValue: row.current_value,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    milestones,
    progress,
    linkedTasks,
  };
}

function loadGoalDTOs(userId: string, filterGoalId?: string): GoalDTO[] {
  const db = getDb();
  const goals = (
    filterGoalId
      ? db.prepare("SELECT * FROM goals WHERE user_id = ? AND id = ?").all(userId, filterGoalId)
      : db.prepare("SELECT * FROM goals WHERE user_id = ? ORDER BY updated_at DESC").all(userId)
  ) as GoalRow[];
  const milestones = (
    filterGoalId
      ? db.prepare("SELECT * FROM milestones WHERE user_id = ? AND goal_id = ? ORDER BY sort_order ASC, created_at ASC").all(userId, filterGoalId)
      : db.prepare("SELECT * FROM milestones WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC").all(userId)
  ) as MilestoneRow[];
  const taskCounts = (
    filterGoalId
      ? db
          .prepare(
            "SELECT goal_id, COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done FROM tasks WHERE user_id = ? AND goal_id = ? GROUP BY goal_id",
          )
          .all(userId, filterGoalId)
      : db
          .prepare(
            "SELECT goal_id, COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done FROM tasks WHERE user_id = ? AND goal_id IS NOT NULL GROUP BY goal_id",
          )
          .all(userId)
  ) as { goal_id: string; total: number; done: number }[];

  const msByGoal = new Map<string, MilestoneDTO[]>();
  for (const m of milestones) {
    const dto = mapMilestone(m);
    const list = msByGoal.get(m.goal_id);
    if (list) list.push(dto);
    else msByGoal.set(m.goal_id, [dto]);
  }
  const tasksByGoal = new Map(taskCounts.map((t) => [t.goal_id, { total: t.total, done: t.done ?? 0 }]));
  return goals.map((g) => buildGoalDTO(g, msByGoal.get(g.id) ?? [], tasksByGoal.get(g.id) ?? { total: 0, done: 0 }));
}

export function listGoals(
  userId: string,
  query: { status?: string; category?: string; q?: string; sort?: string } = {},
): GoalListResponse {
  let goals = loadGoalDTOs(userId);
  const categories = [...new Set(loadGoalsCategories(userId))];

  if (query.status) {
    const wanted = new Set(
      query.status
        .split(",")
        .map((s) => s.trim())
        .filter((s): s is GoalStatus => ["active", "paused", "completed", "archived"].includes(s)),
    );
    if (wanted.size > 0) goals = goals.filter((g) => wanted.has(g.status));
  }
  if (query.category) goals = goals.filter((g) => g.category.toLowerCase() === (query.category as string).toLowerCase());
  if (query.q) {
    const needle = query.q.toLowerCase();
    goals = goals.filter(
      (g) =>
        g.title.toLowerCase().includes(needle) ||
        g.description.toLowerCase().includes(needle) ||
        g.category.toLowerCase().includes(needle),
    );
  }
  switch (query.sort) {
    case "progress":
      goals.sort((a, b) => b.progress.percent - a.progress.percent);
      break;
    case "progress_asc":
      goals.sort((a, b) => a.progress.percent - b.progress.percent);
      break;
    case "target":
      goals.sort((a, b) => {
        if (!a.targetDate && !b.targetDate) return 0;
        if (!a.targetDate) return 1;
        if (!b.targetDate) return -1;
        return a.targetDate < b.targetDate ? -1 : 1;
      });
      break;
    case "title":
      goals.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case "created":
      goals.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case "updated":
    default:
      goals.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  return { goals, categories };
}

function loadGoalsCategories(userId: string): string[] {
  const rows = getDb()
    .prepare("SELECT DISTINCT category FROM goals WHERE user_id = ? ORDER BY category COLLATE NOCASE")
    .all(userId) as { category: string }[];
  return rows.map((r) => r.category);
}

export function getGoal(userId: string, goalId: string): GoalDTO {
  const list = loadGoalDTOs(userId, goalId);
  if (list.length === 0) throw notFound("Goal");
  return list[0];
}

function getGoalRow(userId: string, goalId: string): GoalRow | undefined {
  return getDb().prepare("SELECT * FROM goals WHERE id = ? AND user_id = ?").get(goalId, userId) as GoalRow | undefined;
}

export function createGoal(userId: string, input: z.infer<typeof goalCreateSchema>, now: number = Date.now()): GoalDTO {
  const db = getDb();
  const id = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM goals WHERE id = ?").get(id)) {
    throw badRequest("A goal with this identifier already exists. Refresh and try again.", undefined, "duplicate_id");
  }
  const mode: GoalMode = input.progressMode ?? "milestones";
  if (mode === "metric" && !(typeof input.targetValue === "number" && input.targetValue > 0)) {
    throw badRequest("Measurable goals need a target value greater than 0.", { targetValue: "Enter a target greater than 0" });
  }
  const status: GoalStatus = input.status ?? "active";
  db.prepare(
    `INSERT INTO goals (id, user_id, title, description, category, target_date, status, progress_mode, metric_unit, target_value, current_value, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    input.title,
    input.description ?? "",
    input.category?.trim() || "Personal",
    input.targetDate ?? null,
    status,
    mode,
    mode === "metric" ? (input.metricUnit ?? "").trim() : "",
    mode === "metric" ? (input.targetValue as number) : null,
    mode === "metric" ? (input.currentValue ?? 0) : 0,
    status === "completed" ? now : null,
    now,
    now,
  );
  reconcileGoalCompletion(userId, id, now, { reopenIfIncomplete: false });
  return getGoal(userId, id);
}

/**
 * Keeps `status`/`completed_at` consistent with derived progress:
 *  - an active goal whose target is reached becomes completed
 *  - (optionally) a completed goal that is no longer at its target reopens
 * Paused and archived goals are never touched automatically.
 */
function reconcileGoalCompletion(
  userId: string,
  goalId: string,
  now: number,
  opts: { reopenIfIncomplete: boolean },
): void {
  const db = getDb();
  const row = getGoalRow(userId, goalId);
  if (!row) return;
  if (row.status !== "active" && row.status !== "completed") return;
  const milestones = db
    .prepare("SELECT completed_at FROM milestones WHERE goal_id = ? AND user_id = ?")
    .all(goalId, userId) as { completed_at: number | null }[];
  const reached = goalTargetReached(
    { progressMode: row.progress_mode, targetValue: row.target_value, currentValue: row.current_value },
    milestones.map((m) => ({ completedAt: m.completed_at })),
  );
  if (reached && row.status === "active") {
    db.prepare("UPDATE goals SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
      now,
      Math.max(now, row.updated_at + 1),
      goalId,
      userId,
    );
  } else if (!reached && row.status === "completed" && opts.reopenIfIncomplete) {
    db.prepare("UPDATE goals SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?").run(
      Math.max(now, row.updated_at + 1),
      goalId,
      userId,
    );
  }
}

export function updateGoal(userId: string, goalId: string, input: z.infer<typeof goalUpdateSchema>, now: number = Date.now()): GoalDTO {
  const db = getDb();
  const row = getGoalRow(userId, goalId);
  if (!row) throw notFound("Goal");

  const mode: GoalMode = input.progressMode ?? row.progress_mode;
  const targetValue = input.targetValue !== undefined ? input.targetValue : row.target_value;
  const currentValue = input.currentValue !== undefined ? input.currentValue : row.current_value;
  if (mode === "metric" && !(typeof targetValue === "number" && targetValue > 0)) {
    throw badRequest("Measurable goals need a target value greater than 0.", { targetValue: "Enter a target greater than 0" });
  }

  let status: GoalStatus = input.status ?? row.status;
  let completedAt = row.completed_at;
  if (input.status !== undefined) {
    if (status === "completed") completedAt = row.status === "completed" ? row.completed_at : now;
    else completedAt = null;
  }

  const progressTouched =
    input.currentValue !== undefined || input.targetValue !== undefined || input.progressMode !== undefined;
  if (input.status === undefined && mode === "metric" && progressTouched) {
    // Let reconciliation decide below; reset stale completion flags first.
    status = row.status;
    completedAt = row.completed_at;
  }

  db.prepare(
    `UPDATE goals SET title = ?, description = ?, category = ?, target_date = ?, status = ?, progress_mode = ?, metric_unit = ?, target_value = ?, current_value = ?, completed_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(
    input.title ?? row.title,
    input.description ?? row.description,
    input.category?.trim() || row.category,
    input.targetDate === undefined ? row.target_date : input.targetDate,
    status,
    mode,
    (input.metricUnit ?? row.metric_unit ?? "").trim(),
    targetValue,
    currentValue,
    completedAt,
    Math.max(now, row.updated_at + 1),
    goalId,
    userId,
  );

  // Explicit status changes are respected as-is; otherwise reconcile with progress.
  if (input.status === undefined) {
    reconcileGoalCompletion(userId, goalId, now, { reopenIfIncomplete: progressTouched });
  }
  return getGoal(userId, goalId);
}

export function deleteGoal(userId: string, goalId: string): void {
  const res = getDb().prepare("DELETE FROM goals WHERE id = ? AND user_id = ?").run(goalId, userId);
  if (res.changes === 0) throw notFound("Goal");
}

// ── Milestones ───────────────────────────────────────────────────────────────

export function addMilestone(userId: string, goalId: string, input: z.infer<typeof milestoneCreateSchema>, now: number = Date.now()): GoalDTO {
  const db = getDb();
  const goal = getGoalRow(userId, goalId);
  if (!goal) throw notFound("Goal");
  const id = input.id ?? newId();
  if (db.prepare("SELECT user_id FROM milestones WHERE id = ?").get(id)) {
    throw badRequest("A milestone with this identifier already exists. Refresh and try again.", undefined, "duplicate_id");
  }
  const maxOrder = (
    db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS m FROM milestones WHERE goal_id = ? AND user_id = ?").get(goalId, userId) as { m: number }
  ).m;
  const run = db.transaction(() => {
    db.prepare(
      "INSERT INTO milestones (id, goal_id, user_id, title, due_date, completed_at, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)",
    ).run(id, goalId, userId, input.title, input.dueDate ?? null, maxOrder + 1, now, now);
    db.prepare("UPDATE goals SET updated_at = ? WHERE id = ? AND user_id = ?").run(Math.max(now, goal.updated_at + 1), goalId, userId);
  });
  run();
  return getGoal(userId, goalId);
}

function getMilestoneRow(userId: string, milestoneId: string): MilestoneRow | undefined {
  return getDb().prepare("SELECT * FROM milestones WHERE id = ? AND user_id = ?").get(milestoneId, userId) as MilestoneRow | undefined;
}

export function updateMilestone(
  userId: string,
  milestoneId: string,
  input: z.infer<typeof milestoneUpdateSchema>,
  now: number = Date.now(),
): GoalDTO {
  const db = getDb();
  const row = getMilestoneRow(userId, milestoneId);
  if (!row) throw notFound("Milestone");
  // The goal must still belong to the same user (defence in depth).
  const goal = getGoalRow(userId, row.goal_id);
  if (!goal) throw notFound("Milestone");

  let completedAt = row.completed_at;
  if (input.completed === true) completedAt = row.completed_at ?? now;
  if (input.completed === false) completedAt = null;

  const run = db.transaction(() => {
    db.prepare("UPDATE milestones SET title = ?, due_date = ?, completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
      input.title ?? row.title,
      input.dueDate === undefined ? row.due_date : input.dueDate,
      completedAt,
      Math.max(now, row.updated_at + 1),
      milestoneId,
      userId,
    );
    db.prepare("UPDATE goals SET updated_at = ? WHERE id = ? AND user_id = ?").run(Math.max(now, goal.updated_at + 1), row.goal_id, userId);
    reconcileGoalCompletion(userId, row.goal_id, now, { reopenIfIncomplete: true });
  });
  run();
  return getGoal(userId, row.goal_id);
}

export function deleteMilestone(userId: string, milestoneId: string, now: number = Date.now()): GoalDTO {
  const db = getDb();
  const row = getMilestoneRow(userId, milestoneId);
  if (!row) throw notFound("Milestone");
  const goal = getGoalRow(userId, row.goal_id);
  if (!goal) throw notFound("Milestone");
  const run = db.transaction(() => {
    db.prepare("DELETE FROM milestones WHERE id = ? AND user_id = ?").run(milestoneId, userId);
    db.prepare("UPDATE goals SET updated_at = ? WHERE id = ? AND user_id = ?").run(Math.max(now, goal.updated_at + 1), row.goal_id, userId);
    reconcileGoalCompletion(userId, row.goal_id, now, { reopenIfIncomplete: true });
  });
  run();
  return getGoal(userId, row.goal_id);
}
