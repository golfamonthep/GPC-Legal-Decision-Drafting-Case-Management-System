import {
  get as blobGet,
  head as blobHead,
  issueSignedToken,
  presignUrl,
  put as blobPut,
} from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import { recordAudit } from "@/lib/db";
import { verifyMasterSyncTokenOnly, verifySyncToken } from "@/lib/localMode";
import {
  buildOtaBundleBlobPath,
  isSafeOtaBlobPath,
  OTA_MANIFEST_BLOB_PATH,
  OTA_MAX_BUNDLE_BYTES,
  SEMVER_RE,
  SHA256_HEX_RE,
  validateOtaManifest,
  type OtaReleaseManifest,
} from "@/lib/otaRelease";

export const dynamic = "force-dynamic";

function hasBlobStorage(): boolean {
  if ((process.env.GPC_DRAFTER_DISABLE_CLOUD || "").trim() === "1") return false;
  return Boolean((process.env.BLOB_READ_WRITE_TOKEN || "").trim());
}

async function readPublishedManifest(): Promise<OtaReleaseManifest | null> {
  if (!hasBlobStorage()) return null;
  try {
    const res = await blobGet(OTA_MANIFEST_BLOB_PATH, { access: "private", useCache: false });
    if (!res || !res.stream) return null;
    const text = await new Response(res.stream).text();
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    return validateOtaManifest(parsed);
  } catch {
    return null;
  }
}

