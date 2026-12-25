import crypto from "crypto";
import type { UserRole } from "./types";

export const SESSION_COOKIE_NAME = "gpc_drafter_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
export const HARD_MAX_USERS_CAP = 10;

export function resolveMaxUsersLimit(raw: string | number | undefined = process.env.MAX_USERS): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return HARD_MAX_USERS_CAP;
  return Math.max(1, Math.min(HARD_MAX_USERS_CAP, parsed));
}

export const MAX_USERS_LIMIT = resolveMaxUsersLimit(process.env.MAX_USERS);

export interface SessionClaims {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  exp: number;
}

export function getSessionSecret(): string {
  const s = (process.env.SESSION_SECRET || "").trim();
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    return "";
  }
  return "dev-only-local-gpc-drafter-secret-do-not-use-in-prod";
}

export function isAuthConfigured(): boolean {
  return Boolean(getSessionSecret());
}

// ---------- Password Hashing (scrypt + random 16-byte salt) ----------

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plain, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ---------- Signed Session Token (HMAC-SHA256, Edge + Node compatible) ----------

function base64UrlEncode(input: Uint8Array | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(b64url: string): string {
  const pad = b64url.length % 4 === 0 ? "" : "=".repeat(4 - (b64url.length % 4));
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(b64, "base64").toString("utf8");
}

export function createSessionToken(user: {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}): string {
  const secret = getSessionSecret();
  if (!secret) throw new Error("SESSION_SECRET_MISSING");
  const claims: SessionClaims = {
    uid: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `v1.${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionClaims | null {
  if (!token) return null;
  const secret = getSessionSecret();
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const [, payloadB64, suppliedSig] = parts;
  if (!payloadB64 || !suppliedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  const a = Buffer.from(suppliedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const claims = JSON.parse(base64UrlDecode(payloadB64)) as SessionClaims;
    if (!claims?.uid || !claims?.username || !claims?.role) return null;
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

// ---------- In-Memory Login Brute-Force Rate Limiter ----------

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 8;
const failureBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(
  key: string,
  maxFailures = RATE_MAX_FAILURES,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = failureBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    failureBuckets.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= maxFailures) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const bucket = failureBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    failureBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    bucket.count += 1;
  }
}

export function clearLoginFailures(key: string): void {
  failureBuckets.delete(key);
}
