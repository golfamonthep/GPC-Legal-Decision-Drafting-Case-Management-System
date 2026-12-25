export const DRAFTER_APP_VERSION = "2.1.0";
export const OTA_MANIFEST_BLOB_PATH = "gpc-drafter/releases/latest-manifest.json";
export const OTA_RELEASE_PREFIX = "gpc-drafter/releases/";
export const OTA_MAX_BUNDLE_BYTES = 80 * 1024 * 1024; // 80 MB safety ceiling
export const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
export const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export interface OtaReleaseManifest {
  version: string;
  commitSha: string;
  sha256: string;
  sizeBytes: number;
  blobPathname: string;
  notes: string;
  publishedAt: string;
}

export function buildOtaBundleBlobPath(version: string): string {
  const clean = String(version || "").trim().replace(/^v/i, "");
  if (!SEMVER_RE.test(clean)) {
    throw new Error(`รูปแบบเวอร์ชันไม่ถูกต้อง: ${version}`);
  }
  return `${OTA_RELEASE_PREFIX}app-v${clean}.zip`;
}

export function isSafeOtaBlobPath(pathname: string): boolean {
  const p = String(pathname || "").trim();
  if (!p.startsWith(OTA_RELEASE_PREFIX) || !p.endsWith(".zip")) return false;
  if (p.includes("..") || p.includes("\\")) return false;
  return /^gpc-drafter\/releases\/app-v[0-9A-Za-z.-]+\.zip$/.test(p);
}

export function validateOtaManifest(raw: unknown): OtaReleaseManifest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const version = String(obj.version || "").trim().replace(/^v/i, "");
  const sha256 = String(obj.sha256 || "").trim().toLowerCase();
  const sizeBytes = Number(obj.sizeBytes || 0);
  const blobPathname = String(obj.blobPathname || "").trim();
  const commitSha = String(obj.commitSha || "").trim().slice(0, 40);
  const notes = String(obj.notes || "").trim().slice(0, 500);
  const publishedAt = String(obj.publishedAt || "").trim();

  if (!SEMVER_RE.test(version)) return null;
  if (!SHA256_HEX_RE.test(sha256)) return null;
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > OTA_MAX_BUNDLE_BYTES) return null;
  if (!isSafeOtaBlobPath(blobPathname)) return null;
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) return null;

  return {
    version,
    commitSha,
    sha256,
    sizeBytes,
    blobPathname,
    notes,
    publishedAt,
  };
}
