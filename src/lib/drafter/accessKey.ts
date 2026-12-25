import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

export const ACCESS_KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ACCESS_VAULT_VERSION = 1;
export const ACCESS_VAULT_ITERATIONS = 100_000;
export const SEAT_ID_RE = /^GPC-(?:0[1-9]|10|[A-Z0-9]{2,12})$/;
const SAFE_KEY_INPUT_RE = /^[A-Z0-9-]{8,64}$/;

export interface AccessKeyRecord {
  keyId: string;
  accessKey: string;
  label?: string;
  createdAt: string;
}

export interface AccessVaultEntry {
  keyId: string;
  salt: string;
  iv: string;
  ciphertext: string;
  mac: string;
}

export interface AccessVaultFile {
  version: 1;
  kdf: "pbkdf2-sha256";
  iterations: number;
  generatedAt: string;
  portalUrl: string;
  entries: AccessVaultEntry[];
}

export interface UnlockedAccessPayload {
  keyId: string;
  syncToken: string;
  portalUrl: string;
}

export function normalizeAccessKey(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export function formatSeatId(index1Based: number): string {
  return `GPC-${String(index1Based).padStart(2, "0")}`;
}

function randomChunk(len: number): string {
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += ACCESS_KEY_ALPHABET[crypto.randomInt(0, ACCESS_KEY_ALPHABET.length)];
  }
  return out;
}

export function generateAccessKeyBatch(count = 10): AccessKeyRecord[] {
  const safeCount = Math.max(1, Math.min(50, Math.floor(count)));
  const now = new Date().toISOString();
  const records: AccessKeyRecord[] = [];
  for (let i = 1; i <= safeCount; i += 1) {
    const keyId = formatSeatId(i);
    records.push({
      keyId,
      accessKey: `${keyId}-${randomChunk(4)}-${randomChunk(4)}`,
      label: `นิติกรลำดับที่ ${i}`,
      createdAt: now,
    });
  }
  return records;
}

/**
 * Derives an unforgeable per-officer sync token from the server master PORTAL_SYNC_TOKEN.
 * Format: v2.<keyId>.<base64url(HMAC-SHA256(master, "gpc-seat:" + keyId))>
 * Because an officer only ever receives their own seat token (never the master token),
 * they cannot forge another seat's keyId, and revoking their keyId immediately blocks sync.
 */
export function deriveSeatSyncToken(masterSyncToken: string, keyId: string): string {
  const master = String(masterSyncToken || "").trim();
  const normalizedSeat = String(keyId || "").trim().toUpperCase();
  if (!master) throw new Error("masterSyncToken is required");
  if (!SEAT_ID_RE.test(normalizedSeat)) {
    throw new Error(`Invalid seat keyId: ${keyId}`);
  }
  const sig = crypto
    .createHmac("sha256", master)
    .update(`gpc-seat:${normalizedSeat}`, "utf8")
    .digest("base64url");
  return `v2.${normalizedSeat}.${sig}`;
}

export function parseRevokedAccessKeys(rawEnv: string | undefined): Set<string> {
  const set = new Set<string>();
  for (const part of String(rawEnv || "").split(/[\s,;]+/)) {
    const norm = part.trim().toUpperCase();
    if (norm) set.add(norm);
  }
  return set;
}

function computeVaultMac(
  macKey: Buffer,
  keyId: string,
  saltHex: string,
  ivHex: string,
  ctHex: string,
): Buffer {
  const macInput = `v1|${keyId}|${saltHex}|${ivHex}|${ctHex}`;
  return crypto.createHmac("sha256", macKey).update(macInput, "utf8").digest();
}

/**
 * Encrypts each officer's derived seat sync token under their unique Access Key using
 * PBKDF2-HMAC-SHA256 (100k iterations) + AES-256-CBC + Encrypt-then-MAC (HMAC-SHA256).
 * Compatible byte-for-byte with Windows PowerShell 5.1 (.NET Framework 4.8) AND Node.js.
 */
