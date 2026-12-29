import { NextResponse } from "next/server";
import { parseJson, route, setSessionCookie } from "@/lib/server/http";
import { verifyEmailSchema } from "@/lib/validation/schemas";
import { verifyEmail } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent, user }) => {
    const input = await parseJson(req, verifyEmailSchema);
    const result = await verifyEmail(input, user?.id ?? null, { ip, userAgent });
    const res = NextResponse.json(
      { data: { user: result.user, verified: true } },
      { headers: { "Cache-Control": "no-store" } },
    );
    if (result.session) setSessionCookie(res, result.session.token, result.session.expiresAt);
    return res;
  },
  { auth: "optional", verified: false },
);
