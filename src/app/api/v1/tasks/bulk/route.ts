import { parseJson, route } from "@/lib/server/http";
import { taskBulkSchema } from "@/lib/validation/schemas";
import { bulkTasks } from "@/lib/server/services/tasks";

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, taskBulkSchema);
  return bulkTasks(user!.id, input);
});
