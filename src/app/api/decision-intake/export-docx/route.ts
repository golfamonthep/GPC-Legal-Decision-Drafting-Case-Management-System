import { NextRequest, NextResponse } from "next/server";
import { isIntakeRequestAuthorized } from "@/lib/decision-intake/accessGate";
import { buildOfficialDecisionDocxBuffer } from "@/lib/decision-intake/docxExporter";
import type { IntakeCase } from "@/lib/decision-intake/types";

export const dynamic = "force-dynamic";

/**
 * Stateless DOCX generator: allows exporting an official 18pt ก.พ.ค.ตร. Word document
 * directly from browser-cached case data even when cloud PostgreSQL is offline (503).
 */
export async function POST(req: NextRequest) {
  const auth = await isIntakeRequestAuthorized(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: "กรุณากรอกรหัสเข้าใช้งานก่อน" }, { status: 401 });
  }
  try {
    const body = await req.json();
    const caseData = body?.caseData as IntakeCase | undefined;
    if (!caseData || !caseData.petitionerName) {
      return NextResponse.json({ error: "ข้อมูลสำนวนไม่ครบถ้วนสำหรับส่งออก Word" }, { status: 400 });
    }
    const { buffer, filename } = await buildOfficialDecisionDocxBuffer(caseData);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="decision_draft.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ส่งออกไฟล์ Word ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
