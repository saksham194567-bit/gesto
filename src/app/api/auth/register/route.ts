import { NextResponse } from "next/server";
import { parseJson, route, setSessionCookie } from "@/lib/server/http";
import { registerSchema } from "@/lib/validation/schemas";
import { registerUser } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, registerSchema);
    const result = await registerUser(input, { ip, userAgent });
    const res = NextResponse.json(
      { data: { user: result.user, emailSent: result.emailSent, dev: result.dev } },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
    setSessionCookie(res, result.session.token, result.session.expiresAt);
    return res;
  },
  { auth: "none", verified: false },
);
