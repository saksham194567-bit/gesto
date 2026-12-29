import { z } from "zod";
import { created, parseJson, parseQuery, route } from "@/lib/server/http";
import { dateKeySchema, habitCreateSchema } from "@/lib/validation/schemas";
import { createHabit, listHabits } from "@/lib/server/services/habits";

const querySchema = z.object({
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
  includeArchived: z.enum(["1", "0"]).optional(),
});

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, querySchema);
  return listHabits(user!.id, {
    from: query.from,
    to: query.to,
    includeArchived: query.includeArchived === "1",
  });
});

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, habitCreateSchema);
  return created(createHabit(user!.id, input));
});
