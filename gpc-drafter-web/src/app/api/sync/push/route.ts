import { NextRequest, NextResponse } from "next/server";
import { CloudDbOfflineError, getCaseById, recordAudit, saveCase } from "@/lib/db";
import { verifySyncToken } from "@/lib/localMode";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_SYNC_PAYLOAD_BYTES = 4 * 1024 * 1024;

function isValidIntakeCasePayload(raw: unknown): raw is IntakeCase {
  if (!raw || typeof raw !== "object") return false;
  const c = raw as Partial<IntakeCase>;
  return (
    typeof c.id === "string" &&
    c.id.trim().length >= 3 &&
    c.id.trim().length <= 120 &&
    typeof c.petitionerName === "string" &&
    c.petitionerName.trim().length > 0 &&
    Array.isArray(c.documents) &&
    Array.isArray(c.draftBlocks)
  );
}

export async function POST(req: NextRequest) {
  const tokenCheck = verifySyncToken(req.headers.get("x-sync-token"));
  if (!tokenCheck.configured) {
    return NextResponse.json(
      { error: "เซิร์ฟเวอร์เว็บหลักยังไม่ได้ตั้งค่า PORTAL_SYNC_TOKEN" },
      { status: 503 },
    );
  }
  if (!tokenCheck.ok) {
    return NextResponse.json(
      { error: "รหัสเชื่อมต่อส่งงาน (Sync Token) ไม่ถูกต้อง" },
      { status: 401 },
    );
  }

  try {
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_SYNC_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: "ขนาดข้อมูลสำนวนใหญ่เกิน 4 MB กรุณาลองส่งใหม่อีกครั้ง" },
        { status: 413 },
      );
    }

    const parsed = JSON.parse(rawBody) as {
      officerName?: string;
      case?: unknown;
    };
    const officerName =
      String(parsed?.officerName || "").trim().slice(0, 120) || "นิติกร ก.พ.ค.ตร.";

    if (!isValidIntakeCasePayload(parsed?.case)) {
      return NextResponse.json(
        { error: "ข้อมูลสำนวนไม่สมบูรณ์ (ต้องมีรหัสงาน ชื่อผู้ร้องทุกข์ และรายการเอกสาร)" },
        { status: 400 },
      );
    }

    const incoming = parsed.case;
    const existing = await getCaseById(incoming.id);
    const now = new Date().toISOString();

    const mergedCase: IntakeCase = {
      ...incoming,
      id: incoming.id.trim(),
      version: Math.max(existing?.version || 0, incoming.version || 0),
      respondents: Array.isArray(incoming.respondents) ? incoming.respondents : [],
      committeeMembers:
        Array.isArray(incoming.committeeMembers) && incoming.committeeMembers.length > 0
          ? incoming.committeeMembers
          : DEFAULT_COMMITTEE_MEMBERS,
      exports: Array.isArray(existing?.exports)
        ? existing.exports
        : Array.isArray(incoming.exports)
          ? incoming.exports
          : [],
      createdBy: existing?.createdBy || incoming.createdBy || officerName,
      updatedBy: officerName,
      syncedByOfficer: officerName,
      syncedAt: now,
      syncSource: "officer_desktop",
      createdAt: existing?.createdAt || incoming.createdAt || now,
      updatedAt: now,
    };

    const saved = await saveCase(mergedCase);
    await recordAudit({
      username: "sync",
      displayName: officerName,
      action: "CASE_SYNC_PUSH",
      targetId: saved.id,
      detail: `นิติกรส่งงานขึ้นเว็บ: ${saved.petitionerName} (${saved.blackNumber || "ไม่ระบุเลขดำ"}) · เอกสาร ${saved.documents.length} ฉบับ · ร่าง ${saved.draftBlocks.length} ส่วน`,
    });

    return NextResponse.json({
      ok: true,
      caseId: saved.id,
      version: saved.version,
      syncedByOfficer: officerName,
      syncedAt: now,
      docCount: saved.documents.length,
      blockCount: saved.draftBlocks.length,
    });
  } catch (err) {
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "รับข้อมูลสำนวนไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
