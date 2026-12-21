import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_PORTAL_URL, getEnvSyncToken } from "@/lib/localMode";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, { status: 403 });
  }
  const token = getEnvSyncToken();
  const origin = req.nextUrl.origin || DEFAULT_PORTAL_URL;
  return NextResponse.json({
    configured: Boolean(token),
    portalUrl: origin.includes("localhost") || origin.includes("127.0.0.1") ? DEFAULT_PORTAL_URL : origin,
    token,
  });
}
