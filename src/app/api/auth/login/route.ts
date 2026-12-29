import { NextResponse } from "next/server";
import { parseJson, route, setSessionCookie } from "@/lib/server/http";
import { loginSchema } from "@/lib/validation/schemas";
import { loginUser } from "@/lib/server/services/auth-service";

export const POST = route(
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, loginSchema);
    const result = await loginUser(input, { ip, userAgent });
    const res = NextResponse.json(
      { data: { user: result.user } },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
    setSessionCookie(res, result.session.token, result.session.expiresAt);
    return res;
  },
  { auth: "none", verified: false },
);
