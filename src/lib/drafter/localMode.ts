import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { deriveSeatSyncToken, parseRevokedAccessKeys, SEAT_ID_RE } from "./accessKey";

export const DEFAULT_PORTAL_URL = "https://pmspc-pol-gen-wichean.vercel.app";
export const MAX_SYNC_PAYLOAD_BYTES = 4 * 1024 * 1024;

export function compareSemver(a: string, b: string): number {
  const pa = String(a || "0.0.0")
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0.0.0")
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function getOfficerConfigPath(): string {
  const override = (process.env.GPC_OFFICER_CONFIG_PATH || "").trim();
  if (override) return path.resolve(override);
  return path.join(process.cwd(), "data", "officer-config.json");
}

export interface LocalOfficerConfig {
  officerName: string;
  portalUrl: string;
  syncToken: string;
  autoSyncOnDraft: boolean;
  accessKeyId?: string;
  activatedAt?: string;
  configError?: string;
}

/**
 * Local Officer Desktop Mode (passwordless) is strictly forbidden on Vercel.
 * Only activates on an officer's own PC when LOCAL_OFFICER_MODE=1.
 */
export function isLocalOfficerMode(): boolean {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
  return (process.env.LOCAL_OFFICER_MODE || "").trim() === "1";
}

/**
 * When packaged via the desktop installer (GPC_REQUIRE_ACTIVATION=1),
 * the local app requires a valid first-time Access Key activation before use.
 */
export function isLocalActivationRequired(): boolean {
  if (!isLocalOfficerMode()) return false;
  return (process.env.GPC_REQUIRE_ACTIVATION || "").trim() === "1";
}

export function isLocalMachineActivated(cfg: Pick<LocalOfficerConfig, "accessKeyId" | "syncToken">): boolean {
  const keyId = String(cfg.accessKeyId || "").trim().toUpperCase();
  const tok = String(cfg.syncToken || "").trim();
  return Boolean(keyId && SEAT_ID_RE.test(keyId) && tok.startsWith(`v2.${keyId}.`));
}

export async function ensureLocalMachineActivated(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  if (!isLocalActivationRequired()) return { ok: true };
  const cfg = await readLocalOfficerConfig();
  if (isLocalMachineActivated(cfg)) return { ok: true };
  return {
    ok: false,
    error: "กรุณาลงทะเบียนรหัส Access Key ประจำเครื่องก่อนใช้งานครั้งแรก",
  };
}

export function normalizePortalUrl(raw: string): string {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_PORTAL_URL;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
    if (!isHttps && !isLocalHttp) {
      throw new Error("URL เว็บท่านกรรมการต้องขึ้นต้นด้วย https:// เท่านั้น");
    }
    return parsed.origin;
  } catch (err) {
    if (err instanceof Error && err.message.includes("https://")) throw err;
    throw new Error("รูปแบบ URL เว็บท่านกรรมการไม่ถูกต้อง");
  }
}

export function getEnvSyncToken(): string {
  return (process.env.PORTAL_SYNC_TOKEN || "").trim();
}

export function verifySyncToken(supplied: string | null | undefined): {
  ok: boolean;
  configured: boolean;
  revoked?: boolean;
  keyId?: string;
} {
  const expected = getEnvSyncToken();
  if (!expected) return { ok: false, configured: false };
  const candidate = String(supplied || "").trim();
  if (!candidate) return { ok: false, configured: true };

  // 1. Per-officer derived seat token: v2.<keyId>.<hmac> (supports instant per-officer revocation)
  if (candidate.startsWith("v2.")) {
    const parts = candidate.split(".");
    if (parts.length !== 3) return { ok: false, configured: true };
    const keyId = parts[1].trim().toUpperCase();
    if (!SEAT_ID_RE.test(keyId)) return { ok: false, configured: true };

    const expectedSeatToken = deriveSeatSyncToken(expected, keyId);
    const a = Buffer.from(expectedSeatToken, "utf8");
    const b = Buffer.from(candidate, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, configured: true };
    }

    const revokedSet = parseRevokedAccessKeys(process.env.REVOKED_ACCESS_KEYS);
    if (revokedSet.has(keyId)) {
      return { ok: false, configured: true, revoked: true, keyId };
    }
    return { ok: true, configured: true, revoked: false, keyId };
  }

  // 2. Legacy master token (backward compatible for existing pre-v1.9.0 installations)
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(candidate, "utf8");
  if (a.length !== b.length) return { ok: false, configured: true };
  return { ok: crypto.timingSafeEqual(a, b), configured: true };
}

/**
 * Strictly verifies the server master PORTAL_SYNC_TOKEN ONLY (never accepts v2.GPC-XX seat tokens).
 * Used for privileged administrative operations such as publishing OTA app updates.
 */
