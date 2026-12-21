import { NextRequest, NextResponse } from "next/server";
import { recordAudit } from "@/lib/db";
import { buildOfficialDecisionDocxBuffer } from "@/lib/docxExporter";
import { getActiveSession } from "@/lib/sessionServer";
import type { IntakeCase } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  try {
    const body = await req.json();
    const caseData = body?.caseData as IntakeCase | undefined;
    if (!caseData || !caseData.petitionerName) {
      return NextResponse.json({ error: "ข้อมูลสำนวนไม่ครบถ้วนสำหรับส่งออก Word" }, { status: 400 });
    }
    const { buffer, filename } = await buildOfficialDecisionDocxBuffer(caseData);
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "DOCX_EXPORT_STATELESS",
      targetId: caseData.id || "",
      detail: `ส่งออก Word ${filename}`,
    });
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
