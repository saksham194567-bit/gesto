import { parseJson, route } from "@/lib/server/http";
import { goalUpdateSchema } from "@/lib/validation/schemas";
import { deleteGoal, getGoal, updateGoal } from "@/lib/server/services/goals";

export const GET = route<{ id: string }>(async ({ params, user }) => getGoal(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, goalUpdateSchema);
  return updateGoal(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  deleteGoal(user!.id, params.id);
});
