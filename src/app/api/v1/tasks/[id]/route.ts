import { parseJson, route } from "@/lib/server/http";
import { taskUpdateSchema } from "@/lib/validation/schemas";
import { deleteTask, getTask, updateTask } from "@/lib/server/services/tasks";

export const GET = route<{ id: string }>(async ({ params, user }) => getTask(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, taskUpdateSchema);
  return updateTask(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  deleteTask(user!.id, params.id);
});
