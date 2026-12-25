import { NextRequest, NextResponse } from "next/server";
import { MAX_USERS_LIMIT } from "@/lib/drafter/auth";
import { getStorageBackend } from "@/lib/drafter/db";
import { isLocalOfficerMode } from "@/lib/drafter/localMode";
import { getOcrCapabilities } from "@/lib/drafter/ocrClient";
import { DRAFTER_APP_VERSION } from "@/lib/drafter/otaRelease";
import { getActiveDrafterSession } from "@/lib/drafter/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveDrafterSession(req);
  const [storage, ocr] = await Promise.all([getStorageBackend(), getOcrCapabilities()]);
  return NextResponse.json(
    {
      user: {
        id: session.uid,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
      },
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
