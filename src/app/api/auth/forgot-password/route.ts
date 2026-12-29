import { parseJson, route } from "@/lib/server/http";
import { forgotPasswordSchema } from "@/lib/validation/schemas";
import { requestPasswordReset } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, forgotPasswordSchema);
    return requestPasswordReset(input.email, { ip, userAgent });
  },
  { auth: "none", verified: false },
);
