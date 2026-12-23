import { NextRequest, NextResponse } from "next/server";
import pkg from "../../../../../package.json";
import { MAX_USERS_LIMIT, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getStorageBackend } from "@/lib/db";
import {
  isLocalActivationRequired,
  isLocalMachineActivated,
  isLocalOfficerMode,
  maskTokenHint,
  readLocalOfficerConfig,
} from "@/lib/localMode";
import { getOcrCapabilities } from "@/lib/ocrClient";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) {
    const res = NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
    res.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  }
  const localMode = isLocalOfficerMode();
  const [storage, ocr, officerCfg] = await Promise.all([
    getStorageBackend(),
    getOcrCapabilities(),
    localMode ? readLocalOfficerConfig() : Promise.resolve(null),
  ]);
  return NextResponse.json({
    user: {
      id: session.uid,
      username: session.username,
      displayName: session.displayName,
      role: session.role,
    },
    localOfficerMode: localMode,
    activationRequired: localMode ? isLocalActivationRequired() : false,
    activated: localMode && officerCfg ? isLocalMachineActivated(officerCfg) : true,
    appVersion: pkg.version,
    officerConfig: officerCfg
      ? {
          officerName: officerCfg.officerName,
          portalUrl: officerCfg.portalUrl,
          syncConfigured: Boolean(officerCfg.syncToken),
          tokenHint: maskTokenHint(officerCfg.syncToken),
          autoSyncOnDraft: officerCfg.autoSyncOnDraft,
          accessKeyId: officerCfg.accessKeyId || "",
          activatedAt: officerCfg.activatedAt || "",
        }
      : null,
    storage,
    maxUsers: MAX_USERS_LIMIT,
    ocr,
  });
}
