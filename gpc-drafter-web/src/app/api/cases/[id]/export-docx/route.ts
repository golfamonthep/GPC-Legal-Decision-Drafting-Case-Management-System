import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCaseById, mutateCase, recordAudit } from "@/lib/db";
import { buildOfficialDecisionDocxBuffer } from "@/lib/docxExporter";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await context.params;
  const caseData = await getCaseById(id);
  if (!caseData) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });

  try {
    const { buffer, filename, skippedPendingBlocks } = await buildOfficialDecisionDocxBuffer(caseData);
    const unverifiedNumbers = (caseData.documents || []).reduce(
      (sum, d) =>
        sum +
        (d.numericAudits || []).filter(
          (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
        ).length,
      0,
    );
    const actor = `${session.displayName} (${session.username})`;
    const exportEntry = {
      id: `exp_${crypto.randomBytes(5).toString("hex")}`,
      filename,
      blockCount: caseData.draftBlocks.filter((b) => !b.pendingConfirmation).length,
      unverifiedNumbers,
      exportedBy: actor,
      exportedAt: new Date().toISOString(),
    };

    // GPC-06: Append export history on the LATEST stored case inside lock without reverting concurrent edits!
    await mutateCase(
      id,
      (latest) => ({
        ...latest,
        exports: [exportEntry, ...(latest.exports || []).slice(0, 19)],
      }),
      { bumpVersion: false },
    );

    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "DOCX_EXPORT",
      targetId: caseData.id,
      detail: `ส่งออก Word ${filename} (${exportEntry.blockCount} บล็อก)`,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="decision_draft.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "X-Docx-Skipped-Pending": String(skippedPendingBlocks),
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
