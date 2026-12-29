import { parseJson, route } from "@/lib/server/http";
import { updatePreferencesSchema } from "@/lib/validation/schemas";
import { updatePreferences } from "@/lib/server/services/auth-service";

export const PATCH = route(async ({ req, user }) => {
  const input = await parseJson(req, updatePreferencesSchema);
  const preferences = updatePreferences(user!.id, input);
  return { preferences };
});
