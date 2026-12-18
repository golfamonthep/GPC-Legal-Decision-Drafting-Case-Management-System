import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isIntakeRequestAuthorized } from "@/lib/decision-intake/accessGate";
import { buildOfficialDecisionDocxBuffer } from "@/lib/decision-intake/docxExporter";
import { getIntakeCase, saveIntakeCase } from "@/lib/decision-intake/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await isIntakeRequestAuthorized(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: "กรุณากรอกรหัสเข้าใช้งานก่อน" }, { status: 401 });
  }
  const { id } = await context.params;
  const caseData = await getIntakeCase(id);
  if (!caseData) {
    return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
  }

  try {
    const { buffer, filename } = await buildOfficialDecisionDocxBuffer(caseData);
    const unverifiedNumbers = (caseData.documents || []).reduce(
      (sum, d) =>
        sum +
        (d.numericAudits || []).filter(
          (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
        ).length,
      0,
    );
    await saveIntakeCase({
      ...caseData,
      exports: [
        {
          id: `exp_${crypto.randomBytes(5).toString("hex")}`,
          filename,
          blockCount: caseData.draftBlocks.length,
          unverifiedNumbers,
          exportedAt: new Date().toISOString(),
        },
        ...(caseData.exports || []).slice(0, 19),
      ],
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
