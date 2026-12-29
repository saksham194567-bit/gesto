import { created, parseJson, parseQuery, route } from "@/lib/server/http";
import { taskCreateSchema, taskListQuerySchema } from "@/lib/validation/schemas";
import { createTask, listTasks } from "@/lib/server/services/tasks";

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, taskListQuerySchema);
  return listTasks(user!.id, query);
});

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, taskCreateSchema);
  return created(createTask(user!.id, input));
});
