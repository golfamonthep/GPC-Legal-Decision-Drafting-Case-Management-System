import { NextRequest, NextResponse } from "next/server";
import pkg from "../../../../../package.json";
import { getStorageBackend } from "@/lib/db";
import { verifySyncToken } from "@/lib/localMode";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const tokenCheck = verifySyncToken(req.headers.get("x-sync-token"));
  if (!tokenCheck.configured) {
    return NextResponse.json(
      { error: "เซิร์ฟเวอร์เว็บหลักยังไม่ได้ตั้งค่า PORTAL_SYNC_TOKEN" },
      { status: 503 },
    );
  }
  if (!tokenCheck.ok) {
    return NextResponse.json(
      { error: "รหัสเชื่อมต่อส่งงาน (Sync Token) ไม่ถูกต้อง" },
      { status: 401 },
    );
  }

  const storage = await getStorageBackend();
  return NextResponse.json({
    ok: true,
    storage,
    appVersion: pkg.version,
    commitSha: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7),
    serverTime: new Date().toISOString(),
  });
}
