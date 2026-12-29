import { NextResponse } from "next/server";

/** Lightweight liveness probe (no database details exposed). */
export function GET(): NextResponse {
  return NextResponse.json({ data: { status: "ok", time: Date.now() } }, { headers: { "Cache-Control": "no-store" } });
}
