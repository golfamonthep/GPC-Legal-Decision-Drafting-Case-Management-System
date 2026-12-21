import { NextResponse } from "next/server";
import pkg from "../../../../package.json";
import { isAuthConfigured, MAX_USERS_LIMIT } from "@/lib/auth";
import { getStorageBackend } from "@/lib/db";
import { getEnvSyncToken, isLocalOfficerMode } from "@/lib/localMode";
import { getOcrCapabilities } from "@/lib/ocrClient";

export const dynamic = "force-dynamic";

export async function GET() {
  const [storage, ocr] = await Promise.all([getStorageBackend(), getOcrCapabilities()]);
  return NextResponse.json({
    ok: true,
    appVersion: pkg.version,
    commitSha: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7),
    localOfficerMode: isLocalOfficerMode(),
    authConfigured: isAuthConfigured(),
    syncConfigured: Boolean(getEnvSyncToken()),
    storage,
    maxUsers: MAX_USERS_LIMIT,
    ocr,
  });
}
