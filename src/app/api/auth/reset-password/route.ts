import { parseJson, route } from "@/lib/server/http";
import { resetPasswordSchema } from "@/lib/validation/schemas";
import { resetPassword } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, resetPasswordSchema);
    return resetPassword(input, { ip, userAgent });
  },
  { auth: "none", verified: false },
);
