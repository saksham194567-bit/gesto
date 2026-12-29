import { z } from "zod";
import { parseQuery, route } from "@/lib/server/http";
import { dateKeySchema } from "@/lib/validation/schemas";
import { diffDaysKeys } from "@/lib/domain/dates";
import { getCalendarActivity } from "@/lib/server/services/events";

const querySchema = z.object({ from: dateKeySchema, to: dateKeySchema });

export const GET = route(async ({ url, user }) => {
  const { from, to } = parseQuery(url, querySchema);
  // Cap the span at 62 days per request.
  const span = diffDaysKeys(to, from);
  if (span < 0 || span > 62) {
    return { from, to, counts: {} };
  }
  return { from, to, counts: getCalendarActivity(user!.id, from, to) };
});
