/**
 * Zod schemas shared by API routes and client forms. The server always
 * re-validates every request body and query string with these schemas.
 */
import { z } from "zod";
import {
  AVATAR_PRESET_IDS,
  LIMITS,
  PASSWORD_MIN_LENGTH,
  PRIORITIES,
  TASK_RECURRENCES,
  TASK_STATUSES,
  ACCENT_KEYS,
} from "@/lib/domain/constants";
import { isDateKey, isTimeString, isValidTimeZone } from "@/lib/domain/dates";
import { HABIT_ICONS } from "@/lib/domain/habits";
import { GOAL_MODES, GOAL_STATUSES } from "@/lib/domain/goals";
import { EVENT_COLORS, RECURRENCE_FREQS } from "@/lib/domain/recurrence";

// ── Primitives ───────────────────────────────────────────────────────────────

export const uuidSchema = z.uuid("Invalid identifier");

export const emailSchema = z
  .string()
  .trim()
  .max(254, "Email is too long")
  .pipe(z.email("Enter a valid email address"))
  .transform((v) => v.toLowerCase());

const COMMON_PASSWORDS = new Set([
  "password12",
  "password123",
  "1234567890",
  "qwerty12345",
  "gesto12345",
  "letmein1234",
  "iloveyou123",
  "welcome1234",
]);

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, "Password must be 128 characters or fewer")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Include at least one letter and one number")
  .refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), "That password is too common — pick something less predictable");

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Display name is required")
  .max(60, "Display name must be 60 characters or fewer");

export const timezoneSchema = z
  .string()
  .trim()
  .refine(isValidTimeZone, "Choose a valid time zone");

export const dateKeySchema = z
  .string()
  .refine(isDateKey, "Use a valid date in YYYY-MM-DD format");

export const timeOfDaySchema = z
  .string()
  .refine(isTimeString, "Use a valid time in HH:MM format");

