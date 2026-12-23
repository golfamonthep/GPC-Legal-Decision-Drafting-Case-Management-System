import { NextRequest, NextResponse } from "next/server";
import {
  isLocalActivationRequired,
  isLocalMachineActivated,
  isLocalOfficerMode,
  maskTokenHint,
  readLocalOfficerConfig,
  writeLocalOfficerConfig,
} from "@/lib/localMode";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  const cfg = await readLocalOfficerConfig();
  return NextResponse.json(
    {
      officerName: cfg.officerName,
      portalUrl: cfg.portalUrl,
      syncConfigured: Boolean(cfg.syncToken),
      tokenHint: maskTokenHint(cfg.syncToken),
      autoSyncOnDraft: cfg.autoSyncOnDraft,
      accessKeyId: cfg.accessKeyId || "",
      activatedAt: cfg.activatedAt || "",
      activationRequired: isLocalActivationRequired(),
      activated: isLocalMachineActivated(cfg),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(req: NextRequest) {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  try {
    const body = await req.json();
    const patch: {
      officerName?: string;
      portalUrl?: string;
      syncToken?: string;
      autoSyncOnDraft?: boolean;
    } = {};
    if (typeof body?.officerName === "string") patch.officerName = body.officerName;
    if (typeof body?.portalUrl === "string") patch.portalUrl = body.portalUrl;
    if (typeof body?.syncToken === "string" && body.syncToken.trim()) {
      patch.syncToken = body.syncToken.trim();
    }
    if (typeof body?.autoSyncOnDraft === "boolean") {
      patch.autoSyncOnDraft = body.autoSyncOnDraft;
    }
    const saved = await writeLocalOfficerConfig(patch);
    return NextResponse.json({
      ok: true,
      officerName: saved.officerName,
      portalUrl: saved.portalUrl,
      syncConfigured: Boolean(saved.syncToken),
      tokenHint: maskTokenHint(saved.syncToken),
      autoSyncOnDraft: saved.autoSyncOnDraft,
      accessKeyId: saved.accessKeyId || "",
      activatedAt: saved.activatedAt || "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "บันทึกการตั้งค่าไม่สำเร็จ" },
      { status: 400 },
    );
  }
}
