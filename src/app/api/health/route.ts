import { NextResponse } from "next/server";
import { isAuthConfigured, MAX_USERS_LIMIT } from "@/lib/drafter/auth";
import { getStorageBackend } from "@/lib/drafter/db";
import { getEnvSyncToken, isLocalOfficerMode } from "@/lib/drafter/localMode";
import { getOcrCapabilities } from "@/lib/drafter/ocrClient";
import { DRAFTER_APP_VERSION } from "@/lib/drafter/otaRelease";

export const dynamic = "force-dynamic";

export async function GET() {
  const [storage, ocr] = await Promise.all([getStorageBackend(), getOcrCapabilities()]);
  return NextResponse.json(
    {
      ok: true,
      unifiedMaster: true,
      appVersion: DRAFTER_APP_VERSION,
      commitSha: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7),
      localOfficerMode: isLocalOfficerMode(),
      authConfigured: isAuthConfigured(),
      syncConfigured: Boolean(getEnvSyncToken()),
      storage,
      maxUsers: MAX_USERS_LIMIT,
      ocr,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
