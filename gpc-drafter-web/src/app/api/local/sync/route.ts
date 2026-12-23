import { NextRequest, NextResponse } from "next/server";
import {
  ensureAutoSyncDaemonStarted,
  getAutoSyncStatus,
  parseStrictJsonResponse,
  pushSingleCaseToPortal,
  syncAllPendingCases,
} from "@/lib/autoSync";
import { isLocalOfficerMode, readLocalOfficerConfig } from "@/lib/localMode";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  ensureAutoSyncDaemonStarted();
  const status = await getAutoSyncStatus();
  return NextResponse.json(status);
}

export async function POST(req: NextRequest) {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  ensureAutoSyncDaemonStarted();

  try {
    const body = (await req.json().catch(() => ({}))) as {
      caseId?: string;
      pingOnly?: boolean;
      syncAllPending?: boolean;
      forceOverwrite?: boolean;
    };

    if (body.syncAllPending) {
      const status = await syncAllPendingCases();
      return NextResponse.json(status);
    }

    const cfg = await readLocalOfficerConfig();
    if (!cfg.syncToken) {
      return NextResponse.json(
        {
          error:
            "ยังไม่ได้ใส่รหัสเชื่อมต่อเว็บท่านกรรมการ (Sync Token) กรุณากดปุ่ม 'ตั้งค่าเครื่อง' ด้านบนเพื่อวางรหัสก่อนส่งงาน",
        },
        { status: 400 },
      );
    }

    if (body.pingOnly) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch(`${cfg.portalUrl}/api/sync/ping`, {
          method: "GET",
          headers: { "x-sync-token": cfg.syncToken },
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await parseStrictJsonResponse(res);
        if (!res.ok) {
          return NextResponse.json(
            { error: String(data?.error || `เชื่อมต่อเว็บไม่สำเร็จ (HTTP ${res.status})`) },
            { status: res.status },
          );
        }
        // GPC-07: Require valid JSON receipt with ok === true
        if (!data || data.ok !== true) {
          return NextResponse.json(
            {
              error:
                "เว็บปลายทางตอบกลับไม่ตรงรูปแบบใบตอบรับ (อาจถูกคั่นด้วยหน้าล็อกอินหรือพร็อกซีเครือข่าย) จึงยังไม่ยืนยันการเชื่อมต่อ",
              code: "UNVERIFIED_RECEIPT",
            },
            { status: 502 },
          );
        }
        return NextResponse.json({
          ok: true,
          keyId: typeof data.keyId === "string" ? data.keyId : "",
          portalUrl: cfg.portalUrl,
          appVersion: String(data.appVersion || ""),
          commitSha: String(data.commitSha || ""),
          storage: String(data.storage || ""),
        });
      } finally {
        clearTimeout(timer);
      }
    }

    const caseId = String(body.caseId || "").trim();
    if (!caseId) {
      return NextResponse.json({ error: "กรุณาระบุสำนวนที่ต้องการส่งขึ้นเว็บ" }, { status: 400 });
    }

    const outcome = await pushSingleCaseToPortal(caseId, {
      forceOverwrite: Boolean(body.forceOverwrite),
    });

    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: outcome.error || "ส่งงานขึ้นเว็บท่านกรรมการไม่สำเร็จ",
          code: outcome.code,
          offline: outcome.offline,
          portalVersion: outcome.portalVersionConflict,
          portalUpdatedBy: outcome.portalUpdatedBy,
          portalUpdatedAt: outcome.portalUpdatedAt,
          byteLength: outcome.byteLength,
          maxBytes: outcome.maxBytes,
        },
        { status: outcome.status },
      );
    }

    return NextResponse.json({
      ok: true,
      portalUrl: outcome.portalUrl,
      caseId: outcome.caseId,
      syncedAt: outcome.syncedAt,
      portalVersion: outcome.portalVersion,
      syncedLocalVersion: outcome.syncedLocalVersion,
      hasNewerLocalEdits: outcome.hasNewerLocalEdits,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `เชื่อมต่อเว็บท่านกรรมการไม่สำเร็จ: ${err.message}`
            : "เชื่อมต่อเว็บท่านกรรมการไม่สำเร็จ",
      },
      { status: 502 },
    );
  }
}
