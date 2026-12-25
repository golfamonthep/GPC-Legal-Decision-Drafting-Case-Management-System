import assert from "node:assert/strict";
import test from "node:test";
import PizZip from "pizzip";
import { buildInitialFlowItems } from "./a4Pagination";
import { applyCaseAction, buildCaseBundle } from "./caseActions";
import { buildOfficialDecisionDocxBuffer } from "./docxExporter";
import { synthesizeGrievanceDecision } from "./grievanceSynthesizer";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "./types";

function makeSampleGrievanceCase(overrides: Partial<IntakeCase> = {}): IntakeCase {
  const now = new Date().toISOString();
  return {
    id: "case_synth_test_01",
    version: 1,
    title: "พล.ต.ต.หญิง ตัวอย่าง ทดสอบ",
    petitionerName: "พล.ต.ต.หญิง ตัวอย่าง ทดสอบ",
    petitionerPosition: "รอง ผบช.สตส.",
    blackNumber: "รท. 55/2569",
    redNumber: "",
    subject: "ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งระดับ ผบช. หน่วยงานตรวจสอบภายใน",
    decisionMonthText: "ธันวาคม",
    decisionYearBe: "๒๕๖๙",
    meetingNo: "๑๒/๒๕๖๙",
    meetingDateText: "๒๕ ธันวาคม ๒๕๖๙",
    respondents: [
      { index: 1, name: "ผู้บัญชาการตำรวจแห่งชาติ" },
      { index: 2, name: "คณะกรรมการข้าราชการตำรวจ (ก.ตร.)" },
    ],
    committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
    documents: [
      {
        id: "doc_complaint_1",
        slotType: "complaint",
        respondentIndex: 1,
        respondentName: "",
        representativeName: "",
        roundNo: 1,
        docDateText: "๑๐ กันยายน ๒๕๖๙",
        docDateSort: "2026-09-10",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "complaint.pdf",
        pageCount: 2,
        ocrEngine: "digital_pdf",
        avgConfidence: 99,
        trimBoilerplate: true,
        rawText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
        cleanedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
        editedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
        isInDraft: true,
        pages: [],
        numericAudits: [],
        uploadedBy: "tester",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "doc_response_1",
        slotType: "response_1",
        respondentIndex: 1,
        respondentName: "ผู้บัญชาการตำรวจแห่งชาติ",
        representativeName: "",
        roundNo: 1,
        docDateText: "๒๐ กันยายน ๒๕๖๙",
        docDateSort: "2026-09-20",
        docNumber: "ตช ๐๐๐๙.๒๓/๑๒๓๔",
        verbStyle: "โต้แย้ง",
        originalFilename: "response1.pdf",
        pageCount: 2,
        ocrEngine: "digital_pdf",
        avgConfidence: 99,
        trimBoilerplate: true,
        rawText:
          "คู่กรณีชี้แจงว่าได้ดำเนินการคัดเลือกตามมาตรา ๗๘ (๓) และเสนอ ก.ตร. ให้ความเห็นชอบแล้ว โดยเห็นว่าในหน่วยงานมีผู้มีคุณสมบัติครบถ้วนเพียงรายเดียว",
        cleanedText:
          "คู่กรณีชี้แจงว่าได้ดำเนินการคัดเลือกตามมาตรา ๗๘ (๓) และเสนอ ก.ตร. ให้ความเห็นชอบแล้ว โดยเห็นว่าในหน่วยงานมีผู้มีคุณสมบัติครบถ้วนเพียงรายเดียว",
        editedText:
          "คู่กรณีชี้แจงว่าได้ดำเนินการคัดเลือกตามมาตรา ๗๘ (๓) และเสนอ ก.ตร. ให้ความเห็นชอบแล้ว โดยเห็นว่าในหน่วยงานมีผู้มีคุณสมบัติครบถ้วนเพียงรายเดียว",
        isInDraft: true,
        pages: [],
        numericAudits: [],
        uploadedBy: "tester",
        createdAt: now,
        updatedAt: now,
      },
    ],
    draftBlocks: [
      {
        id: "blk_narrative_1",
        documentId: "doc_complaint_1",
        blockType: "doc_section",
        title: "คำร้องทุกข์",
        content: "ผู้ร้องทุกข์ยื่นคำร้องทุกข์สรุปความได้ว่าไม่ได้รับความเป็นธรรมในการแต่งตั้ง ผบช.สตส.",
        isLocked: false,
        updatedBy: "tester",
        createdAt: now,
        updatedAt: now,
      },
    ],
    exports: [],
    createdBy: "tester",
    updatedBy: "tester",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("0-Baht offline synthesizer matches DEEP-APPT-002, verifies 30-day clock, generates 5 real stages with 0 tone violations, and renders into A4 & Word without placeholders", async () => {
  const c = makeSampleGrievanceCase();
  const res = await synthesizeGrievanceDecision(c, {
    verdictDirection: "remedy",
    nearRetirement: true,
    mode: "rule_free",
    customGuidance: "เน้นการตรวจสอบเหตุผลและความจำเป็นในการขอยกเว้นคุณสมบัติตามมาตรา ๙๐",
    actorName: "ผู้ดูแลระบบ",
  });

  assert.equal(res.modeUsed, "rule_free");
  assert.equal(res.stages.length, 5);
  assert.equal(res.summary.admissibilityStatus, "pass");
  assert.equal(res.summary.dayDelta, 9);
  assert.equal(res.summary.toneWarningCount, 0);
  assert.ok(
    res.summary.matchedDoctrines.some((d) => d.code === "DEEP-APPT-002"),
    "Must detect DEEP-APPT-002 for internal audit / CGIA / Sec 90 waiver",
  );

  const verdictStage = res.stages.find((s) => s.blockType === "verdict");
  assert.ok(verdictStage?.content.includes("จึงวินิจฉัยให้คู่กรณี"));
  assert.ok(verdictStage?.content.includes("ใกล้เกษียณอายุราชการ"));

  // Apply synthesis blocks into IntakeCase via pure caseActions reducer
  const applied = applyCaseAction(
    c,
    {
      action: "apply_synthesis_blocks",
      stages: res.stages,
      mode: res.modeUsed,
      verdictDirection: "remedy",
      summary: res.summary,
    },
    "แอดมิน",
  );
  assert.equal(applied.extra.appliedCount, 5);

  // Verify A4 preview flow replaces placeholder verdictBox with real decision blocks
  const bundle = buildCaseBundle(applied.updated);
  assert.equal(bundle.preview.establishedFactsBlocks.length, 1);
  assert.equal(bundle.preview.decisionStageBlocks.length, 4);
  const flowItems = buildInitialFlowItems(bundle.preview);
  assert.equal(
    flowItems.some((item) => item.kind === "verdictBox"),
    false,
    "A4 flow must replace placeholder verdictBox when real decision blocks exist",
  );

  // Verify Word (.docx) export embeds real synthesized stages instead of placeholders
  const docx = await buildOfficialDecisionDocxBuffer(applied.updated);
  const zip = new PizZip(docx.buffer);
  const docXml = zip.file("word/document.xml")?.asText() || "";
  assert.ok(docXml.includes("จึงวินิจฉัยให้คู่กรณี"));
  assert.equal(docXml.includes("[เว้นไว้ให้นิติกร"), false, "Exported Word must not contain placeholder brackets");

  // Lock the verdict block and verify re-running apply_synthesis_blocks NEVER overwrites locked edits
  const lockedCase: IntakeCase = {
    ...applied.updated,
    draftBlocks: applied.updated.draftBlocks.map((b) =>
      b.blockType === "verdict" ? { ...b, isLocked: true, content: "จึงวินิจฉัยตามข้อความที่ท่านกรรมการแก้ไขเอง" } : b,
    ),
  };
  const reApplied = applyCaseAction(
    lockedCase,
    {
      action: "apply_synthesis_blocks",
      stages: res.stages,
      mode: "rule_free",
      verdictDirection: "dismiss",
    },
    "แอดมิน",
  );
  assert.equal(
    reApplied.updated.draftBlocks.find((b) => b.blockType === "verdict")?.content,
    "จึงวินิจฉัยตามข้อความที่ท่านกรรมการแก้ไขเอง",
  );
  assert.equal((reApplied.extra.skippedLocked as string[]).length, 1);
});

test("0-Baht synthesizer handles DEEP-APPT-003 (sub-general 33%/67%), dismiss flag, and inadmissible (>30 days) flag", async () => {
  const lateSubGenCase = makeSampleGrievanceCase({
    petitionerName: "พ.ต.ท. ทดสอบ ระดับสารวัตร",
    petitionerPosition: "สว.สส.",
    subject: "ร้องทุกข์แต่งตั้งระดับ รอง ผบก. ลงมาถึง สว. สัดส่วนอาวุโส ๓๓%",
    documents: [
      {
        ...makeSampleGrievanceCase().documents[0],
        docDateText: "๑๕ พฤศจิกายน ๒๕๖๙",
        docDateSort: "2026-11-15",
        editedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ ตุลาคม ๒๕๖๙ เกี่ยวกับการแต่งตั้ง สว. และ ผกก. ตามหนังสือ ว ๒๔๕๖ สัดส่วนอาวุโสร้อยละ ๓๓ และมาตรา ๘๐",
      },
    ],
  });

  const lateRes = await synthesizeGrievanceDecision(lateSubGenCase, {
    verdictDirection: "inadmissible",
    mode: "rule_free",
  });
  assert.equal(lateRes.summary.admissibilityStatus, "fail_late");
  assert.equal(lateRes.summary.dayDelta, 45);
  assert.ok(lateRes.summary.matchedDoctrines.some((d) => d.code === "DEEP-APPT-003"));
  assert.ok(lateRes.stages.find((s) => s.blockType === "verdict")?.content.includes("ไม่รับคำร้องทุกข์"));

  const dismissRes = await synthesizeGrievanceDecision(lateSubGenCase, {
    verdictDirection: "dismiss",
    mode: "rule_free",
  });
  assert.ok(dismissRes.stages.find((s) => s.blockType === "verdict")?.content.includes("ให้ยกคำร้องทุกข์"));
  assert.equal(dismissRes.summary.toneWarningCount, 0);
});

test("Optional Gemini Free Tier mode masks PII before HTTP call, restores real Thai names locally, and never uses paid OpenAI key", async () => {
  const c = makeSampleGrievanceCase();
  let capturedBody = "";
  let capturedUrl = "";

  const mockFetch: typeof fetch = (async (url, init) => {
    capturedUrl = String(url);
    capturedBody = String(init?.body || "");
    const payload = JSON.parse(capturedBody);
    const userPrompt = String(payload.messages?.[1]?.content || "");
    const parsedMasked = JSON.parse(userPrompt) as { petitioner_name: string; black_number: string };
    // Ensure petitioner name & black number were masked before leaving server
    assert.equal(userPrompt.includes("พล.ต.ต.หญิง ตัวอย่าง ทดสอบ"), false, "Petitioner PII must be masked");
    assert.equal(userPrompt.includes("รท. 55/2569"), false, "Black number must be masked");
    assert.match(parsedMasked.petitioner_name, /^\[\[PERSON_\d+\]\]$/);
    assert.match(parsedMasked.black_number, /^\[\[CASE_\d+\]\]$/);

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                stages: [
                  {
                    blockType: "verdict",
                    content: `จึงวินิจฉัยให้ดำเนินการเยียวยาแก่ ${parsedMasked.petitioner_name} ในคดี ${parsedMasked.black_number} ตามระบบคุณธรรม`,
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const res = await synthesizeGrievanceDecision(c, {
    verdictDirection: "remedy",
    targetStages: ["verdict"],
    mode: "gemini_free",
    geminiApiKey: "fake-free-gemini-key",
    fetchImpl: mockFetch,
  });

  assert.equal(res.modeUsed, "gemini_free");
  assert.ok(capturedUrl.includes("generativelanguage.googleapis.com"), "Must call free Google Gemini endpoint");
  const verdict = res.stages[0]?.content || "";
  assert.ok(verdict.includes("พล.ต.ต.หญิง ตัวอย่าง ทดสอบ"), "Must restore real Thai petitioner name locally");
  assert.ok(verdict.includes("รท. ๕๕/๒๕๖๙"), "Must restore black number in Thai digits");
});
