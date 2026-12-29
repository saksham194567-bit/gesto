import { parseJson, route } from "@/lib/server/http";
import { milestoneUpdateSchema } from "@/lib/validation/schemas";
import { deleteMilestone, updateMilestone } from "@/lib/server/services/goals";

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, milestoneUpdateSchema);
  return updateMilestone(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => deleteMilestone(user!.id, params.id));