/**
 * GET /api/sync/release
 * Authenticated with officer seat token (v2.GPC-XX.<hmac>) or master token.
 * - Without ?presign=1: returns latest published OTA manifest metadata.
 * - With ?presign=1: also issues a short-lived 10-minute presigned CDN GET URL directly
 *   from Private Vercel Blob so officer PCs download the ~18 MB app zip without serverless size limits.
 */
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
        error: `รหัสสิทธิ์การใช้งาน (${tokenCheck.keyId}) ถูกระงับโดยผู้ดูแลระบบแล้ว`,
        code: "ACCESS_KEY_REVOKED",
        keyId: tokenCheck.keyId,
      },
      { status: 403 },
    );
  }
  if (!tokenCheck.ok) {
    return NextResponse.json({ error: "รหัสเชื่อมต่อ (Sync Token) ไม่ถูกต้อง" }, { status: 401 });
  }

  if (!hasBlobStorage()) {
    return NextResponse.json(
      { ok: true, available: false, manifest: null, reason: "BLOB_NOT_CONFIGURED" },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const manifest = await readPublishedManifest();
  if (!manifest) {
    return NextResponse.json(
      { ok: true, available: false, manifest: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const wantPresign = req.nextUrl.searchParams.get("presign") === "1";
  if (!wantPresign) {
    return NextResponse.json(
      { ok: true, available: true, manifest },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const validUntil = Date.now() + 10 * 60 * 1000;
    const signed = await issueSignedToken({
      pathname: manifest.blobPathname,
      operations: ["get"],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(signed, {
      access: "private",
      operation: "get",
      pathname: manifest.blobPathname,
      validUntil,
      useCache: false,
    });

    return NextResponse.json(
      {
        ok: true,
        available: true,
        manifest,
        downloadUrl: presignedUrl,
        expiresAt: new Date(validUntil).toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? `สร้างลิงก์ดาวน์โหลดอัปเดตไม่สำเร็จ: ${err.message}` : "สร้างลิงก์ดาวน์โหลดไม่สำเร็จ",
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/sync/release
 * Strictly master PORTAL_SYNC_TOKEN ONLY (officer seat tokens v2.GPC-XX.* are rejected with 403).
 * Two-step publish workflow:
 * 1) action="prepare_upload" -> returns short-lived presigned PUT URL for gpc-drafter/releases/app-v<ver>.zip
 * 2) action="publish_manifest" -> verifies uploaded blob exists & size matches, then updates latest-manifest.json
 */
export async function POST(req: NextRequest) {
  const masterCheck = verifyMasterSyncTokenOnly(req.headers.get("x-sync-token"));
  if (!masterCheck.configured) {
    return NextResponse.json(
      { error: "เซิร์ฟเวอร์เว็บหลักยังไม่ได้ตั้งค่า PORTAL_SYNC_TOKEN" },
      { status: 503 },
    );
  }
  if (!masterCheck.ok) {
    return NextResponse.json(
      { error: "เฉพาะรหัสหลักผู้ดูแลระบบเท่านั้นที่เผยแพร่ชุดอัปเดต OTA ได้" },
      { status: 403 },
    );
  }
  if (!hasBlobStorage()) {
    return NextResponse.json(
      { error: "ยังไม่ได้เชื่อมต่อ Vercel Blob Storage สำหรับเก็บแพตช์อัปเดต" },
      { status: 503 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "").trim();

    if (action === "prepare_upload") {
      const version = String(body.version || "").trim().replace(/^v/i, "");
      const sizeBytes = Number(body.sizeBytes || 0);
      if (!SEMVER_RE.test(version)) {
        return NextResponse.json({ error: "รูปแบบเวอร์ชันไม่ถูกต้อง" }, { status: 400 });
      }
      if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > OTA_MAX_BUNDLE_BYTES) {
        return NextResponse.json(
          { error: `ขนาดไฟล์อัปเดตเกินเพดาน ${(OTA_MAX_BUNDLE_BYTES / (1024 * 1024)).toFixed(0)} MB` },
          { status: 400 },
        );
      }

      const pathname = buildOtaBundleBlobPath(version);
      const validUntil = Date.now() + 15 * 60 * 1000;
      const signed = await issueSignedToken({
        pathname,
        operations: ["put"],
        validUntil,
        allowedContentTypes: ["application/zip", "application/octet-stream"],
        maximumSizeInBytes: OTA_MAX_BUNDLE_BYTES,
      });
      const { presignedUrl } = await presignUrl(signed, {
        access: "private",
        operation: "put",
        pathname,
        validUntil,
        allowedContentTypes: ["application/zip", "application/octet-stream"],
        maximumSizeInBytes: OTA_MAX_BUNDLE_BYTES,
        allowOverwrite: true,
        addRandomSuffix: false,
      });

      return NextResponse.json(
        { ok: true, pathname, uploadUrl: presignedUrl, expiresAt: new Date(validUntil).toISOString() },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (action === "publish_manifest") {
      const version = String(body.version || "").trim().replace(/^v/i, "");
      const commitSha = String(body.commitSha || "").trim().slice(0, 40);
      const sha256 = String(body.sha256 || "").trim().toLowerCase();
      const sizeBytes = Number(body.sizeBytes || 0);
      const pathname = String(body.pathname || buildOtaBundleBlobPath(version)).trim();
      const notes = String(body.notes || "").trim().slice(0, 500);

      if (!SEMVER_RE.test(version) || !SHA256_HEX_RE.test(sha256) || !isSafeOtaBlobPath(pathname)) {
        return NextResponse.json({ error: "ข้อมูล manifest อัปเดตไม่ครบหรือรูปแบบไม่ถูกต้อง" }, { status: 400 });
      }
      if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > OTA_MAX_BUNDLE_BYTES) {
        return NextResponse.json({ error: "ขนาดไฟล์ไม่ถูกต้อง" }, { status: 400 });
      }

      // Verify uploaded zip actually exists in Private Blob and size matches
      const headMeta = await blobHead(pathname);
      if (!headMeta || headMeta.size !== sizeBytes) {
        return NextResponse.json(
          {
            error: `ไม่พบไฟล์แพตช์บน Blob หรือขนาดไม่ตรง (คาดหวัง ${sizeBytes} แต่พบ ${headMeta?.size ?? 0})`,
          },
          { status: 400 },
        );
      }

      const manifest: OtaReleaseManifest = {
        version,
        commitSha,
        sha256,
        sizeBytes,
        blobPathname: pathname,
        notes,
        publishedAt: new Date().toISOString(),
      };

      await blobPut(OTA_MANIFEST_BLOB_PATH, JSON.stringify(manifest, null, 2), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
      });

      await recordAudit({
        username: "admin",
        displayName: "ผู้ดูแลระบบ",
        action: "OTA_RELEASE_PUBLISHED",
        targetId: `v${version}`,
        detail: `เผยแพร่ชุดอัปเดต OTA รุ่น v${version} (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB · ${commitSha || "-"})`,
      });

      return NextResponse.json(
        { ok: true, manifest },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json({ error: "ไม่รองรับคำสั่ง action นี้" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เผยแพร่ชุดอัปเดต OTA ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
