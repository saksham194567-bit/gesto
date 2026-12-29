import { z } from "zod";
import { created, parseJson, parseQuery, route } from "@/lib/server/http";
import { goalCreateSchema } from "@/lib/validation/schemas";
import { createGoal, listGoals } from "@/lib/server/services/goals";

const querySchema = z.object({
  status: z.string().optional(),
  category: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["updated", "created", "progress", "progress_asc", "target", "title"]).optional(),
});

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, querySchema);
  return listGoals(user!.id, query);
});

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, goalCreateSchema);
  return created(createGoal(user!.id, input));
});
