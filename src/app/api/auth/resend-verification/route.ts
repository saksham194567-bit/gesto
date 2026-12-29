import { parseJson, route } from "@/lib/server/http";
import { resendVerificationSchema } from "@/lib/validation/schemas";
import { resendVerification } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent, user }) => {
    const input = await parseJson(req, resendVerificationSchema);
    return resendVerification(input.email ?? null, user?.id ?? null, { ip, userAgent });
  },
  { auth: "optional", verified: false },
);
