import { parseJson, route } from "@/lib/server/http";
import { habitUpdateSchema } from "@/lib/validation/schemas";
import { deleteHabit, getHabitWithStats, updateHabit } from "@/lib/server/services/habits";

export const GET = route<{ id: string }>(async ({ params, user }) => getHabitWithStats(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, habitUpdateSchema);
  return updateHabit(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  deleteHabit(user!.id, params.id);
});
