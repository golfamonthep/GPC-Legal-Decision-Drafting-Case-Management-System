import { NextRequest, NextResponse } from "next/server";
import { recordAudit } from "@/lib/drafter/db";
import { buildOfficialDecisionDocxBuffer, ExportBlockedError } from "@/lib/drafter/docxExporter";
import { getActiveDrafterSession } from "@/lib/drafter/sessionServer";
import type { ExportMode, IntakeCase } from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getActiveDrafterSession(req);
  try {
    const body = await req.json();
    const caseData = body?.caseData as IntakeCase | undefined;
    const exportMode: ExportMode =
      body?.exportMode === "signing_ready" ? "signing_ready" : "working_draft";
    const includeDraftStatusBanner = Boolean(body?.includeDraftStatusBanner);

    if (!caseData || !caseData.petitionerName) {
      return NextResponse.json({ error: "ข้อมูลสำนวนไม่ครบถ้วนสำหรับส่งออก Word" }, { status: 400 });
    }
    const { buffer, filename, warnings } = await buildOfficialDecisionDocxBuffer(caseData, {
      exportMode,
      includeDraftStatusBanner,
    });
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: exportMode === "signing_ready" ? "DOCX_EXPORT_SIGNING_STATELESS" : "DOCX_EXPORT_STATELESS",
      targetId: caseData.id || "",
      detail: `ส่งออก Word (${exportMode}) ${filename}`,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="decision_draft.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "X-Docx-Export-Mode": exportMode,
        "X-Docx-Warning-Count": String(warnings.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof ExportBlockedError) {
      return NextResponse.json(
        { error: err.message, code: err.code, blockers: err.blockers },
        { status: 422 },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ส่งออกไฟล์ Word ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
