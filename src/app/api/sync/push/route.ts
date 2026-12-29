import { NextRequest, NextResponse } from "next/server";
import {
  CloudDbOfflineError,
  getCaseById,
  PrimaryDatabaseError,
  recordAudit,
  saveCase,
  StoreCorruptError,
  VersionConflictError,
} from "@/lib/drafter/db";
import { MAX_SYNC_PAYLOAD_BYTES, verifySyncToken } from "@/lib/drafter/localMode";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

const SAFE_CASE_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isValidIntakeCasePayload(raw: unknown): raw is IntakeCase {
  if (!raw || typeof raw !== "object") return false;
  const c = raw as Partial<IntakeCase>;
  const id = typeof c.id === "string" ? c.id.trim() : "";
  return (
    SAFE_CASE_ID_RE.test(id) &&
    !FORBIDDEN_KEYS.has(id) &&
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
    const rawBody = await req.text();
    const byteLen = Buffer.byteLength(rawBody, "utf8");
    if (byteLen > MAX_SYNC_PAYLOAD_BYTES) {
      return NextResponse.json(
        {
          error: `ขนาดข้อมูลสำนวน (${(byteLen / (1024 * 1024)).toFixed(2)} MB) เกินเพดาน 4.00 MB`,
          code: "PAYLOAD_TOO_LARGE",
          byteLength: byteLen,
          maxBytes: MAX_SYNC_PAYLOAD_BYTES,
        },
        { status: 413 },
      );
    }

    const parsed = JSON.parse(rawBody) as {
      officerName?: string;
      expectedPortalVersion?: number;
      forceOverwrite?: boolean;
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
    const caseId = incoming.id.trim();
    const existing = await getCaseById(caseId);
    const expectedPortalVersion =
      typeof parsed.expectedPortalVersion === "number" ? parsed.expectedPortalVersion : undefined;
    const forceOverwrite = Boolean(parsed.forceOverwrite);

    if (existing && !forceOverwrite) {
      const portalWasEdited =
        existing.syncSource === "portal" ||
        (expectedPortalVersion !== undefined && existing.version > expectedPortalVersion) ||
        (expectedPortalVersion === undefined && existing.syncSource !== "officer_desktop");

      if (portalWasEdited) {
        return NextResponse.json(
          {
            error: `สำนวนนี้บนเว็บถูกแก้ไขล่าสุดเป็นรุ่น ${existing.version} โดย ${existing.updatedBy || "ผู้ใช้บนเว็บ"} แล้ว กรุณาตรวจสอบก่อนยืนยันเขียนทับ`,
            code: "PORTAL_CONFLICT",
            portalVersion: existing.version,
            portalUpdatedBy: existing.updatedBy,
            portalUpdatedAt: existing.updatedAt,
          },
          { status: 409 },
        );
      }
    }

    const seatKeyId =
      tokenCheck.keyId && tokenCheck.keyId !== "MASTER" ? tokenCheck.keyId : undefined;
    const now = new Date().toISOString();
    const mergedCase: IntakeCase = {
      ...incoming,
      id: caseId,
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
      // Preserve Master cross-links and Commissioner governance metadata when desktop pushes updates
      masterCaseId: existing?.masterCaseId || incoming.masterCaseId,
      analysisJobId: existing?.analysisJobId || incoming.analysisJobId,
      verdictDirection: existing?.verdictDirection || incoming.verdictDirection,
      caseKind: existing?.caseKind || incoming.caseKind,
      committeeDirection: existing?.committeeDirection || incoming.committeeDirection,
      lastSynthesisSummary: existing?.lastSynthesisSummary || incoming.lastSynthesisSummary,
      aiUsageLog: existing?.aiUsageLog || incoming.aiUsageLog,
      unableToSignNote: existing?.unableToSignNote || incoming.unableToSignNote,
      dissentingOpinions: existing?.dissentingOpinions || incoming.dissentingOpinions,
      createdBy: existing?.createdBy || incoming.createdBy || officerName,
      updatedBy: officerName,
      syncedByOfficer: officerName,
      syncedByKeyId: seatKeyId,
      syncedAt: now,
      syncedLocalVersion: incoming.version || 1,
      syncSource: "officer_desktop",
      createdAt: existing?.createdAt || incoming.createdAt || now,
      updatedAt: now,
    };

    const saved = await saveCase(mergedCase, existing ? existing.version : undefined);
    await recordAudit({
      username: seatKeyId ? `sync:${seatKeyId}` : "sync",
      displayName: seatKeyId ? `${officerName} (${seatKeyId})` : officerName,
      action: "CASE_SYNC_PUSH",
      targetId: saved.id,
      detail: `${seatKeyId ? `[${seatKeyId}] ` : ""}นิติกรส่งงานขึ้นเว็บ: ${saved.petitionerName} (${saved.blackNumber || "ไม่ระบุเลขดำ"}) · เอกสาร ${saved.documents.length} ฉบับ · ร่าง ${saved.draftBlocks.length} ส่วน`,
    });

    return NextResponse.json({
      ok: true,
      caseId: saved.id,
      version: saved.version,
      syncedByOfficer: officerName,
      syncedByKeyId: seatKeyId,
      syncedAt: now,
      docCount: saved.documents.length,
      blockCount: saved.draftBlocks.length,
    });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return NextResponse.json({ error: err.message, code: "VERSION_CONFLICT" }, { status: 409 });
    }
    if (err instanceof PrimaryDatabaseError || err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "รับข้อมูลสำนวนไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
