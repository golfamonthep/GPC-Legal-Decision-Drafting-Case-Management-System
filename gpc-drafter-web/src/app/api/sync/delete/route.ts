import { NextRequest, NextResponse } from "next/server";
import {
  CloudDbOfflineError,
  deleteCaseById,
  getCaseById,
  PrimaryDatabaseError,
  recordAudit,
  StoreCorruptError,
} from "@/lib/db";
import { verifySyncToken } from "@/lib/localMode";

export const dynamic = "force-dynamic";

const SAFE_CASE_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export async function POST(req: NextRequest) {
  const tokenCheck = verifySyncToken(req.headers.get("x-sync-token"));
  if (!tokenCheck.configured) {
    return NextResponse.json(
      { error: "เซิร์ฟเวอร์เว็บหลักยังไม่ได้ตั้งค่า PORTAL_SYNC_TOKEN" },
      { status: 503 },
    );
  }
  if (tokenCheck.revoked) {
    return NextResponse.json(
      {
        error: `รหัสสิทธิ์การใช้งาน (${tokenCheck.keyId}) ถูกระงับโดยผู้ดูแลระบบแล้ว กรุณาติดต่อสำนักงาน ก.พ.ค.ตร.`,
        code: "ACCESS_KEY_REVOKED",
        keyId: tokenCheck.keyId,
      },
      { status: 403 },
    );
  }
  if (!tokenCheck.ok) {
    return NextResponse.json(
      { error: "รหัสเชื่อมต่อส่งงาน (Sync Token) ไม่ถูกต้อง" },
      { status: 401 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      caseId?: string;
      officerName?: string;
      petitionerName?: string;
    };
    const caseId = String(body?.caseId || "").trim();
    if (!SAFE_CASE_ID_RE.test(caseId) || FORBIDDEN_KEYS.has(caseId)) {
      return NextResponse.json(
        { error: "รหัสงานสำนวน (caseId) ไม่ถูกต้อง" },
        { status: 400 },
      );
    }

    const officerName =
      String(body?.officerName || "").trim().slice(0, 120) || "นิติกร ก.พ.ค.ตร.";
    const seatKeyId =
      tokenCheck.keyId && tokenCheck.keyId !== "MASTER" ? tokenCheck.keyId : undefined;

    const existing = await getCaseById(caseId);
    const deleted = existing ? await deleteCaseById(caseId) : false;
    const now = new Date().toISOString();

    if (deleted) {
      await recordAudit({
        username: seatKeyId ? `sync:${seatKeyId}` : "sync",
        displayName: seatKeyId ? `${officerName} (${seatKeyId})` : officerName,
        action: "CASE_SYNC_DELETE",
        targetId: caseId,
        detail: `${seatKeyId ? `[${seatKeyId}] ` : ""}นิติกรลบสำนวนออกจากเว็บ: ${existing?.petitionerName || body?.petitionerName || caseId}`,
      });
    }

    // Idempotent 200 receipt so desktop tombstone queue clears even if already absent on portal
    return NextResponse.json(
      {
        ok: true,
        caseId,
        deleted,
        alreadyAbsent: !deleted,
        syncedByKeyId: seatKeyId,
        deletedAt: now,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof PrimaryDatabaseError || err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบสำนวนบนเว็บไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
