import { NextRequest, NextResponse } from "next/server";
import {
  createSignedIntakeGateToken,
  INTAKE_GATE_COOKIE,
  INTAKE_GATE_MAX_AGE_SECONDS,
  isIntakeRequestAuthorized,
  verifySuppliedCredentials,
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
    const username = String(body?.username || "");
    const password = String(body?.password ?? body?.passcode ?? "");
    const { status } = await isIntakeRequestAuthorized(req);

    if (status.misconfiguredInProd) {
      return NextResponse.json(
        {
          error:
            "ระบบยังไม่ได้ตั้งค่ารหัสผู้ใช้บน Vercel กรุณาตั้งค่า DECISION_INTAKE_USERNAME / DECISION_INTAKE_PASSCODE (หรือ MVP_USERNAME / MVP_ACCESS_CODE) ใน Vercel Environment Variables",
        },
        { status: 503 },
      );
    }

    if (!status.requiresPasscode) {
      return NextResponse.json({ authorized: true, ...status });
    }

    if (!verifySuppliedCredentials(username, password)) {
      return NextResponse.json(
        { error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง" },
        { status: 401 },
      );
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
