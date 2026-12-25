import { NextRequest, NextResponse } from "next/server";
import { getStorageBackend } from "@/lib/drafter/db";
import { verifySyncToken } from "@/lib/drafter/localMode";
import { DRAFTER_APP_VERSION } from "@/lib/drafter/otaRelease";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const tokenCheck = verifySyncToken(req.headers.get("x-sync-token"));
  if (!tokenCheck.configured) {
    return NextResponse.json(
      { error: "เซิร์ฟเวอร์เว็บหลักยังไม่ได้ตั้งค่า PORTAL_SYNC_TOKEN" },
      { status: 503 },
    );
  }
  if (tokenCheck.revoked) {
    return NextResponse.json(
      {
        error: `รหัสสิทธิ์การใช้งาน (${tokenCheck.keyId}) ถูกระงับโดยผู้ดูแลระบบแล้ว กรุณาติดต่อสำนักงาน ก.พ.ค.ตร.`,
        code: "ACCESS_KEY_REVOKED",
        keyId: tokenCheck.keyId,
      },
      { status: 403 },
    );
  }
  if (!tokenCheck.ok) {
    return NextResponse.json(
      { error: "รหัสเชื่อมต่อส่งงาน (Sync Token) ไม่ถูกต้อง" },
      { status: 401 },
    );
  }

  const storage = await getStorageBackend();
  return NextResponse.json(
    {
      ok: true,
      unifiedMaster: true,
      keyId: tokenCheck.keyId && tokenCheck.keyId !== "MASTER" ? tokenCheck.keyId : undefined,
      storage,
      appVersion: DRAFTER_APP_VERSION,
      commitSha: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7),
      serverTime: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
