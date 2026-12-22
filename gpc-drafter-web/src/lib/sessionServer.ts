import type { NextRequest } from "next/server";
import type { SessionClaims } from "./auth";
import { isLocalOfficerMode, readLocalOfficerConfig } from "./localMode";

export async function getActiveSession(_req: NextRequest): Promise<SessionClaims> {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  if (isLocalOfficerMode()) {
    const cfg = await readLocalOfficerConfig();
    return {
      uid: "local_officer",
      username: "local",
      displayName: cfg.officerName,
      role: "OFFICER",
      exp,
    };
  }
  // Open direct-access mode on web portal (always non-ADMIN so admin-only endpoints stay blocked)
  return {
    uid: "portal_user",
    username: "gpc",
    displayName: "ฝ่ายนิติกร ก.พ.ค.ตร.",
    role: "OFFICER",
    exp,
  };
}
