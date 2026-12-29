import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  deleteAccountSchema,
  eventCreateSchema,
  eventUpdateSchema,
  goalCreateSchema,
  habitCreateSchema,
  habitEntrySchema,
  loginSchema,
  mindMapNodeCreateSchema,
  noteCreateSchema,
  noteUpdateSchema,
  passwordSchema,
  registerSchema,
  resetPasswordSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
  verifyEmailSchema,
} from "@/lib/validation/schemas";

describe("auth validation", () => {
  it("normalises emails and enforces password strength", () => {
    const parsed = registerSchema.parse({
      email: "  Person@Example.COM ",
      password: "correct-horse-9",
      displayName: "  Ada  ",
    });
    expect(parsed.email).toBe("person@example.com");
    expect(parsed.displayName).toBe("Ada");

    expect(passwordSchema.safeParse("short1").success).toBe(false);
    expect(passwordSchema.safeParse("alllettersonly").success).toBe(false);
    expect(passwordSchema.safeParse("1234567890123").success).toBe(false);
    expect(passwordSchema.safeParse("password123").success).toBe(false);
    expect(passwordSchema.safeParse("emerald-forest-42").success).toBe(true);
  });

  it("rejects malformed emails and oversized names", () => {
    expect(registerSchema.safeParse({ email: "nope", password: "emerald-forest-42", displayName: "Ada" }).success).toBe(false);
    expect(registerSchema.safeParse({ email: "a@b.co", password: "emerald-forest-42", displayName: "x".repeat(61) }).success).toBe(false);
  });

  it("requires an email or password in login, but does not leak policy in login", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });

  it("requires a token or a 6-digit code for verification and reset", () => {
    expect(verifyEmailSchema.safeParse({}).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ code: "123" }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ token: "a".repeat(20) }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ code: "123456", password: "emerald-forest-42" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ password: "emerald-forest-42" }).success).toBe(false);
  });

  it("validates password change and account deletion confirmation", () => {
    expect(changePasswordSchema.safeParse({ currentPassword: "old-password-1", newPassword: "new-password-2" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: "x", confirm: "delete" }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ password: "x", confirm: "DELETE" }).success).toBe(true);
  });
});

describe("task validation", () => {
  it("accepts a minimal task and trims text", () => {
    const parsed = taskCreateSchema.parse({ title: "  Write report  " });
    expect(parsed.title).toBe("Write report");
    expect(taskCreateSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(taskCreateSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
  });

  it("rejects impossible due dates and times", () => {
    expect(taskCreateSchema.safeParse({ title: "A", dueDate: "2026-02-30" }).success).toBe(false);
    expect(taskCreateSchema.safeParse({ title: "A", dueDate: "2026-02-28", dueTime: "25:00" }).success).toBe(false);
    expect(taskCreateSchema.safeParse({ title: "A", dueDate: null, dueTime: "09:00" }).success).toBe(true); // normalised in service
  });

  it("requires at least one field to update", () => {
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
    expect(taskUpdateSchema.safeParse({ baseUpdatedAt: 123 }).success).toBe(false);
    expect(taskUpdateSchema.safeParse({ title: "Renamed" }).success).toBe(true);
  });

  it("parses list query filters", () => {
    expect(taskListQuerySchema.parse({ status: "todo,done", sort: "priority" }).sort).toBe("priority");
    expect(taskListQuerySchema.safeParse({ sort: "random" }).success).toBe(false);
  });
});

describe("event validation", () => {
  const base = {
    title: "Planning",
    color: "emerald" as const,
    allDay: false,
    startsAt: 1_000_000,
    endsAt: 2_000_000,
    timezone: "UTC",
    recurrence: null,
  };

  it("rejects end before start", () => {
    expect(eventCreateSchema.safeParse(base).success).toBe(true);
    expect(eventCreateSchema.safeParse({ ...base, endsAt: 1_000_000 - 1 }).success).toBe(false);
  });

  it("validates recurrence rules strictly", () => {
    const ok = { ...base, recurrence: { freq: "weekly" as const, interval: 1, byWeekday: [1, 3] } };
    expect(eventCreateSchema.safeParse(ok).success).toBe(true);
    const badInterval = { ...base, recurrence: { freq: "daily" as const, interval: 0 } };
    expect(eventCreateSchema.safeParse(badInterval).success).toBe(false);
    const unknownKey = { ...base, recurrence: { freq: "daily", interval: 1, extra: true } };
    expect(eventCreateSchema.safeParse(unknownKey).success).toBe(false);
  });

  it("allows partial updates with scope", () => {
    expect(eventUpdateSchema.safeParse({ scope: "single", occurrenceDate: "2026-03-10", title: "Moved" }).success).toBe(true);
    expect(eventUpdateSchema.safeParse({ scope: "following" }).success).toBe(false);
  });
});

describe("habit validation", () => {
  it("validates frequency variants", () => {
    const base = { name: "Run", kind: "quantitative", targetValue: 5, unit: "km", stepValue: 1 };
    expect(habitCreateSchema.safeParse({ ...base, frequency: { type: "daily" } }).success).toBe(true);
    expect(habitCreateSchema.safeParse({ ...base, frequency: { type: "weekly", days: [1, 3] } }).success).toBe(true);
    expect(habitCreateSchema.safeParse({ ...base, frequency: { type: "weekly", days: [] } }).success).toBe(false);
    expect(habitCreateSchema.safeParse({ ...base, frequency: { type: "flexible", timesPerWeek: 8 } }).success).toBe(false);
    expect(habitCreateSchema.safeParse({ ...base, targetValue: 0 }).success).toBe(false);
  });

  it("requires a value or delta on entries", () => {
    expect(habitEntrySchema.safeParse({ date: "2026-03-10", value: 1 }).success).toBe(true);
    expect(habitEntrySchema.safeParse({ date: "2026-03-10", delta: 1 }).success).toBe(true);
    expect(habitEntrySchema.safeParse({ date: "2026-03-10" }).success).toBe(false);
    expect(habitEntrySchema.safeParse({ date: "not-a-date", value: 1 }).success).toBe(false);
  });
});

describe("goal validation", () => {
  it("requires a target for metric goals", () => {
    expect(goalCreateSchema.safeParse({ title: "Read", progressMode: "metric" }).success).toBe(false);
    expect(goalCreateSchema.safeParse({ title: "Read", progressMode: "metric", targetValue: 12 }).success).toBe(true);
    expect(goalCreateSchema.safeParse({ title: "Read", progressMode: "milestones" }).success).toBe(true);
  });
});

describe("note validation", () => {
  it("normalises tags", () => {
    const parsed = noteCreateSchema.parse({ title: "Ideas", tags: [" Work ", "work", "Urgent"] });
    expect(parsed.tags).toEqual(["work", "urgent"]);
    expect(noteUpdateSchema.safeParse({ title: "New" }).success).toBe(true);
    expect(noteCreateSchema.safeParse({ tags: ["x".repeat(25)] }).success).toBe(false);
  });
});

describe("mind map validation", () => {
  it("requires a valid parent id", () => {
    expect(mindMapNodeCreateSchema.safeParse({ parentId: crypto.randomUUID(), title: "Idea" }).success).toBe(true);
    expect(mindMapNodeCreateSchema.safeParse({ parentId: "root", title: "Idea" }).success).toBe(false);
  });
});
