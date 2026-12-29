import { created, parseJson, parseQuery, route } from "@/lib/server/http";
import { eventCreateSchema, eventListQuerySchema } from "@/lib/validation/schemas";
import { conflictsForEvent, createEvent, listOccurrences } from "@/lib/server/services/events";
import { getPreferences } from "@/lib/server/auth/session";

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, eventListQuerySchema);
  const start = Number(query.start);
  const end = Number(query.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return { occurrences: [], timezone: getPreferences(user!.id).timezone };
  }
  // Range is capped at ~400 days to keep expansion bounded.
  const MAX_SPAN = 400 * 86_400_000;
  const clampedEnd = Math.min(end, start + MAX_SPAN);
  return {
    occurrences: listOccurrences(user!.id, start, clampedEnd),
    timezone: getPreferences(user!.id).timezone,
  };
});

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, eventCreateSchema);
  const event = createEvent(user!.id, input);
  return created({ event, conflicts: conflictsForEvent(user!.id, event.id) });
});
