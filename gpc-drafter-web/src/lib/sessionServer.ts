import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken, type SessionClaims } from "./auth";
import { getUserById } from "./db";
import { isLocalOfficerMode, readLocalOfficerConfig } from "./localMode";

export async function getActiveSession(req: NextRequest): Promise<SessionClaims | null> {
  if (isLocalOfficerMode()) {
    const cfg = await readLocalOfficerConfig();
    return {
      uid: "local_officer",
      username: "local",
      displayName: cfg.officerName,
      role: "OFFICER",
      exp: Math.floor(Date.now() / 1000) + 86400,
    };
  }
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const claims = verifySessionToken(token);
  if (!claims) return null;
  // Re-verify active status in store so disabled accounts are revoked immediately
  const user = await getUserById(claims.uid);
  if (!user || !user.isActive) return null;
  return {
    ...claims,
    displayName: user.displayName,
    role: user.role,
  };
}
