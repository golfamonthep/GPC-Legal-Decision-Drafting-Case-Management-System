import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import prisma from "@/lib/db";
import {
  CloudDbOfflineError,
  getCaseById,
  listCases,
  PrimaryDatabaseError,
  recordAudit,
  saveCase,
  StoreCorruptError,
} from "@/lib/drafter/db";
import { toThaiDigits } from "@/lib/drafter/proofreader";
import {
  DEFAULT_COMMITTEE_MEMBERS,
  type DecisionCaseKind,
  type DraftBlock,
  type IntakeCase,
  type IntakeDocument,
} from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString("hex")}`;
}

/**
 * POST /api/drafter/from-analysis
 * 1-Click 0-Baht Bridge from `/analysis` to `/drafter`:
 * Transfers structured person, claim, response, verbatim statutory analysis, and draft sections
 * into a linked `/drafter` IntakeCase ready for side-by-side review, A4 print preview, and official Word (.docx).
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "USE_ANALYSIS")) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์ใช้งานส่วนวิเคราะห์ก่อนส่งต่อไปยังระบบร่างคำวินิจฉัย" },
      { status: 401 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      analysisJobId?: string;
      sections?: Record<string, string>;
    };
    const analysisJobId = String(body.analysisJobId || "").trim();
    if (!analysisJobId) {
      return NextResponse.json({ error: "ไม่พบรหัสงานวิเคราะห์ (analysisJobId)" }, { status: 400 });
    }

    const row = await prisma.analysisWorkspace.findUnique({
      where: { id: analysisJobId },
    });
    if (!row) {
      return NextResponse.json({ error: "ไม่พบงานวิเคราะห์ที่ระบุ" }, { status: 404 });
    }
    if (row.ownerKey && row.ownerKey !== user.id && user.role !== "ADMIN") {
      return NextResponse.json({ error: "ไม่มีสิทธิ์เข้าถึงงานวิเคราะห์นี้" }, { status: 403 });
    }

    const contents = (row.contents || {}) as {
      data?: Record<string, unknown>;
      revisions?: Array<{ data?: { sections?: Record<string, string> } }>;
      runs?: Array<{ data?: { auto_draft_sections?: Record<string, string>; is_discipline_appeal?: boolean; tier?: string } }>;
    };
    const jobData = contents.data || {};
    const latestRun = contents.runs?.[0]?.data;
    const rawSections =
      body.sections ||
      contents.revisions?.[0]?.data?.sections ||
      latestRun?.auto_draft_sections ||
      {};

    const isAppeal =
      Boolean(latestRun?.is_discipline_appeal) ||
      latestRun?.tier === "discipline_appeal" ||
      String(jobData.analysis_tier || "") === "discipline_appeal";
    const caseKind: DecisionCaseKind = isAppeal ? "appeal" : "grievance";

    const petitionerName = [String(jobData.rank_position || ""), String(jobData.subject_name || "")]
      .filter(Boolean)
      .join(" ")
      .trim() || String(jobData.title || "ไม่ระบุชื่อผู้ร้องทุกข์");
    const blackNumber = String(jobData.external_case_ref || "").trim();
    const subject = String(jobData.title || "วิเคราะห์คำร้องทุกข์/อุทธรณ์ ก.พ.ค.ตร.").trim();
    const respondentName =
      String(jobData.unit_name || "").trim() || "ผู้บัญชาการตำรวจแห่งชาติ";
    const claimText = String(jobData.claim || rawSections["คำร้องและคำขอ"] || "").trim();
    const responseText = String(jobData.response || rawSections["คำชี้แจง"] || "").trim();
    const factsText = String(rawSections["ข้อเท็จจริงและหลักฐาน"] || "").trim();
    const lawAndAnalysis = [
      String(rawSections["ประเด็นที่พิจารณา"] || "").trim(),
      String(rawSections["กฎหมายและหลักเกณฑ์"] || "").trim(),
      String(rawSections["การวิเคราะห์"] || "").trim(),
    ]
      .filter(Boolean)
      .join("\n\n");

    const actor = user.name || user.email || "ผู้ใช้งานระบบวิเคราะห์";
    const now = new Date().toISOString();

    // Reuse existing Drafter case if already linked to this analysisJobId
    const listed = await listCases();
    const existingSummary = listed.cases.find((c) => c.analysisJobId === analysisJobId);
    if (existingSummary) {
      const existing = await getCaseById(existingSummary.id);
      if (existing) {
        return NextResponse.json({
          ok: true,
          reused: true,
          caseId: existing.id,
          url: `/drafter?openCase=${encodeURIComponent(existing.id)}`,
        });
      }
    }

    const docs: IntakeDocument[] = [];
    const draftBlocks: DraftBlock[] = [];

    if (claimText) {
      const docId = makeId("doc");
      docs.push({
        id: docId,
        slotType: "complaint",
        respondentIndex: 1,
        respondentName: "",
        representativeName: "",
        roundNo: 1,
        docDateText: "",
        docDateSort: "",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "จากส่วนวิเคราะห์_คำร้อง.txt",
        pageCount: 1,
        ocrEngine: "analysis_transfer",
        avgConfidence: 1,
        trimBoilerplate: false,
        rawText: claimText,
        cleanedText: claimText,
        editedText: claimText,
        isInDraft: true,
        pages: [],
        numericAudits: [],
        uploadedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
      draftBlocks.push({
        id: makeId("blk"),
        documentId: docId,
        blockType: "doc_section",
        title: isAppeal ? "อุทธรณ์และคำขอ" : "คำร้องทุกข์และคำขอ",
        content: toThaiDigits(claimText),
        isLocked: false,
        reviewStatus: "unreviewed",
        provenance: [
          {
            tool: "rule_engine_offline",
            purpose: "นำเข้าจากส่วนวิเคราะห์ ๐ บาท (/analysis)",
            aiCallStatus: "not_applicable",
            adoptedScope: "นำเข้าฉบับร่างรอตรวจทาน",
            adoptedBy: actor,
            adoptedAt: now,
          },
        ],
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (responseText) {
      const docId = makeId("doc");
      docs.push({
        id: docId,
        slotType: "response_1",
        respondentIndex: 1,
        respondentName,
        representativeName: "",
        roundNo: 1,
        docDateText: "",
        docDateSort: "",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "จากส่วนวิเคราะห์_คำชี้แจง.txt",
        pageCount: 1,
        ocrEngine: "analysis_transfer",
        avgConfidence: 1,
        trimBoilerplate: false,
        rawText: responseText,
        cleanedText: responseText,
        editedText: responseText,
        isInDraft: true,
        pages: [],
        numericAudits: [],
        uploadedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
      draftBlocks.push({
        id: makeId("blk"),
        documentId: docId,
        blockType: "doc_section",
        title: isAppeal ? "คำแก้อุทธรณ์" : "คำแก้คำร้องทุกข์",
        content: toThaiDigits(responseText),
        isLocked: false,
        reviewStatus: "unreviewed",
        provenance: [
          {
            tool: "rule_engine_offline",
            purpose: "นำเข้าจากส่วนวิเคราะห์ ๐ บาท (/analysis)",
            aiCallStatus: "not_applicable",
            adoptedScope: "นำเข้าฉบับร่างรอตรวจทาน",
            adoptedBy: actor,
            adoptedAt: now,
          },
        ],
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (factsText) {
      draftBlocks.push({
        id: makeId("blk"),
        documentId: null,
        blockType: "established_facts",
        title: "ข้อเท็จจริงรับฟังได้ว่า",
        content: toThaiDigits(factsText),
        isLocked: false,
        reviewStatus: "unreviewed",
        provenance: [
          {
            tool: "rule_engine_offline",
            purpose: "นำเข้าข้อเท็จจริงจากส่วนวิเคราะห์ ๐ บาท (/analysis)",
            aiCallStatus: "not_applicable",
            adoptedScope: "นำเข้าฉบับร่างรอตรวจทาน",
            adoptedBy: actor,
            adoptedAt: now,
          },
        ],
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (lawAndAnalysis) {
      draftBlocks.push({
        id: makeId("blk"),
        documentId: null,
        blockType: "merit_discretion",
        title: "ประเด็นที่ ๒ การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม",
        content: toThaiDigits(lawAndAnalysis),
        isLocked: false,
        reviewStatus: "unreviewed",
        provenance: [
          {
            tool: "rule_engine_offline",
            purpose: "นำเข้าหลักกฎหมายและการวิเคราะห์จากส่วนวิเคราะห์ ๐ บาท (/analysis)",
            aiCallStatus: "not_applicable",
            adoptedScope: "นำเข้าฉบับร่างรอตรวจทาน",
            adoptedBy: actor,
            adoptedAt: now,
          },
        ],
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
      });
    }

    const thaiYear = toThaiDigits(String(new Date().getFullYear() + 543));
    const newCase: IntakeCase = {
      id: makeId("case"),
      version: 0,
      caseKind,
      title: petitionerName,
      petitionerName,
      petitionerPosition: String(jobData.rank_position || "").trim(),
      blackNumber,
      redNumber: "",
      subject,
      decisionMonthText: "",
      decisionYearBe: thaiYear,
      meetingNo: "",
      meetingDateText: "",
      respondents: [{ index: 1, name: respondentName }],
      committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
      documents: docs,
      draftBlocks,
      exports: [],
      masterCaseId: row.caseId || undefined,
      analysisJobId: row.id,
      createdBy: actor,
      updatedBy: actor,
      syncSource: "portal",
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveCase(newCase);
    await recordAudit({
      username: user.email || user.id || "user",
      displayName: actor,
      action: "ANALYSIS_TO_DRAFTER_TRANSFER",
      targetId: saved.id,
      detail: `ส่งงานวิเคราะห์ ${analysisJobId} เข้าหน้าจัดทำร่าง Word (${saved.draftBlocks.length} บล็อก)`,
    });

    return NextResponse.json({
      ok: true,
      reused: false,
      caseId: saved.id,
      url: `/drafter?openCase=${encodeURIComponent(saved.id)}`,
    });
  } catch (err) {
    if (err instanceof PrimaryDatabaseError || err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ส่งต่อไปหน้าจัดทำร่าง Word ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
