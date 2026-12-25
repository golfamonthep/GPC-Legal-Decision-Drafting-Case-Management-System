import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest) {
  return NextResponse.json(
    {
      error: "ปิดการส่งออกรหัสเชื่อมต่อผ่านเว็บเพื่อความปลอดภัย (ตัวติดตั้งในเครื่องตั้งค่าอัตโนมัติแล้ว)",
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
