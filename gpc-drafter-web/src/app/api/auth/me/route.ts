import { NextRequest, NextResponse } from "next/server";
import { MAX_USERS_LIMIT, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getStorageBackend } from "@/lib/db";
import { getOcrCapabilities } from "@/lib/ocrClient";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) {
    const res = NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    res.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  }
  const [storage, ocr] = await Promise.all([getStorageBackend(), getOcrCapabilities()]);
  return NextResponse.json({
    user: {
      id: session.uid,
      username: session.username,
      displayName: session.displayName,
      role: session.role,
    },
    storage,
    maxUsers: MAX_USERS_LIMIT,
    ocr,
  });
}
