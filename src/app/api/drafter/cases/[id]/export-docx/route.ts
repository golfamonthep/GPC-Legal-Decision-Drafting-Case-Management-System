import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCaseById, mutateCase, recordAudit } from "@/lib/drafter/db";
import { buildOfficialDecisionDocxBuffer, ExportBlockedError } from "@/lib/drafter/docxExporter";
import { getActiveDrafterSession } from "@/lib/drafter/sessionServer";
import type { ExportMode } from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveDrafterSession(req);
  const { id } = await context.params;
  const caseData = await getCaseById(id);
  if (!caseData) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });

  const modeParam = req.nextUrl.searchParams.get("mode");
  const exportMode: ExportMode = modeParam === "signing_ready" ? "signing_ready" : "working_draft";
  const includeDraftStatusBanner = req.nextUrl.searchParams.get("banner") === "1";

  try {
    const { buffer, filename, skippedPendingBlocks, warnings } =
      await buildOfficialDecisionDocxBuffer(caseData, {
        exportMode,
        includeDraftStatusBanner,
      });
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
      exportMode,
      blockCount: caseData.draftBlocks.filter((b) => !b.pendingConfirmation).length,
      unverifiedNumbers,
      exportedBy: actor,
      exportedAt: new Date().toISOString(),
    };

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
      action: exportMode === "signing_ready" ? "DOCX_EXPORT_SIGNING" : "DOCX_EXPORT",
      targetId: caseData.id,
      detail: `ส่งออก Word (${exportMode}) ${filename} (${exportEntry.blockCount} บล็อก)`,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="decision_draft.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "X-Docx-Export-Mode": exportMode,
        "X-Docx-Skipped-Pending": String(skippedPendingBlocks),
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
