import { NextRequest, NextResponse } from "next/server";
import {
  CloudDbOfflineError,
  deleteUserAccount,
  recordAudit,
  updateUserAccount,
} from "@/lib/db";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const body = await req.json();
    if (id === session.uid && body?.isActive === false) {
      return NextResponse.json({ error: "ไม่สามารถระงับบัญชีของตนเองได้" }, { status: 400 });
    }
    if (id === session.uid && body?.role && body.role !== "ADMIN") {
      return NextResponse.json({ error: "ไม่สามารถลดสิทธิ์ผู้ดูแลระบบของตนเองได้" }, { status: 400 });
    }
    const updated = await updateUserAccount(id, {
      displayName: body?.displayName,
      role: body?.role,
      isActive: body?.isActive,
      password: body?.password,
    });
    if (!updated) return NextResponse.json({ error: "ไม่พบบัญชีผู้ใช้นี้" }, { status: 404 });

    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "USER_UPDATE",
      targetId: updated.id,
      detail: `ปรับปรุงบัญชี ${updated.username} (active=${updated.isActive}, role=${updated.role}${body?.password ? ", reset password" : ""})`,
    });
    return NextResponse.json({ user: updated });
  } catch (err) {
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "แก้ไขบัญชีผู้ใช้ไม่สำเร็จ" },
      { status: 400 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, { status: 403 });
  }
  const { id } = await context.params;
  if (id === session.uid) {
    return NextResponse.json({ error: "ไม่สามารถลบบัญชีของตนเองได้" }, { status: 400 });
  }
  try {
    const ok = await deleteUserAccount(id);
    if (!ok) return NextResponse.json({ error: "ไม่พบบัญชีผู้ใช้นี้" }, { status: 404 });
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "USER_DELETE",
      targetId: id,
      detail: `ลบบัญชีผู้ใช้ ${id}`,
    });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบบัญชีผู้ใช้ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