export function sealAccessVault(
  records: AccessKeyRecord[],
  masterSyncToken: string,
  portalUrl: string,
  iterations = ACCESS_VAULT_ITERATIONS,
): AccessVaultFile {
  const entries: AccessVaultEntry[] = records.map((rec) => {
    const keyId = rec.keyId.trim().toUpperCase();
    const normKey = normalizeAccessKey(rec.accessKey);
    if (!SEAT_ID_RE.test(keyId)) throw new Error(`Invalid keyId: ${rec.keyId}`);
    if (!SAFE_KEY_INPUT_RE.test(normKey)) throw new Error(`Invalid accessKey format for ${keyId}`);

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(16);
    const dk = crypto.pbkdf2Sync(Buffer.from(normKey, "utf8"), salt, iterations, 64, "sha256");
    const encKey = dk.subarray(0, 32);
    const macKey = dk.subarray(32, 64);

    const payloadJson = JSON.stringify({
      keyId,
      syncToken: deriveSeatSyncToken(masterSyncToken, keyId),
      portalUrl,
    });
    const cipher = crypto.createCipheriv("aes-256-cbc", encKey, iv);
    const ctBuf = Buffer.concat([cipher.update(payloadJson, "utf8"), cipher.final()]);

    const saltHex = salt.toString("hex");
    const ivHex = iv.toString("hex");
    const ctHex = ctBuf.toString("hex");
    const macHex = computeVaultMac(macKey, keyId, saltHex, ivHex, ctHex).toString("hex");

    return {
      keyId,
      salt: saltHex,
      iv: ivHex,
      ciphertext: ctHex,
      mac: macHex,
    };
  });

  return {
    version: ACCESS_VAULT_VERSION,
    kdf: "pbkdf2-sha256",
    iterations,
    generatedAt: new Date().toISOString(),
    portalUrl,
    entries,
  };
}

function tryUnlockEntry(
  entry: AccessVaultEntry,
  normKey: string,
  iterations: number,
): UnlockedAccessPayload | null {
  try {
    const salt = Buffer.from(entry.salt, "hex");
    const iv = Buffer.from(entry.iv, "hex");
    const ct = Buffer.from(entry.ciphertext, "hex");
    const expectedMac = Buffer.from(entry.mac, "hex");
    if (salt.length !== 16 || iv.length !== 16 || expectedMac.length !== 32 || ct.length === 0) {
      return null;
    }

    const dk = crypto.pbkdf2Sync(Buffer.from(normKey, "utf8"), salt, iterations, 64, "sha256");
    const encKey = dk.subarray(0, 32);
    const macKey = dk.subarray(32, 64);

    // Verify Encrypt-then-MAC BEFORE decrypting (prevents padding oracle attacks)
    const actualMac = computeVaultMac(macKey, entry.keyId, entry.salt, entry.iv, entry.ciphertext);
    if (actualMac.length !== expectedMac.length || !crypto.timingSafeEqual(actualMac, expectedMac)) {
      return null;
    }

    const decipher = crypto.createDecipheriv("aes-256-cbc", encKey, iv);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(plain) as Partial<UnlockedAccessPayload>;
    if (
      typeof parsed.keyId === "string" &&
      typeof parsed.syncToken === "string" &&
      parsed.syncToken.startsWith(`v2.${parsed.keyId}.`)
    ) {
      return {
        keyId: parsed.keyId,
        syncToken: parsed.syncToken,
        portalUrl: typeof parsed.portalUrl === "string" ? parsed.portalUrl : "",
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function unlockAccessVault(
  vault: AccessVaultFile,
  rawKey: string,
): UnlockedAccessPayload | null {
  if (!vault || vault.version !== 1 || !Array.isArray(vault.entries) || vault.entries.length === 0) {
    return null;
  }
  const normKey = normalizeAccessKey(rawKey);
  if (!SAFE_KEY_INPUT_RE.test(normKey)) return null;

  const iterations =
    Number.isInteger(vault.iterations) && vault.iterations >= 10_000 && vault.iterations <= 500_000
      ? vault.iterations
      : ACCESS_VAULT_ITERATIONS;

  // Hint-first lookup: if key begins with "<keyId>-", check that entry first (~80ms)
  const hintPrefix = normKey.split("-").slice(0, 2).join("-");
  const ordered = [...vault.entries].sort((a, b) => {
    const aMatch = a.keyId.toUpperCase() === hintPrefix ? 0 : 1;
    const bMatch = b.keyId.toUpperCase() === hintPrefix ? 0 : 1;
    return aMatch - bMatch;
  });

  for (const entry of ordered) {
    const unlocked = tryUnlockEntry(entry, normKey, iterations);
    if (unlocked) return unlocked;
  }
  return null;
}

export async function readBundledAccessVault(): Promise<AccessVaultFile | null> {
  const candidates = [
    (process.env.GPC_ACCESS_VAULT_PATH || "").trim(),
    path.join(process.cwd(), "access-vault.json"),
    path.join(process.cwd(), "installer", "access-vault.json"),
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      const raw = await fs.readFile(p, "utf8");
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as AccessVaultFile;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.entries)) {
        return parsed;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}
