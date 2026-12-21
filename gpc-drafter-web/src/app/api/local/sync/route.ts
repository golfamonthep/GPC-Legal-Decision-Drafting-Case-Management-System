import { NextRequest, NextResponse } from "next/server";
import { compactCaseForStorage, getCaseById, mutateCase, recordAudit } from "@/lib/db";
import { isLocalOfficerMode, MAX_SYNC_PAYLOAD_BYTES, readLocalOfficerConfig } from "@/lib/localMode";

export const dynamic = "force-dynamic";

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 18) return false;
  return !Number.isNaN(Date.parse(value));
}

async function parseStrictJsonResponse(res: Response): Promise<Record<string, unknown> | null> {
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) return null;
  try {
    const parsed = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      caseId?: string;
      pingOnly?: boolean;
      forceOverwrite?: boolean;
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
          portalUrl: cfg.portalUrl,
          appVersion: String(data.appVersion || ""),
          commitSha: String(data.commitSha || ""),
          storage: String(data.storage || ""),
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

      const snapshotLocalVersion = found.version || 1;
      const payloadCase = compactCaseForStorage(
        {
          ...found,
          syncedByOfficer: cfg.officerName,
          syncSource: "officer_desktop",
        },
        "sync",
      );

      const serializedBody = JSON.stringify({
        officerName: cfg.officerName,
        expectedPortalVersion: found.syncedPortalVersion,
        forceOverwrite: Boolean(body.forceOverwrite),
        case: payloadCase,
      });

      // GPC-24: Measure actual UTF-8 byte length BEFORE sending over HTTPS
      const byteLength = Buffer.byteLength(serializedBody, "utf8");
      if (byteLength > MAX_SYNC_PAYLOAD_BYTES) {
        const mb = (byteLength / (1024 * 1024)).toFixed(2);
        return NextResponse.json(
          {
            error: `สำนวนนี้มีขนาดข้อมูล ${mb} MB เกินเพดานส่งขึ้นเว็บ 4.00 MB — ข้อมูลในเครื่องยังอยู่ครบ สามารถส่งออกไฟล์ Word (.docx) จากเครื่องนี้ได้ทันที หรือแยกเฉพาะหน้าสำคัญในเอกสารที่ยาวมาก`,
            code: "PAYLOAD_TOO_LARGE",
            byteLength,
            maxBytes: MAX_SYNC_PAYLOAD_BYTES,
          },
          { status: 413 },
        );
      }

      const res = await fetch(`${cfg.portalUrl}/api/sync/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-sync-token": cfg.syncToken,
        },
        body: serializedBody,
        signal: controller.signal,
      });

      const data = await parseStrictJsonResponse(res);
      if (!res.ok) {
        return NextResponse.json(
          {
            error: String(data?.error || `ส่งงานขึ้นเว็บท่านกรรมการไม่สำเร็จ (HTTP ${res.status})`),
            code: typeof data?.code === "string" ? data.code : undefined,
            portalVersion: data?.portalVersion,
            portalUpdatedBy: data?.portalUpdatedBy,
            portalUpdatedAt: data?.portalUpdatedAt,
          },
          { status: res.status },
        );
      }

      // GPC-07: Never claim sync succeeded unless remote returns a valid verified receipt!
      const validReceipt =
        Boolean(data) &&
        data?.ok === true &&
        data?.caseId === found.id &&
        typeof data?.version === "number" &&
        Number.isInteger(data.version) &&
        data.version >= 1 &&
        isIsoTimestamp(data?.syncedAt);

      if (!validReceipt || !data) {
        return NextResponse.json(
          {
            error:
              "ส่งคำขอแล้วแต่ไม่ได้รับใบยืนยันการบันทึกที่สมบูรณ์จากเว็บปลายทาง (อาจติดหน้าคั่นเครือข่าย/พร็อกซี) จึงยังไม่เปลี่ยนสถานะเป็นส่งแล้ว กรุณาลองส่งซ้ำอีกครั้ง",
            code: "UNVERIFIED_RECEIPT",
          },
          { status: 502 },
        );
      }

      const syncedAt = String(data.syncedAt);
      const portalVersion = Number(data.version);

      // GPC-06: Update ONLY sync receipt fields on the LATEST local record inside lock —
      // NEVER revert local edits made while the network request was in flight!
      const updatedLocal = await mutateCase(
        caseId,
        (latest) => ({
          ...latest,
          syncedByOfficer: cfg.officerName,
          syncedAt,
          syncedLocalVersion: snapshotLocalVersion,
          syncedPortalVersion: portalVersion,
          syncSource: "officer_desktop",
        }),
        { bumpVersion: false },
      );

      await recordAudit({
        username: "local",
        displayName: cfg.officerName,
        action: "LOCAL_SYNC_SENT",
        targetId: found.id,
        detail: `ส่งขึ้น ${cfg.portalUrl} สำเร็จ (รุ่นเครื่อง ${snapshotLocalVersion} -> รุ่นเว็บ ${portalVersion})`,
      });

      const hasNewerLocalEdits = Boolean(updatedLocal && updatedLocal.version > snapshotLocalVersion);

      return NextResponse.json({
        ok: true,
        portalUrl: cfg.portalUrl,
        syncedAt,
        syncedByOfficer: cfg.officerName,
        syncedLocalVersion: snapshotLocalVersion,
        portalVersion,
        hasNewerLocalEdits,
        case: updatedLocal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "หมดเวลาเชื่อมต่ออินเทอร์เน็ต (ยังไม่ยืนยันผลการส่ง) กรุณาตรวจสอบสัญญาณเน็ตแล้วลองส่งซ้ำ"
        : err instanceof Error
          ? err.message
          : "ส่งงานขึ้นเว็บไม่สำเร็จ";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
