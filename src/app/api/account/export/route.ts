import { NextResponse } from "next/server";
import { route } from "@/lib/server/http";
import { exportAccount } from "@/lib/server/services/export-service";

export const GET = route(
  async ({ user }) => {
    const data = exportAccount(user!.id);
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="gesto-export-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  },
  { verified: false },
);
