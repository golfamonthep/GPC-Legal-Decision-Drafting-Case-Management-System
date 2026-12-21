import crypto from "crypto";
import type { NextRequest } from "next/server";
import { getAuthMode } from "@/lib/auth/auth-mode";
import { MVP_SESSION_COOKIE, verifySignedMvpSessionToken } from "@/lib/auth/mvp-session";

export const INTAKE_GATE_COOKIE = "gpc_intake_gate";
export const INTAKE_GATE_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours

export interface GateConfigStatus {
  passcodeConfigured: boolean;
  usernameRequired: boolean;
  passcodeSource: "DECISION_INTAKE_PASSCODE" | "MVP_ACCESS_CODE" | "none";
  siteAuthMode: string;
  requiresPasscode: boolean;
  misconfiguredInProd: boolean;
}

function getConfiguredCredentials(): {
  username: string;
  password: string;
  source: GateConfigStatus["passcodeSource"];
} {
  const dedicatedPass = (process.env.DECISION_INTAKE_PASSCODE || "").trim();
  if (dedicatedPass) {
    const dedicatedUser =
      (process.env.DECISION_INTAKE_USERNAME || process.env.MVP_USERNAME || "").trim();
    return { username: dedicatedUser, password: dedicatedPass, source: "DECISION_INTAKE_PASSCODE" };
  }
  const sharedPass = (process.env.MVP_ACCESS_CODE || "").trim();
  if (sharedPass) {
    const sharedUser = (process.env.MVP_USERNAME || "").trim();
    return { username: sharedUser, password: sharedPass, source: "MVP_ACCESS_CODE" };
  }
  return { username: "", password: "", source: "none" };
}

function getSigningSecret(): string {
  const explicit =
    (process.env.DECISION_INTAKE_SECRET || "").trim() ||
    (process.env.MVP_SESSION_SECRET || "").trim() ||
    (process.env.NEXTAUTH_SECRET || "").trim() ||
    (process.env.AUTH_SECRET || "").trim();
  if (explicit) return explicit;
  const { username, password } = getConfiguredCredentials();
  if (password) {
    return crypto
      .createHash("sha256")
      .update(`gpc-intake-gate:${username}:${password}`)
      .digest("hex");
  }
  return "";
}

export function getGateConfigStatus(): GateConfigStatus {
  const { username, password, source } = getConfiguredCredentials();
  const siteAuthMode = getAuthMode();
  const isProd = process.env.NODE_ENV === "production";
  const passcodeConfigured = Boolean(password);
  const requiresPasscode = passcodeConfigured;
  const misconfiguredInProd = isProd && !passcodeConfigured && siteAuthMode === "none";
  return {
    passcodeConfigured,
    usernameRequired: Boolean(username),
    passcodeSource: source,
    siteAuthMode,
    requiresPasscode,
    misconfiguredInProd,
  };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifySuppliedCredentials(username: string, password: string): boolean {
  const expected = getConfiguredCredentials();
  if (!expected.password || !password) return false;
  const passOk = timingSafeStringEqual(password.trim(), expected.password);
  if (!expected.username) return passOk;
  if (!username) return false;
  const userOk = timingSafeStringEqual(username.trim(), expected.username);
  return userOk && passOk;
}

export function verifySuppliedPasscode(candidate: string): boolean {
  const expected = getConfiguredCredentials();
  if (!expected.password || !candidate) return false;
  return timingSafeStringEqual(candidate.trim(), expected.password);
}

function signPayload(payload: string): string {
  const secret = getSigningSecret();
  if (!secret) throw new Error("INTAKE_GATE_SECRET_MISSING");
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function createSignedIntakeGateToken(): string {
  const expiresAt = Math.floor(Date.now() / 1000) + INTAKE_GATE_MAX_AGE_SECONDS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `v1.${expiresAt}.${nonce}`;
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function verifySignedIntakeGateToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 4) return false;
  const [version, expRaw, nonce, suppliedSig] = parts;
  if (version !== "v1" || !expRaw || !nonce || !suppliedSig) return false;
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  try {
    const expected = signPayload(`${version}.${expRaw}.${nonce}`);
    return timingSafeStringEqual(suppliedSig, expected);
  } catch {
    return false;
  }
}

export async function isIntakeRequestAuthorized(req: NextRequest): Promise<{
  authorized: boolean;
  status: GateConfigStatus;
}> {
  const status = getGateConfigStatus();

  // Fail-closed in production if neither a dedicated passcode nor site auth is configured
  if (status.misconfiguredInProd) {
    return { authorized: false, status };
  }

  // If passcode gate is configured, require a valid signed intake cookie
  if (status.requiresPasscode) {
    const token = req.cookies.get(INTAKE_GATE_COOKIE)?.value;
    if (verifySignedIntakeGateToken(token)) {
      return { authorized: true, status };
    }
    // Honor an active site mvp_session cookie when the credentials match the site login
    // (avoids forcing the user to type the exact same username/password twice in a row)
    const creds = getConfiguredCredentials();
    const sameAsSiteLogin =
      status.passcodeSource === "MVP_ACCESS_CODE" ||
      (Boolean(process.env.MVP_ACCESS_CODE) &&
        creds.password === (process.env.MVP_ACCESS_CODE || "").trim() &&
        (!creds.username || creds.username === (process.env.MVP_USERNAME || "").trim()));
    if (sameAsSiteLogin) {
      const mvpToken = req.cookies.get(MVP_SESSION_COOKIE)?.value;
      if (await verifySignedMvpSessionToken(mvpToken)) {
        return { authorized: true, status };
      }
    }
    return { authorized: false, status };
  }

  return { authorized: true, status };
}
