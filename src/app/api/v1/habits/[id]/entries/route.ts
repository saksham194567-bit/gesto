import { z } from "zod";
import { parseJson, parseQuery, route } from "@/lib/server/http";
import { dateKeySchema, habitEntrySchema } from "@/lib/validation/schemas";
import { deleteHabitEntry, recordHabitEntry } from "@/lib/server/services/habits";

/** Set or increment the entry for a date (upsert). */
export const PUT = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, habitEntrySchema);
  return recordHabitEntry(user!.id, params.id, input);
});

export const POST = PUT;

const deleteQuerySchema = z.object({ date: dateKeySchema });

/** Clear a day's entry. */
export const DELETE = route<{ id: string }>(async ({ url, params, user }) => {
  const query = parseQuery(url, deleteQuerySchema);
  return deleteHabitEntry(user!.id, params.id, query.date);
});
