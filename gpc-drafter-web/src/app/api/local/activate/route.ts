import { NextRequest, NextResponse } from "next/server";
import { readBundledAccessVault, unlockAccessVault } from "@/lib/accessKey";
import {
  isLocalOfficerMode,
  maskTokenHint,
  readLocalOfficerConfig,
  writeLocalOfficerConfig,
} from "@/lib/localMode";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isLocalOfficerMode()) {
    return NextResponse.json(
      { error: "การลงทะเบียนรหัสสิทธิ์ใช้ได้เฉพาะในโปรแกรมที่ติดตั้งบนเครื่องนิติกรเท่านั้น" },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      accessKey?: string;
      officerName?: string;
    };
    const rawKey = String(body.accessKey || "").trim();
    if (!rawKey) {
      return NextResponse.json(
        { error: "กรุณากรอกรหัส Access Key ที่ได้รับจากสำนักงาน ก.พ.ค.ตร." },
        { status: 400 },
      );
    }

    const vault = await readBundledAccessVault();
    if (!vault) {
      return NextResponse.json(
        { error: "ไม่พบไฟล์ฐานรหัสสิทธิ์ (access-vault.json) ในโฟลเดอร์โปรแกรม กรุณาติดตั้งใหม่จากตัวติดตั้งทางการ" },
        { status: 503 },
      );
    }

    const unlocked = unlockAccessVault(vault, rawKey);
    if (!unlocked) {
      return NextResponse.json(
        {
          error:
            "รหัส Access Key ไม่ถูกต้อง กรุณาตรวจสอบตัวอักษรและขีดคั่นให้ตรงตามเอกสารที่ได้รับ (เช่น GPC-01-XXXX-XXXX)",
        },
        { status: 401 },
      );
    }

    const current = await readLocalOfficerConfig();
    const nextOfficerName =
      typeof body.officerName === "string" && body.officerName.trim()
        ? body.officerName.trim()
        : current.officerName;

    const saved = await writeLocalOfficerConfig({
      officerName: nextOfficerName,
      portalUrl: unlocked.portalUrl || current.portalUrl,
      syncToken: unlocked.syncToken,
      accessKeyId: unlocked.keyId,
      activatedAt: new Date().toISOString(),
      autoSyncOnDraft: true,
    });

    return NextResponse.json(
      {
        ok: true,
        accessKeyId: saved.accessKeyId || unlocked.keyId,
        officerConfig: {
          officerName: saved.officerName,
          portalUrl: saved.portalUrl,
          syncConfigured: Boolean(saved.syncToken),
          tokenHint: maskTokenHint(saved.syncToken),
          autoSyncOnDraft: saved.autoSyncOnDraft,
          accessKeyId: saved.accessKeyId || "",
          activatedAt: saved.activatedAt || "",
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลงทะเบียนรหัสสิทธิ์ไม่สำเร็จ" },
      { status: 400 },
    );
  }
}
