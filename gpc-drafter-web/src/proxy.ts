import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth";

const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/health",
  "/api/sync/push",
  "/api/sync/ping",
]);

function isLocalOfficerModeEdge(): boolean {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
  return (process.env.LOCAL_OFFICER_MODE || "").trim() === "1";
}

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return true;
  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/pdfjs/") ||
    pathname === "/garuda.png" ||
    pathname === "/circle-mark.png" ||
    pathname === "/brace-left.png" ||
    pathname === "/kpkt-logo.png" ||
    pathname === "/wichian-portrait.png" ||
    pathname === "/favicon.ico"
  ) {
    return true;
  }
  return false;
}

function getSecretForEdge(): string {
  const s = (process.env.SESSION_SECRET || "").trim();
  if (s) return s;
  if (process.env.NODE_ENV === "production") return "";
  return "dev-only-local-gpc-drafter-secret-do-not-use-in-prod";
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function verifyTokenEdge(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const secret = getSecretForEdge();
  if (!secret) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const [, payloadB64, suppliedSig] = parts;
  if (!payloadB64 || !suppliedSig) return false;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
    const expectedSig = toBase64Url(new Uint8Array(sigBuf));
    if (expectedSig.length !== suppliedSig.length) return false;
    let diff = 0;
    for (let i = 0; i < expectedSig.length; i += 1) {
      diff |= expectedSig.charCodeAt(i) ^ suppliedSig.charCodeAt(i);
    }
    if (diff !== 0) return false;

    const pad = payloadB64.length % 4 === 0 ? "" : "=".repeat(4 - (payloadB64.length % 4));
    const jsonStr = atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const parsed = JSON.parse(jsonStr) as { exp?: number };
    return Boolean(parsed.exp && parsed.exp > Math.floor(Date.now() / 1000));
  } catch {
    return false;
  }
}

export default async function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // Passwordless local desktop mode on officer PC (strictly disabled on Vercel)
  if (isLocalOfficerModeEdge()) {
    if (pathname === "/login") {
      const homeUrl = req.nextUrl.clone();
      homeUrl.pathname = "/";
      homeUrl.search = "";
      return NextResponse.redirect(homeUrl, 302);
    }
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    if (pathname === "/login") {
      if (req.nextUrl.searchParams.has("expired")) {
        const res = NextResponse.next();
        res.cookies.set(SESSION_COOKIE_NAME, "", {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 0,
        });
        return res;
      }
      const ok = await verifyTokenEdge(req.cookies.get(SESSION_COOKIE_NAME)?.value);
      if (ok) {
        const homeUrl = req.nextUrl.clone();
        homeUrl.pathname = "/";
        homeUrl.search = "";
        return NextResponse.redirect(homeUrl, 302);
      }
    }
    return NextResponse.next();
  }

  const valid = await verifyTokenEdge(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!valid) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบก่อนใช้งาน" }, { status: 401 });
    }
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    if (pathname !== "/") loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl, 302);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|pdfjs/|garuda\\.png|kpkt-logo\\.png|wichian-portrait\\.png|favicon\\.ico).*)"],
};
