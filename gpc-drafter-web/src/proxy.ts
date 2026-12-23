import { NextRequest, NextResponse } from "next/server";

export default function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // Direct open access: redirect legacy /login bookmarks straight to the main workspace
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
