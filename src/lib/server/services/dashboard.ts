import "server-only";
import { getDb } from "@/lib/server/db";
import { getPreferences } from "@/lib/server/auth/session";
import { addDaysKey, monthGrid, parseDateKey, todayKey } from "@/lib/domain/dates";
import { getCalendarActivity } from "@/lib/server/services/events";
import { getFocusTasks, getUpcomingTasks } from "@/lib/server/services/tasks";
import { listHabits } from "@/lib/server/services/habits";
import { listGoals } from "@/lib/server/services/goals";
import { listNotes } from "@/lib/server/services/notes";
import { getMindMap, listMindMaps } from "@/lib/server/services/mindmaps";
import type { DashboardData } from "@/lib/types";

/** Single aggregated payload for the Home dashboard — every field comes from persisted records. */
export function getDashboard(userId: string, now: number = Date.now()): DashboardData {
  const prefs = getPreferences(userId);
  const today = todayKey(prefs.timezone, now);
  const { year, month } = parseDateKey(today);
  const db = getDb();

  const focus = getFocusTasks(userId, today);
  const upcoming = getUpcomingTasks(userId, today, 7, 8);
  const allOpenCount = (db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND status != 'done'").get(userId) as { n: number }).n;
  const totalTaskCount = (db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ?").get(userId) as { n: number }).n;

  const habits = listHabits(userId, { from: addDaysKey(today, -6), to: today, now }).habits;

  const activeGoals = listGoals(userId, { status: "active", sort: "target" }).goals.slice(0, 3);
  const recentNotes = listNotes(userId, { sort: "updated" }).notes.slice(0, 3);

  const maps = listMindMaps(userId);
  const latestMap = maps[0] ? getMindMap(userId, maps[0].id) : null;

  const grid = monthGrid(year, month, prefs.weekStartsOn);
  const gridStart = grid[0][0];
  const gridEnd = grid[grid.length - 1][6];
  const activity = getCalendarActivity(userId, gridStart, gridEnd);

  return {
    today,
    now,
    focus,
    upcoming,
    allOpenCount,
    totalTaskCount,
    habits,
    goals: activeGoals,
    notes: recentNotes,
    mindMap: latestMap
      ? {
          summary: {
            id: latestMap.id,
            title: latestMap.title,
            description: latestMap.description,
            nodeCount: latestMap.nodeCount,
            createdAt: latestMap.createdAt,
            updatedAt: latestMap.updatedAt,
          },
          nodes: latestMap.nodes,
        }
      : null,
    activity,
    month: { year, month },
  };
}
