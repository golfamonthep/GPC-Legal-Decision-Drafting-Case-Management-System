import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import { MAX_USERS_LIMIT } from "@/lib/drafter/auth";
import { getStorageBackend } from "@/lib/drafter/db";
import { getFreeAiCapabilities } from "@/lib/drafter/grievanceSynthesizer";
import { isLocalOfficerMode } from "@/lib/drafter/localMode";
import { getOcrCapabilities } from "@/lib/drafter/ocrClient";
import { DRAFTER_APP_VERSION } from "@/lib/drafter/otaRelease";
import { getActiveDrafterSession } from "@/lib/drafter/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const [session, storage, ocr, masterUser] = await Promise.all([
    getActiveDrafterSession(req),
    getStorageBackend(),
    getOcrCapabilities(),
    getCurrentUser().catch(() => null),
  ]);

  const canUseAdminSynthesis = Boolean(
    masterUser &&
      (masterUser.role === "ADMIN" ||
        masterUser.role === "COMMISSIONER" ||
        hasPermission(masterUser.role, "USE_ANALYSIS")),
  );

  return NextResponse.json(
    {
      user: {
        id: session.uid,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
      },
      canUseAdminSynthesis,
      masterRole: masterUser?.role || null,
      freeAi: getFreeAiCapabilities(),
      localOfficerMode: isLocalOfficerMode(),
      activationRequired: false,
      activated: true,
      appVersion: DRAFTER_APP_VERSION,
      officerConfig: null,
      storage,
      maxUsers: MAX_USERS_LIMIT,
      ocr,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