export const themeSchema = z.enum(["dark", "light", "system"]);
export const timeFormatSchema = z.enum(["12h", "24h"]);
export const dateFormatSchema = z.enum(["us", "eu", "iso"]);
export const accentSchema = z.enum(ACCENT_KEYS);
export const prioritySchema = z.enum(PRIORITIES);
export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskRecurrenceSchema = z.enum(TASK_RECURRENCES);
export const habitColorSchema = z.enum(["emerald", "mint", "sky", "violet", "amber", "rose"]);
export const habitIconSchema = z.enum(HABIT_ICONS);

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer`);

const optionalNullableText = (max: number, label: string) =>
  z
    .union([z.string().trim().max(max, `${label} must be ${max} characters or fewer`), z.null()])
    .optional();

const nullableDateKey = z.union([dateKeySchema, z.null()]).optional();
const nullableUuid = z.union([uuidSchema, z.null()]).optional();

// ── Auth / account ───────────────────────────────────────────────────────────

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
  timezone: timezoneSchema.optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});

export const verifyEmailSchema = z
  .object({
    token: z.string().min(10).max(200).optional(),
    email: emailSchema.optional(),
    code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code").optional(),
  })
  .refine((v) => Boolean(v.token) || Boolean(v.code), {
    message: "Enter the 6-digit verification code",
    path: ["code"],
  });

export const resendVerificationSchema = z.object({
  email: emailSchema.optional(),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10).max(200).optional(),
    email: emailSchema.optional(),
    code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code").optional(),
    password: passwordSchema,
  })
  .refine((v) => Boolean(v.token) || Boolean(v.code), {
    message: "Enter the 6-digit reset code",
    path: ["code"],
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: passwordSchema,
});

export const updateProfileSchema = z.object({
  displayName: displayNameSchema.optional(),
  email: emailSchema.optional(),
  avatar: z
    .union([
      z.enum(AVATAR_PRESET_IDS as [string, ...string[]]),
      z
        .string()
        .max(LIMITS.avatarDataUrlMaxBytes, "Avatar image is too large (max ~250 KB)")
        .refine(
          (v) => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(v),
          "Avatar must be a PNG, JPEG or WebP image",
        ),
      z.null(),
    ])
    .optional(),
});

export const updatePreferencesSchema = z.object({
  theme: themeSchema.optional(),
  timezone: timezoneSchema.optional(),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
  timeFormat: timeFormatSchema.optional(),
  dateFormat: dateFormatSchema.optional(),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Password is required").max(128),
  confirm: z.literal("DELETE", { message: "Type DELETE to confirm" }),
});

// ── Tasks ────────────────────────────────────────────────────────────────────

export const taskCreateSchema = z.object({
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(LIMITS.taskTitle, "Title is too long"),
  description: optionalText(LIMITS.taskDescription, "Description").optional(),
  status: taskStatusSchema.optional(),
  priority: prioritySchema.optional(),
  dueDate: nullableDateKey,
  dueTime: z.union([timeOfDaySchema, z.null()]).optional(),
  category: optionalNullableText(LIMITS.taskCategory, "Category"),
  goalId: nullableUuid,
  recurrence: z.union([taskRecurrenceSchema, z.null()]).optional(),
});

export const taskUpdateSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(LIMITS.taskTitle, "Title is too long").optional(),
    description: optionalText(LIMITS.taskDescription, "Description").optional(),
    status: taskStatusSchema.optional(),
    priority: prioritySchema.optional(),
    dueDate: nullableDateKey,
    dueTime: z.union([timeOfDaySchema, z.null()]).optional(),
    category: optionalNullableText(LIMITS.taskCategory, "Category"),
    goalId: nullableUuid,
    recurrence: z.union([taskRecurrenceSchema, z.null()]).optional(),
    baseUpdatedAt: z.number().int().optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== "baseUpdatedAt"), {
    message: "Nothing to update",
  });

export const taskBulkSchema = z.object({
  ids: z.array(uuidSchema).min(1, "Select at least one task").max(200),
  action: z.enum(["complete", "reopen", "delete"]),
});

export const taskListQuerySchema = z.object({
  status: z.string().optional(),
  priority: z.string().optional(),
  category: z.string().optional(),
  goalId: z.string().optional(),
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["due", "created", "updated", "priority", "title"]).optional(),
});

// ── Calendar events ──────────────────────────────────────────────────────────

export const eventColorSchema = z.enum(EVENT_COLORS);

export const recurrenceRuleSchema = z
  .object({
    freq: z.enum(RECURRENCE_FREQS),
    interval: z.number().int().min(1).max(99),
    byWeekday: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    until: dateKeySchema.optional(),
    count: z.number().int().min(1).max(1000).optional(),
  })
  .strict();

const eventFields = {
  title: z.string().trim().min(1, "Title is required").max(LIMITS.eventTitle, "Title is too long"),
  description: optionalText(LIMITS.eventDescription, "Description"),
  location: optionalText(200, "Location"),
  color: eventColorSchema,
  allDay: z.boolean(),
  startsAt: z.number().int("Start must be a timestamp"),
  endsAt: z.number().int("End must be a timestamp"),
  timezone: timezoneSchema,
  recurrence: z.union([recurrenceRuleSchema, z.null()]),
};

export const eventCreateSchema = z
  .object({
    id: uuidSchema.optional(),
    title: eventFields.title,
    description: eventFields.description.optional(),
    location: eventFields.location.optional(),
    color: eventFields.color.optional(),
    allDay: eventFields.allDay.optional(),
    startsAt: eventFields.startsAt,
    endsAt: eventFields.endsAt,
    timezone: eventFields.timezone.optional(),
    recurrence: eventFields.recurrence.optional(),
  })
  .refine((v) => v.endsAt >= v.startsAt, { message: "End must be at or after the start", path: ["endsAt"] });

export const eventUpdateSchema = z.object({
  scope: z.enum(["single", "all"]).optional(),
  occurrenceDate: dateKeySchema.optional(),
  title: eventFields.title.optional(),
  description: eventFields.description.optional(),
  location: eventFields.location.optional(),
  color: eventFields.color.optional(),
  allDay: eventFields.allDay.optional(),
  startsAt: eventFields.startsAt.optional(),
  endsAt: eventFields.endsAt.optional(),
  timezone: eventFields.timezone.optional(),
  recurrence: z.union([recurrenceRuleSchema, z.null()]).optional(),
});

export const eventListQuerySchema = z.object({
  start: z.string().min(1, "start is required"),
  end: z.string().min(1, "end is required"),
  timezone: timezoneSchema.optional(),
});

// ── Habits ───────────────────────────────────────────────────────────────────

export const habitFrequencySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("daily") }),
  z.object({
    type: z.literal("weekly"),
    days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day").max(7),
  }),
  z.object({
    type: z.literal("flexible"),
    timesPerWeek: z.number().int().min(1, "Pick at least once a week").max(7, "At most 7 times a week"),
  }),
]);

export const habitCreateSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(LIMITS.habitName, "Name is too long"),
  description: optionalText(300, "Description").optional(),
  icon: habitIconSchema.optional(),
  color: habitColorSchema.optional(),
  kind: z.enum(["binary", "quantitative"]).optional(),
  targetValue: z.number().positive("Target must be greater than 0").max(1_000_000).optional(),
  unit: optionalText(24, "Unit").optional(),
  stepValue: z.number().positive("Step must be greater than 0").max(1_000_000).optional(),
  frequency: habitFrequencySchema.optional(),
});

export const habitUpdateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(LIMITS.habitName, "Name is too long").optional(),
  description: optionalText(300, "Description").optional(),
  icon: habitIconSchema.optional(),
  color: habitColorSchema.optional(),
  kind: z.enum(["binary", "quantitative"]).optional(),
  targetValue: z.number().positive("Target must be greater than 0").max(1_000_000).optional(),
  unit: optionalText(24, "Unit").optional(),
  stepValue: z.number().positive("Step must be greater than 0").max(1_000_000).optional(),
  frequency: habitFrequencySchema.optional(),
  archived: z.boolean().optional(),
});

export const habitEntrySchema = z
  .object({
    date: dateKeySchema,
    value: z.number().min(0, "Value cannot be negative").max(1_000_000).optional(),
    delta: z.number().min(-1_000_000).max(1_000_000).optional(),
  })
  .refine((v) => v.value !== undefined || v.delta !== undefined, {
    message: "Provide a value or a delta",
    path: ["value"],
  });

// ── Goals & milestones ───────────────────────────────────────────────────────

export const goalCreateSchema = z
  .object({
    id: uuidSchema.optional(),
    title: z.string().trim().min(1, "Title is required").max(LIMITS.goalTitle, "Title is too long"),
    description: optionalText(2000, "Description").optional(),
    category: z.string().trim().min(1, "Category is required").max(40).optional(),
    targetDate: nullableDateKey,
    status: z.enum(GOAL_STATUSES).optional(),
    progressMode: z.enum(GOAL_MODES).optional(),
    metricUnit: optionalText(24, "Unit").optional(),
    targetValue: z.number().positive("Target must be greater than 0").max(1_000_000_000).nullable().optional(),
    currentValue: z.number().min(0, "Value cannot be negative").max(1_000_000_000).optional(),
  })
  .refine((v) => v.progressMode !== "metric" || (typeof v.targetValue === "number" && v.targetValue > 0), {
    message: "Measurable goals need a target value greater than 0",
    path: ["targetValue"],
  });

export const goalUpdateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(LIMITS.goalTitle, "Title is too long").optional(),
  description: optionalText(2000, "Description").optional(),
  category: z.string().trim().min(1, "Category is required").max(40).optional(),
  targetDate: nullableDateKey,
  status: z.enum(GOAL_STATUSES).optional(),
  progressMode: z.enum(GOAL_MODES).optional(),
  metricUnit: optionalText(24, "Unit").optional(),
  targetValue: z.number().positive("Target must be greater than 0").max(1_000_000_000).nullable().optional(),
  currentValue: z.number().min(0, "Value cannot be negative").max(1_000_000_000).optional(),
});

export const milestoneCreateSchema = z.object({
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(LIMITS.milestoneTitle, "Title is too long"),
  dueDate: nullableDateKey,
});

export const milestoneUpdateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(LIMITS.milestoneTitle, "Title is too long").optional(),
  dueDate: nullableDateKey,
  completed: z.boolean().optional(),
});

// ── Notes ────────────────────────────────────────────────────────────────────

const tagsSchema = z
  .array(z.string().trim().min(1, "Tags can't be empty").max(24, "Tags must be 24 characters or fewer"))
  .max(LIMITS.noteTags, `Use at most ${LIMITS.noteTags} tags`)
  .transform((tags) => [...new Set(tags.map((t) => t.toLowerCase()))]);

export const noteCreateSchema = z.object({
  id: uuidSchema.optional(),
  title: optionalText(LIMITS.noteTitle, "Title").optional(),
  content: z.string().max(LIMITS.noteContent, "Note is too long").optional(),
  tags: tagsSchema.optional(),
  pinned: z.boolean().optional(),
});

export const noteUpdateSchema = z.object({
  title: optionalText(LIMITS.noteTitle, "Title").optional(),
  content: z.string().max(LIMITS.noteContent, "Note is too long").optional(),
  tags: tagsSchema.optional(),
  pinned: z.boolean().optional(),
});

export const noteListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(24).optional(),
  pinned: z.enum(["1", "0"]).optional(),
  sort: z.enum(["updated", "created", "title"]).optional(),
});

// ── Mind maps ────────────────────────────────────────────────────────────────

export const viewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().min(0.1).max(3),
});

export const mindMapCreateSchema = z.object({
  id: uuidSchema.optional(),
  title: optionalText(LIMITS.mapTitle, "Title").optional(),
  description: optionalText(300, "Description").optional(),
});

export const mindMapUpdateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(LIMITS.mapTitle, "Title is too long").optional(),
  description: optionalText(300, "Description").optional(),
  viewport: viewportSchema.nullable().optional(),
});

export const mindMapNodeCreateSchema = z.object({
  id: uuidSchema.optional(),
  parentId: uuidSchema,
  title: optionalText(LIMITS.nodeTitle, "Title").optional(),
});

export const mindMapNodeUpdateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(LIMITS.nodeTitle, "Title is too long").optional(),
  note: optionalText(1000, "Note").optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

// ── Misc ─────────────────────────────────────────────────────────────────────

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, "Type something to search").max(100),
});

export const analyticsQuerySchema = z.object({
  range: z.enum(["7d", "30d", "90d", "12m"]).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;
export type EventCreateInput = z.infer<typeof eventCreateSchema>;
export type EventUpdateInput = z.infer<typeof eventUpdateSchema>;
export type HabitCreateInput = z.infer<typeof habitCreateSchema>;
export type HabitUpdateInput = z.infer<typeof habitUpdateSchema>;
export type HabitFrequencyInput = z.infer<typeof habitFrequencySchema>;
export type GoalCreateInput = z.infer<typeof goalCreateSchema>;
export type GoalUpdateInput = z.infer<typeof goalUpdateSchema>;
export type NoteCreateInput = z.infer<typeof noteCreateSchema>;
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;
export type MindMapNodeCreateInput = z.infer<typeof mindMapNodeCreateSchema>;
export type MindMapNodeUpdateInput = z.infer<typeof mindMapNodeUpdateSchema>;
export type RecurrenceRuleInput = z.infer<typeof recurrenceRuleSchema>;
