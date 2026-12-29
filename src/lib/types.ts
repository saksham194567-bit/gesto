/** Shared DTO types used by API routes and the client. */
import type { DateFormat, TimeFormat } from "@/lib/domain/dates";
import type { Accent, Priority, TaskRecurrence, TaskStatus } from "@/lib/domain/constants";
import type { EventColor, EventOccurrence, RecurrenceRule } from "@/lib/domain/recurrence";
import type { HabitFrequency, HabitIcon, HabitStats } from "@/lib/domain/habits";
import type { GoalMode, GoalProgress, GoalStatus } from "@/lib/domain/goals";

export type ThemePreference = "dark" | "light" | "system";

export interface UserPreferences {
  theme: ThemePreference;
  timezone: string;
  weekStartsOn: 0 | 1;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  avatar: string | null;
  emailVerified: boolean;
  createdAt: number;
  preferences: UserPreferences;
}

export interface SessionInfo {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  userAgent: string | null;
  ip: string | null;
  current: boolean;
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export interface TaskDTO {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  category: string | null;
  goalId: string | null;
  goalTitle: string | null;
  recurrence: TaskRecurrence | null;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface TaskListResponse {
  tasks: TaskDTO[];
  categories: string[];
  total: number;
}

// ── Events ───────────────────────────────────────────────────────────────────

export type { EventOccurrence, RecurrenceRule, EventColor };

export type EventOccurrenceDTO = EventOccurrence;

export interface EventListResponse {
  occurrences: EventOccurrence[];
  timezone: string;
}

export interface EventMasterDTO {
  id: string;
  title: string;
  description: string;
  location: string;
  color: EventColor;
  allDay: boolean;
  startsAt: number;
  endsAt: number;
  timezone: string;
  recurrence: RecurrenceRule | null;
  createdAt: number;
  updatedAt: number;
}

// ── Habits ───────────────────────────────────────────────────────────────────

export interface HabitDTO {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: Accent;
  kind: "binary" | "quantitative";
  targetValue: number;
  unit: string;
  stepValue: number;
  frequency: HabitFrequency;
  archivedAt: number | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface HabitEntryDTO {
  id: string;
  habitId: string;
  date: string;
  value: number;
}

export interface HabitWithStats extends HabitDTO {
  entries: HabitEntryDTO[];
  stats: HabitStats;
}

export interface HabitListResponse {
  habits: HabitWithStats[];
  today: string;
}

export type { HabitFrequency, HabitIcon, HabitStats };

// ── Goals ────────────────────────────────────────────────────────────────────

export interface MilestoneDTO {
  id: string;
  goalId: string;
  title: string;
  dueDate: string | null;
  completedAt: number | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface GoalDTO {
  id: string;
  title: string;
  description: string;
  category: string;
  targetDate: string | null;
  status: GoalStatus;
  progressMode: GoalMode;
  metricUnit: string;
  targetValue: number | null;
  currentValue: number;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  milestones: MilestoneDTO[];
  progress: GoalProgress;
  linkedTasks: { total: number; done: number };
}

export interface GoalListResponse {
  goals: GoalDTO[];
  categories: string[];
}

// ── Notes ────────────────────────────────────────────────────────────────────

export interface NoteDTO {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface NoteListResponse {
  notes: NoteDTO[];
  tags: string[];
}

// ── Mind maps ────────────────────────────────────────────────────────────────

export interface MindMapNodeDTO {
  id: string;
  mapId: string;
  parentId: string | null;
  title: string;
  note: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface MindMapSummaryDTO {
  id: string;
  title: string;
  description: string;
  nodeCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface MindMapDetailDTO extends MindMapSummaryDTO {
  nodes: MindMapNodeDTO[];
  viewport: { x: number; y: number; zoom: number } | null;
}

// ── Dashboard / analytics / search ───────────────────────────────────────────

export interface CalendarActivityResponse {
  from: string;
  to: string;
  counts: Record<string, { events: number; tasks: number }>;
}

export interface DashboardData {
  today: string;
  now: number;
  focus: {
    tasks: TaskDTO[];
    total: number;
    completed: number;
    overdue: number;
    percent: number;
  };
  upcoming: TaskDTO[];
  allOpenCount: number;
  totalTaskCount: number;
  habits: HabitWithStats[];
  goals: GoalDTO[];
  notes: NoteDTO[];
  mindMap: { summary: MindMapSummaryDTO; nodes: MindMapNodeDTO[] } | null;
  activity: Record<string, { events: number; tasks: number }>;
  month: { year: number; month: number };
}

export interface ActivityBucket {
  key: string;
  label: string;
  from: string;
  to: string;
  tasksCompleted: number;
  tasksCreated: number;
  habitCompletions: number;
  events: number;
}

export interface HabitAnalytics {
  id: string;
  name: string;
  color: Accent;
  kind: "binary" | "quantitative";
  unit: string;
  targetValue: number;
  frequency: HabitFrequency;
  completions: number;
  expected: number;
  rate: number; // 0..1
  currentStreak: number;
  bestStreak: number;
  series: { key: string; value: number }[];
  archived: boolean;
}

export interface AnalyticsData {
  range: { key: "7d" | "30d" | "90d" | "12m"; from: string; to: string; label: string; bucket: "day" | "month" };
  summary: {
    tasksCompleted: number;
    tasksCreated: number;
    openTasks: number;
    overdueTasks: number;
    overdueRate: number | null; // overdue ÷ (open + completed in range)… defined below
    habitRate: number | null;
    goalAvgProgress: number | null;
    activeGoals: number;
    completedGoals: number;
    eventsInRange: number;
    scheduledMinutes: number; // total minutes of timed events overlapping the range
  };
  buckets: ActivityBucket[];
  tasksByPriority: { priority: Priority; open: number; completedInRange: number }[];
  habits: HabitAnalytics[];
  goals: {
    id: string;
    title: string;
    category: string;
    status: GoalStatus;
    percent: number;
    targetDate: string | null;
    progressMode: GoalMode;
  }[];
  upcomingDeadlines: {
    kind: "task" | "milestone" | "goal" | "event";
    id: string;
    title: string;
    date: string;
    time: string | null;
    meta: string;
    href: string;
  }[];
  definitions: { key: string; label: string; formula: string }[];
}

export interface SearchResults {
  query: string;
  tasks: { id: string; title: string; status: TaskStatus; dueDate: string | null; priority: Priority }[];
  events: { eventId: string; occurrenceDate: string; title: string; startsAt: number; allDay: boolean }[];
  habits: { id: string; name: string; archived: boolean }[];
  goals: { id: string; title: string; status: GoalStatus }[];
  notes: { id: string; title: string; snippet: string; tags: string[]; updatedAt: number }[];
  mindMaps: { id: string; title: string; matchedNode: string | null }[];
  total: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fieldErrors?: Record<string, string>;
    retryAfterSeconds?: number;
  };
}

export interface ExportData {
  exportedAt: string;
  app: string;
  version: number;
  account: {
    email: string;
    displayName: string;
    avatar: string | null;
    emailVerifiedAt: number | null;
    createdAt: number;
    preferences: UserPreferences;
  };
  tasks: TaskDTO[];
  events: (EventMasterDTO & {
    exceptions: {
      occurrenceDate: string;
      cancelled: boolean;
      title: string | null;
      description: string | null;
      location: string | null;
      color: EventColor | null;
      allDay: boolean | null;
      startsAt: number | null;
      endsAt: number | null;
    }[];
  })[];
  habits: (HabitDTO & { entries: { date: string; value: number }[] })[];
  goals: (Omit<GoalDTO, "progress" | "linkedTasks"> & { progressPercent: number })[];
  notes: NoteDTO[];
  mindMaps: { id: string; title: string; description: string; createdAt: number; updatedAt: number; nodes: { id: string; parentId: string | null; title: string; note: string; sortOrder: number }[] }[];
}