export function verifyMasterSyncTokenOnly(supplied: string | null | undefined): {
  ok: boolean;
  configured: boolean;
} {
  const expected = getEnvSyncToken();
  if (!expected) return { ok: false, configured: false };
  const candidate = String(supplied || "").trim();
  if (!candidate || candidate.startsWith("v2.")) return { ok: false, configured: true };
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(candidate, "utf8");
  if (a.length !== b.length) return { ok: false, configured: true };
  return { ok: crypto.timingSafeEqual(a, b), configured: true };
}

export function maskTokenHint(token: string): string {
  const t = token.trim();
  if (!t) return "";
  if (t.length <= 6) return "••••••";
  return `••••${t.slice(-4)}`;
}

/**
 * GPC-26: Strips UTF-8 BOM (\uFEFF) written by Windows PowerShell 5.1 so Thai officer names
 * persisted in data/officer-config.json are ALWAYS read accurately, and surfaces parse errors instead of silent discard.
 */
export async function readLocalOfficerConfig(): Promise<LocalOfficerConfig> {
  const fallback: LocalOfficerConfig = {
    officerName: (process.env.OFFICER_NAME || "นิติกร ก.พ.ค.ตร.").trim() || "นิติกร ก.พ.ค.ตร.",
    portalUrl: (() => {
      try {
        return normalizePortalUrl(process.env.PORTAL_SYNC_URL || DEFAULT_PORTAL_URL);
      } catch {
        return DEFAULT_PORTAL_URL;
      }
    })(),
    syncToken: getEnvSyncToken(),
    autoSyncOnDraft: true,
  };

  if (process.env.VERCEL || process.env.VERCEL_ENV) return fallback;

  const cfgPath = getOfficerConfigPath();
  let raw: string;
  try {
    raw = await fs.readFile(cfgPath, "utf8");
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "ENOENT") return fallback;
    return {
      ...fallback,
      configError: `อ่านไฟล์ตั้งค่าเครื่องไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  try {
    const cleaned = raw.replace(/^\uFEFF/, "").trim();
    const parsed = JSON.parse(cleaned) as Partial<LocalOfficerConfig>;
    let portalUrl = fallback.portalUrl;
    if (parsed.portalUrl) {
      try {
        portalUrl = normalizePortalUrl(parsed.portalUrl);
      } catch {
        portalUrl = fallback.portalUrl;
      }
    }
    const rawKeyId = String(parsed.accessKeyId || "").trim().toUpperCase();
    return {
      officerName: String(parsed.officerName || fallback.officerName).trim() || fallback.officerName,
      portalUrl,
      syncToken: String(parsed.syncToken || fallback.syncToken).trim(),
      autoSyncOnDraft:
        parsed.autoSyncOnDraft !== undefined ? Boolean(parsed.autoSyncOnDraft) : true,
      accessKeyId: rawKeyId && SEAT_ID_RE.test(rawKeyId) ? rawKeyId : undefined,
      activatedAt:
        typeof parsed.activatedAt === "string" && parsed.activatedAt.trim()
          ? parsed.activatedAt.trim()
          : undefined,
    };
  } catch (err) {
    return {
      ...fallback,
      configError: `ไฟล์ตั้งค่า officer-config.json รูปแบบไม่ถูกต้อง (${err instanceof Error ? err.message : "parse error"})`,
    };
  }
}

export async function writeLocalOfficerConfig(
  patch: Partial<LocalOfficerConfig>,
): Promise<LocalOfficerConfig> {
  if (!isLocalOfficerMode()) {
    throw new Error("การตั้งค่าเครื่องนิติกรใช้ได้เฉพาะในโหมดติดตั้งบนเครื่องเท่านั้น");
  }
  const current = await readLocalOfficerConfig();
  const next: LocalOfficerConfig = {
    officerName:
      patch.officerName !== undefined
        ? String(patch.officerName).trim().slice(0, 120) || "นิติกร ก.พ.ค.ตร."
        : current.officerName,
    portalUrl:
      patch.portalUrl !== undefined ? normalizePortalUrl(patch.portalUrl) : current.portalUrl,
    syncToken:
      patch.syncToken !== undefined ? String(patch.syncToken).trim() : current.syncToken,
    autoSyncOnDraft:
      patch.autoSyncOnDraft !== undefined ? Boolean(patch.autoSyncOnDraft) : current.autoSyncOnDraft,
    accessKeyId:
      patch.accessKeyId !== undefined
        ? String(patch.accessKeyId || "").trim().toUpperCase() || undefined
        : current.accessKeyId,
    activatedAt:
      patch.activatedAt !== undefined
        ? String(patch.activatedAt || "").trim() || undefined
        : current.activatedAt,
  };
  const cfgPath = getOfficerConfigPath();
  await fs.mkdir(path.dirname(cfgPath), { recursive: true });
  const tmpPath = `${cfgPath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), "utf8");
  await fs.rename(tmpPath, cfgPath);
  return next;
}
