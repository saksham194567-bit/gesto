import { parseJson, route } from "@/lib/server/http";
import { changePasswordSchema } from "@/lib/validation/schemas";
import { changePassword } from "@/lib/server/services/auth-service";

export const POST = route(async ({ req, user, sessionId, ip, userAgent }) => {
  const input = await parseJson(req, changePasswordSchema);
  return changePassword(user!.id, sessionId!, input, { ip, userAgent });
});
