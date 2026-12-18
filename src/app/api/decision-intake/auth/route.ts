import { NextRequest, NextResponse } from "next/server";
import {
  createSignedIntakeGateToken,
  INTAKE_GATE_COOKIE,
  INTAKE_GATE_MAX_AGE_SECONDS,
  isIntakeRequestAuthorized,
  verifySuppliedPasscode,
} from "@/lib/decision-intake/accessGate";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { authorized, status } = await isIntakeRequestAuthorized(req);
  return NextResponse.json({
    authorized,
    ...status,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const passcode = String(body?.passcode || "");
    const { status } = await isIntakeRequestAuthorized(req);

    if (status.misconfiguredInProd) {
      return NextResponse.json(
        {
          error:
            "ระบบยังไม่ได้ตั้งค่ารหัสผ่านบน Vercel กรุณาตั้งค่า DECISION_INTAKE_PASSCODE (และ DECISION_INTAKE_SECRET) ใน Vercel Environment Variables",
        },
        { status: 503 },
      );
    }

    if (!status.requiresPasscode) {
      return NextResponse.json({ authorized: true, ...status });
    }

    if (!verifySuppliedPasscode(passcode)) {
      return NextResponse.json({ error: "รหัสเข้าใช้งานไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง" }, { status: 401 });
    }

    const token = createSignedIntakeGateToken();
    const res = NextResponse.json({ authorized: true, ...status });
    res.cookies.set({
      name: INTAKE_GATE_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: INTAKE_GATE_MAX_AGE_SECONDS,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ตรวจสอบรหัสผ่านไม่สำเร็จ" },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authorized: false, locked: true });
  res.cookies.set({
    name: INTAKE_GATE_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
