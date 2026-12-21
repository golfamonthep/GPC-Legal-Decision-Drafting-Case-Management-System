import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { recordAudit } from "@/lib/db";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getActiveSession(req);
  if (session) {
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "LOGOUT",
      detail: "ออกจากระบบ",
    });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
