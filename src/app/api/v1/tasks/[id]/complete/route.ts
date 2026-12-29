import { route } from "@/lib/server/http";
import { completeTask } from "@/lib/server/services/tasks";

export const POST = route<{ id: string }>(async ({ params, user }) => completeTask(user!.id, params.id));
