import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import type { SessionClaims } from "./auth";
import { isLocalOfficerMode, readLocalOfficerConfig } from "./localMode";

/**
 * Direct-open session resolver for `/drafter` and `/api/drafter/*` on the unified Master site:
 * - If the user is already signed in to the Master portal, attributes edits/audits to their real Master account.
 * - If visiting `/drafter` directly without signing in (open-access mode), returns the standard OFFICER session.
 */
export async function getActiveDrafterSession(_req?: NextRequest): Promise<SessionClaims> {
  if (isLocalOfficerMode()) {
    const cfg = await readLocalOfficerConfig();
    return {
      uid: "local_officer",
      username: "local",
      displayName: cfg.officerName || "นิติกร ก.พ.ค.ตร.",
      role: "OFFICER",
      exp: Math.floor(Date.now() / 1000) + 86400 * 30,
    };
  }

  try {
    const masterUser = await getCurrentUser();
    if (masterUser) {
      return {
        uid: masterUser.id || "master_user",
        username: masterUser.email || "master",
        displayName: masterUser.name || "ผู้ใช้งานระบบ ก.พ.ค.ตร.",
        role: "OFFICER",
        exp: Math.floor(Date.now() / 1000) + 86400 * 30,
      };
    }
  } catch {
    // Unauthenticated direct access to /drafter — fall back to open OFFICER session.
  }

  return {
    uid: "portal_user",
    username: "gpc",
    displayName: "ฝ่ายนิติกร ก.พ.ค.ตร.",
    role: "OFFICER",
    exp: Math.floor(Date.now() / 1000) + 86400 * 30,
  };
}
