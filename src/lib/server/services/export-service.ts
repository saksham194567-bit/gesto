import "server-only";
import { getDb } from "@/lib/server/db";
import { getPreferences, getUserRowById } from "@/lib/server/auth/session";
import { computeGoalProgress, type GoalMode, type GoalStatus } from "@/lib/domain/goals";
import { parseHabitFrequency } from "@/lib/domain/habits";
import { parseRecurrence, type EventColor } from "@/lib/domain/recurrence";
import { listTasks } from "@/lib/server/services/tasks";
import { listNotes } from "@/lib/server/services/notes";
import type { ExportData, ThemePreference } from "@/lib/types";

/** Builds a complete JSON export of everything the user owns. */
export function exportAccount(userId: string, now: number = Date.now()): ExportData {
  const db = getDb();
  const user = getUserRowById(userId);
  if (!user) throw new Error("User not found for export");
  const prefs = getPreferences(userId);

  const tasks = listTasks(userId, {}).tasks;

  const eventRows = db.prepare("SELECT * FROM events WHERE user_id = ? ORDER BY starts_at ASC").all(userId) as {
    id: string;
    title: string;
    description: string;
    location: string;
    color: EventColor;
    all_day: number;
    starts_at: number;
    ends_at: number;
    timezone: string;
    recurrence: string | null;
    created_at: number;
    updated_at: number;
  }[];
  const exceptionRows = db.prepare("SELECT * FROM event_exceptions WHERE user_id = ?").all(userId) as {
    id: string;
    event_id: string;
    occurrence_date: string;
    cancelled: number;
    title: string | null;
    description: string | null;
    location: string | null;
    color: EventColor | null;
    all_day: number | null;
    starts_at: number | null;
    ends_at: number | null;
    created_at: number;
    updated_at: number;
  }[];
  const events: ExportData["events"] = eventRows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    location: r.location,
    color: r.color,
    allDay: r.all_day === 1,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    timezone: r.timezone,
    recurrence: parseRecurrence(r.recurrence),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    exceptions: exceptionRows
      .filter((e) => e.event_id === r.id)
      .map((e) => ({
        occurrenceDate: e.occurrence_date,
        cancelled: e.cancelled === 1,
        title: e.title,
        description: e.description,
        location: e.location,
        color: e.color,
        allDay: e.all_day === null ? null : e.all_day === 1,
        startsAt: e.starts_at,
        endsAt: e.ends_at,
      })),
  }));

  const habitRows = db.prepare("SELECT * FROM habits WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC").all(userId) as {
    id: string;
    name: string;
    description: string;
    icon: string;
    color: string;
    kind: "binary" | "quantitative";
    target_value: number;
    unit: string;
    step_value: number;
    frequency: string;
    archived_at: number | null;
    sort_order: number;
    created_at: number;
    updated_at: number;
  }[];
  const entryRows = db.prepare("SELECT habit_id, date, value FROM habit_entries WHERE user_id = ? ORDER BY date ASC").all(userId) as {
    habit_id: string;
    date: string;
    value: number;
  }[];
  const habits: ExportData["habits"] = habitRows.map((h) => ({
    id: h.id,
    name: h.name,
    description: h.description,
    icon: h.icon,
    color: h.color as ExportData["habits"][number]["color"],
    kind: h.kind,
    targetValue: h.target_value,
    unit: h.unit,
    stepValue: h.step_value,
    frequency: parseHabitFrequency(h.frequency),
    archivedAt: h.archived_at,
    sortOrder: h.sort_order,
    createdAt: h.created_at,
    updatedAt: h.updated_at,
    entries: entryRows.filter((e) => e.habit_id === h.id).map((e) => ({ date: e.date, value: e.value })),
  }));

  const goalRows = db.prepare("SELECT * FROM goals WHERE user_id = ? ORDER BY created_at ASC").all(userId) as {
    id: string;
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
  }[];
  const msRows = db.prepare("SELECT * FROM milestones WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC").all(userId) as {
    id: string;
    goal_id: string;
    title: string;
    due_date: string | null;
    completed_at: number | null;
    sort_order: number;
    created_at: number;
    updated_at: number;
  }[];
  const goals: ExportData["goals"] = goalRows.map((g) => {
    const milestones = msRows
      .filter((m) => m.goal_id === g.id)
      .map((m) => ({
        id: m.id,
        goalId: m.goal_id,
        title: m.title,
        dueDate: m.due_date,
        completedAt: m.completed_at,
        sortOrder: m.sort_order,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      }));
    const progress = computeGoalProgress(
      { progressMode: g.progress_mode, targetValue: g.target_value, currentValue: g.current_value },
      milestones.map((m) => ({ completedAt: m.completedAt })),
    );
    return {
      id: g.id,
      title: g.title,
      description: g.description,
      category: g.category,
      targetDate: g.target_date,
      status: g.status,
      progressMode: g.progress_mode,
      metricUnit: g.metric_unit,
      targetValue: g.target_value,
      currentValue: g.current_value,
      completedAt: g.completed_at,
      createdAt: g.created_at,
      updatedAt: g.updated_at,
      milestones,
      progressPercent: progress.percent,
    };
  });

  const notes = listNotes(userId, { sort: "updated" }).notes;

  const mapRows = db.prepare("SELECT * FROM mind_maps WHERE user_id = ? ORDER BY created_at ASC").all(userId) as {
    id: string;
    title: string;
    description: string;
    created_at: number;
    updated_at: number;
  }[];
  const nodeRows = db
    .prepare("SELECT * FROM mind_map_nodes WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(userId) as { id: string; map_id: string; parent_id: string | null; title: string; note: string; sort_order: number }[];
  const mindMaps: ExportData["mindMaps"] = mapRows.map((m) => ({
    id: m.id,
    title: m.title,
    description: m.description,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    nodes: nodeRows
      .filter((n) => n.map_id === m.id)
      .map((n) => ({ id: n.id, parentId: n.parent_id, title: n.title, note: n.note, sortOrder: n.sort_order })),
  }));

  return {
    exportedAt: new Date(now).toISOString(),
    app: "Gesto",
    version: 1,
    account: {
      email: user.email,
      displayName: user.display_name,
      avatar: user.avatar,
      emailVerifiedAt: user.email_verified_at,
      createdAt: user.created_at,
      preferences: { ...prefs, theme: prefs.theme as ThemePreference },
    },
    tasks,
    events,
    habits,
    goals,
    notes,
    mindMaps,
  };
}
