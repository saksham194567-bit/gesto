import { parseJson, parseQuery, route } from "@/lib/server/http";
import { z } from "zod";
import { eventUpdateSchema } from "@/lib/validation/schemas";
import { conflictsForEvent, deleteEvent, getEventMaster, updateEvent } from "@/lib/server/services/events";
import { dateKeySchema } from "@/lib/validation/schemas";

const deleteQuerySchema = z.object({
  scope: z.enum(["single", "all"]).optional(),
  occurrenceDate: dateKeySchema.optional(),
});

export const GET = route<{ id: string }>(async ({ params, user }) => getEventMaster(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, eventUpdateSchema);
  const result = updateEvent(user!.id, params.id, input);
  const occurrenceDate = result.mode === "occurrence" ? (input.occurrenceDate ?? null) : null;
  return { event: result.event, mode: result.mode, clearedExceptions: result.clearedExceptions, conflicts: conflictsForEvent(user!.id, params.id, occurrenceDate) };
});

export const DELETE = route<{ id: string }>(async ({ url, params, user }) => {
  const query = parseQuery(url, deleteQuerySchema);
  return deleteEvent(user!.id, params.id, query.scope ?? "all", query.occurrenceDate ?? null);
});
