import { NextRequest, NextResponse } from "next/server";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  isAuthConfigured,
  recordLoginFailure,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from "@/lib/auth";
import { authenticateUser, recordAudit } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "ผู้ดูแลระบบยังไม่ได้ตั้งค่า SESSION_SECRET บน Vercel (กรุณาตั้งค่า SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD ก่อนใช้งาน)",
      },
      { status: 503 },
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");
    const ip =
      req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip")?.trim() ||
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "local";
    const normUser = username.toLowerCase();
    const rateKey = `${ip}:${normUser}`;
    const accountRateKey = `acct:${normUser}`;

    const rateIp = checkLoginRateLimit(rateKey, 8);
    const rateAcct = checkLoginRateLimit(accountRateKey, 20);
    if (!rateIp.allowed || !rateAcct.allowed) {
      const waitSec = Math.max(rateIp.retryAfterSec, rateAcct.retryAfterSec);
      return NextResponse.json(
        {
          error: `ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารออีก ${Math.ceil(waitSec / 60)} นาทีแล้วลองใหม่`,
        },
        { status: 429 },
      );
    }

    const user = await authenticateUser(username, password);
    if (!user) {
      recordLoginFailure(rateKey);
      recordLoginFailure(accountRateKey);
      return NextResponse.json(
        { error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับการใช้งาน" },
        { status: 401 },
      );
    }

    clearLoginFailures(rateKey);
    clearLoginFailures(accountRateKey);
    const token = createSessionToken(user);
    await recordAudit({
      username: user.username,
      displayName: user.displayName,
      action: "LOGIN",
      detail: `เข้าสู่ระบบสำเร็จ (${user.role})`,
    });

    const res = NextResponse.json({ user });
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
