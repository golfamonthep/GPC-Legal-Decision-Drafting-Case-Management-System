import { NextRequest, NextResponse } from "next/server";
import { listAuditLogs } from "@/lib/db";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, { status: 403 });
  }
  const limit = Number(req.nextUrl.searchParams.get("limit") || "60") || 60;
  const logs = await listAuditLogs(limit);
  return NextResponse.json({ logs });
}
