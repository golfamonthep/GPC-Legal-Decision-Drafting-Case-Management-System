import { NextRequest, NextResponse } from "next/server";
import {
  CloudDbOfflineError,
  createUserAccount,
  listUsers,
  recordAudit,
  UserSeatLimitError,
} from "@/lib/db";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการบัญชีผู้ใช้ได้" }, { status: 403 });
  }
  const data = await listUsers();
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้นที่เพิ่มบัญชีนิติกรได้" }, { status: 403 });
  }
  try {
    const body = await req.json();
    const created = await createUserAccount({
      username: String(body?.username || ""),
      displayName: String(body?.displayName || ""),
      password: String(body?.password || ""),
      role: body?.role === "ADMIN" ? "ADMIN" : "OFFICER",
    });
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "USER_CREATE",
      targetId: created.id,
      detail: `เพิ่มบัญชีผู้ใช้ ${created.username} (${created.displayName} · ${created.role})`,
    });
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    if (err instanceof UserSeatLimitError) {
      return NextResponse.json({ error: err.message, code: "USER_LIMIT_REACHED" }, { status: 409 });
    }
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message, code: "CLOUD_DB_OFFLINE" }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เพิ่มบัญชีผู้ใช้ไม่สำเร็จ" },
      { status: 400 },
    );
  }
}
