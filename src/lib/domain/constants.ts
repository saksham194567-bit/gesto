/** Central product constants and palette mappings (no magic values in components). */

export const APP_NAME = "Gesto";
export const APP_TAGLINE = "Plan with purpose. Move with intent.";

export type Accent = "emerald" | "mint" | "sky" | "violet" | "amber" | "rose";

/** Hex values mirror the CSS accent tokens; used for SVG/canvas/Three.js where CSS vars are awkward. */
export const ACCENTS: Record<Accent, { hex: string; soft: string; label: string }> = {
  emerald: { hex: "#00E676", soft: "rgba(0, 230, 118, 0.16)", label: "Emerald" },
  mint: { hex: "#8CFFB0", soft: "rgba(140, 255, 176, 0.16)", label: "Mint" },
  sky: { hex: "#38BDF8", soft: "rgba(56, 189, 248, 0.16)", label: "Sky" },
  violet: { hex: "#A78BFA", soft: "rgba(167, 139, 250, 0.16)", label: "Violet" },
  amber: { hex: "#FFB454", soft: "rgba(255, 180, 84, 0.16)", label: "Amber" },
  rose: { hex: "#FB7185", soft: "rgba(251, 113, 133, 0.16)", label: "Rose" },
};

export const ACCENT_KEYS: Accent[] = ["emerald", "mint", "sky", "violet", "amber", "rose"];

export type Priority = "low" | "medium" | "high" | "urgent";
export const PRIORITIES: Priority[] = ["low", "medium", "high", "urgent"];
export const PRIORITY_META: Record<Priority, { label: string; hex: string; weight: number }> = {
  low: { label: "Low", hex: "#6F8F7D", weight: 0 },
  medium: { label: "Medium", hex: "#38BDF8", weight: 1 },
  high: { label: "High", hex: "#FFB454", weight: 2 },
  urgent: { label: "Urgent", hex: "#FB7185", weight: 3 },
};

export type TaskStatus = "todo" | "in_progress" | "done";
export const TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

export type TaskRecurrence = "daily" | "weekly" | "monthly" | "yearly";
export const TASK_RECURRENCES: TaskRecurrence[] = ["daily", "weekly", "monthly", "yearly"];
export const TASK_RECURRENCE_LABEL: Record<TaskRecurrence, string> = {
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};

export const TASK_CATEGORY_SUGGESTIONS = [
  "Work",
  "Personal",
  "Health",
  "Learning",
  "Errands",
  "Finance",
  "Side project",
];

export const AVATAR_PRESETS: { id: string; label: string; gradient: string }[] = [
  { id: "emerald", label: "Emerald", gradient: "linear-gradient(135deg, #00E676 0%, #0B7A4B 100%)" },
  { id: "mint", label: "Mint", gradient: "linear-gradient(135deg, #8CFFB0 0%, #128A63 100%)" },
  { id: "lagoon", label: "Lagoon", gradient: "linear-gradient(135deg, #38BDF8 0%, #0E5F8A 100%)" },
  { id: "violet", label: "Violet", gradient: "linear-gradient(135deg, #A78BFA 0%, #4C2E9E 100%)" },
  { id: "amber", label: "Amber", gradient: "linear-gradient(135deg, #FFB454 0%, #9A4F12 100%)" },
  { id: "rose", label: "Rose", gradient: "linear-gradient(135deg, #FB7185 0%, #8F1F3D 100%)" },
];

export const AVATAR_PRESET_IDS = AVATAR_PRESETS.map((p) => p.id);

export const LIMITS = {
  taskTitle: 200,
  taskDescription: 5000,
  taskCategory: 40,
  eventTitle: 200,
  eventDescription: 5000,
  habitName: 80,
  goalTitle: 160,
  milestoneTitle: 160,
  noteTitle: 160,
  noteContent: 100_000,
  noteTags: 12,
  mapTitle: 80,
  nodeTitle: 120,
  avatarDataUrlMaxBytes: 350_000,
} as const;

/** Minimum password length enforced everywhere. */
export const PASSWORD_MIN_LENGTH = 10;

/** Session policy (server-side). */
export const SESSION = {
  cookieName: "gesto_session",
  rollingDays: 30,
  absoluteDays: 90,
  renewWhenRemainingMs: 15 * 24 * 60 * 60 * 1000,
} as const;

/** One-time codes and links are valid for 30 minutes and are single-use. */
export const VERIFY_TOKEN_TTL_MS = 30 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 30 * 1000;

/** Client-side cache namespace for the SWR IndexedDB provider. */
export const SWR_CACHE_KEY = "gesto-swr-v1";
export const THEME_COOKIE = "gesto_theme";
