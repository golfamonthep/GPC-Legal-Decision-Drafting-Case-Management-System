import { NextRequest, NextResponse } from "next/server";

const UNIFIED_MASTER_DRAFTER_URL =
  (process.env.UNIFIED_MASTER_DRAFTER_URL || "").trim() ||
  "https://pmspc-pol-gen-wichean.vercel.app/drafter";

export default function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // On Vercel (legacy web domain): redirect browser page traffic straight to the unified Master site
  // while keeping `/api/*` live so already-distributed desktop `.exe` (v1.9–v2.1.0) keep syncing
  // and checking OTA updates with zero interruption.
  const isVercelWeb = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  if (isVercelWeb && !pathname.startsWith("/api/")) {
    return NextResponse.redirect(UNIFIED_MASTER_DRAFTER_URL, 307);
  }

  // Local officer desktop `.exe`: direct open access (redirect legacy /login bookmarks to /)
  if (pathname === "/login" || pathname.startsWith("/login/")) {
    const homeUrl = req.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl, 302);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|pdfjs/|garuda\\.png|circle-mark\\.png|brace-left\\.png|kpkt-logo\\.png|wichian-portrait\\.png|amonthep-portrait\\.jpg|favicon\\.ico).*)",
  ],
};
