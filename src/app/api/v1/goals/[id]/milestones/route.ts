import { created, parseJson, route } from "@/lib/server/http";
import { milestoneCreateSchema } from "@/lib/validation/schemas";
import { addMilestone } from "@/lib/server/services/goals";

export const POST = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, milestoneCreateSchema);
  return created(addMilestone(user!.id, params.id, input));
});
