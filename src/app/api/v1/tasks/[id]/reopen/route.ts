import { route } from "@/lib/server/http";
import { reopenTask } from "@/lib/server/services/tasks";

export const POST = route<{ id: string }>(async ({ params, user }) => reopenTask(user!.id, params.id));
