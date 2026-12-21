import { NextResponse } from "next/server";
import { isAuthConfigured, MAX_USERS_LIMIT } from "@/lib/auth";
import { getStorageBackend } from "@/lib/db";
import { getOcrCapabilities } from "@/lib/ocrClient";

export const dynamic = "force-dynamic";

export async function GET() {
  const [storage, ocr] = await Promise.all([getStorageBackend(), getOcrCapabilities()]);
  return NextResponse.json({
    ok: true,
    authConfigured: isAuthConfigured(),
    storage,
    maxUsers: MAX_USERS_LIMIT,
    ocr,
  });
}
