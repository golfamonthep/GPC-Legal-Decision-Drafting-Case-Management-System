import { NextRequest, NextResponse } from "next/server";
import { compactCaseForStorage, getCaseById, recordAudit, saveCase } from "@/lib/db";
import { isLocalOfficerMode, readLocalOfficerConfig } from "@/lib/localMode";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      caseId?: string;
      pingOnly?: boolean;
    };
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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);

    try {
      if (body.pingOnly) {
        const res = await fetch(`${cfg.portalUrl}/api/sync/ping`, {
          method: "GET",
          headers: { "x-sync-token": cfg.syncToken },
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return NextResponse.json(
            { error: data.error || `เชื่อมต่อเว็บไม่สำเร็จ (HTTP ${res.status})` },
            { status: res.status },
          );
        }
        return NextResponse.json({
          ok: true,
          portalUrl: cfg.portalUrl,
          appVersion: data.appVersion || "",
          commitSha: data.commitSha || "",
          storage: data.storage || "",
        });
      }

      const caseId = String(body.caseId || "").trim();
      if (!caseId) {
        return NextResponse.json({ error: "กรุณาระบุสำนวนที่ต้องการส่งขึ้นเว็บ" }, { status: 400 });
      }
      const found = await getCaseById(caseId);
      if (!found) {
        return NextResponse.json({ error: "ไม่พบสำนวนนี้ในเครื่อง" }, { status: 404 });
      }

      const payloadCase = compactCaseForStorage({
        ...found,
        syncedByOfficer: cfg.officerName,
        syncSource: "officer_desktop",
      });

      const res = await fetch(`${cfg.portalUrl}/api/sync/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-sync-token": cfg.syncToken,
        },
        body: JSON.stringify({
          officerName: cfg.officerName,
          case: payloadCase,
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json(
          { error: data.error || `ส่งงานขึ้นเว็บท่านกรรมการไม่สำเร็จ (HTTP ${res.status})` },
          { status: res.status },
        );
      }

      const syncedAt = String(data.syncedAt || new Date().toISOString());
      const updatedLocal = await saveCase({
        ...found,
        syncedByOfficer: cfg.officerName,
        syncedAt,
        syncSource: "officer_desktop",
      });
      await recordAudit({
        username: "local",
        displayName: cfg.officerName,
        action: "LOCAL_SYNC_SENT",
        targetId: found.id,
        detail: `ส่งขึ้น ${cfg.portalUrl} สำเร็จ (${found.documents.length} เอกสาร · ${found.draftBlocks.length} ส่วน)`,
      });

      return NextResponse.json({
        ok: true,
        portalUrl: cfg.portalUrl,
        syncedAt,
        syncedByOfficer: cfg.officerName,
        case: updatedLocal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "หมดเวลาเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบสัญญาณเน็ตแล้วลองส่งอีกครั้ง"
        : err instanceof Error
          ? err.message
          : "ส่งงานขึ้นเว็บไม่สำเร็จ";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
