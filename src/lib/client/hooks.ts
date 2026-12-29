"use client";

import { useSWRTyped, key } from "./swr";
import type {
  TaskDTO,
  TaskListResponse,
  HabitWithStats,
  HabitListResponse,
  GoalDTO,
  GoalListResponse,
  NoteDTO,
  NoteListResponse,
  MindMapDetailDTO,
  MindMapSummaryDTO,
  DashboardData,
  AnalyticsData,
  SearchResults,
  EventOccurrence,
  EventListResponse,
  SessionUser,
  SessionInfo,
} from "@/lib/types";

type Params = Record<string, string | number | boolean | null | undefined>;

/** ── Account ── */
export function useMe() {
  return useSWRTyped<{ user: SessionUser }>("/api/auth/me");
}

export function useSessions() {
  return useSWRTyped<{ sessions: SessionInfo[] }>("/api/account/sessions");
}

/** ── Tasks ── */
export function useTasks(params?: Params) {
  return useSWRTyped<TaskListResponse>(key("/api/v1/tasks", params));
}

export function useTask(id: string | null) {
  return useSWRTyped<TaskDTO>(id ? `/api/v1/tasks/${id}` : null);
}

/** ── Habits ── */
export function useHabits(params?: Params) {
  return useSWRTyped<HabitListResponse>(key("/api/v1/habits", params));
}

export function useHabit(id: string | null, now?: number) {
  const k = id ? key(`/api/v1/habits/${id}`, now ? { now } : undefined) : null;
  return useSWRTyped<HabitWithStats>(k);
}

/** ── Goals ── */
export function useGoals(params?: Params) {
  return useSWRTyped<GoalListResponse>(key("/api/v1/goals", params));
}

export function useGoal(id: string | null) {
  return useSWRTyped<GoalDTO>(id ? `/api/v1/goals/${id}` : null);
}

/** ── Notes ── */
export function useNotes(params?: Params) {
  return useSWRTyped<NoteListResponse>(key("/api/v1/notes", params));
}

export function useNote(id: string | null) {
  return useSWRTyped<NoteDTO>(id ? `/api/v1/notes/${id}` : null);
}

/** ── Mind maps ── */
export function useMindMaps() {
  return useSWRTyped<{ maps: MindMapSummaryDTO[] }>("/api/v1/mindmaps");
}

export function useMindMap(id: string | null) {
  return useSWRTyped<MindMapDetailDTO>(id ? `/api/v1/mindmaps/${id}` : null);
}

/** ── Calendar ── */
export function useCalendarOccurrences(start: number | null, end: number | null, tz?: string) {
  return useSWRTyped<EventListResponse>(
    start != null && end != null
      ? key("/api/v1/events", { start, end, ...(tz ? { timezone: tz } : {}) })
      : null,
  );
}

export function useCalendarActivity(from: string, to: string) {
  return useSWRTyped<{ from: string; to: string; counts: Record<string, { events: number; tasks: number }> }>(
    key("/api/v1/calendar/activity", { from, to }),
  );
}

/** ── Dashboard / analytics / search ── */
export function useDashboard(now?: number) {
  const k = key("/api/v1/dashboard", now ? { now } : undefined);
  return useSWRTyped<DashboardData>(k);
}

export function useAnalytics(range?: string) {
  return useSWRTyped<AnalyticsData>(key("/api/v1/analytics", range ? { range } : undefined));
}

export function useSearch(q: string, now?: number) {
  return useSWRTyped<SearchResults>(
    q.trim() ? key("/api/v1/search", { q: q.trim(), ...(now ? { now } : {}) }) : null,
  );
}

export function useEvents() {
  return useSWRTyped<EventOccurrence[]>("/api/v1/events");
}
