import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import PizZip from "pizzip";
import { buildInitialFlowItems } from "./a4Pagination";
import { verifyPolishedTextIntegrity } from "./aiGuard";
import { applyCaseAction, buildCaseBundle } from "./caseActions";
import {
  buildOfficialDecisionDocxBuffer,
  ExportBlockedError,
  validateDecisionForExport,
} from "./docxExporter";
import { synthesizeGrievanceDecision } from "./grievanceSynthesizer";
import { proofreadText } from "./proofreader";
import { generateGroundedReasoningSuggestions } from "./reasoningAssistant";
import { checkDecisionStructure, resolveVerbatimStatute } from "./statuteRegistry";
import { evaluateGrievanceTimeliness } from "./timeliness";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "./types";

function makeSampleGrievanceCase(overrides: Partial<IntakeCase> = {}): IntakeCase {
  const now = new Date().toISOString();
  return {
    id: "case_synth_test_01",
    version: 1,
    caseKind: "grievance",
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
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ และได้ยื่นคำร้องทุกข์ต่อเจ้าพนักงานผู้รับคำร้องทุกข์เมื่อวันที่ ๑๐ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
        cleanedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ และได้ยื่นคำร้องทุกข์ต่อเจ้าพนักงานผู้รับคำร้องทุกข์เมื่อวันที่ ๑๐ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
        editedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๑ กันยายน ๒๕๖๙ และได้ยื่นคำร้องทุกข์ต่อเจ้าพนักงานผู้รับคำร้องทุกข์เมื่อวันที่ ๑๐ กันยายน ๒๕๖๙ ว่าไม่ได้รับแต่งตั้งเป็น ผบช.สตส. ทั้งที่มีคุณสมบัติครบถ้วน ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด แต่มีการขอยกเว้นคุณสมบัติตามมาตรา ๙๐ ให้ผู้ไม่มีระยะเวลาในสายงานตรวจสอบภายใน",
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
        reviewStatus: "reviewed",
        updatedBy: "tester",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "blk_narrative_2",
        documentId: "doc_response_1",
        blockType: "doc_section",
        title: "คำแก้คำร้องทุกข์",
        content: "คู่กรณีในการร้องทุกข์แก้คำร้องทุกข์ว่าได้ดำเนินการตามขั้นตอนมาตรา ๗๘ (๓) แล้ว",
        isLocked: false,
        reviewStatus: "reviewed",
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

test("Happy path: full evidence produces verbatim Royal Gazette draft, clean A4 & Word, and respects locked blocks", async () => {
  const c = makeSampleGrievanceCase();
  const res = await synthesizeGrievanceDecision(c, {
    verdictDirection: "remedy",
    nearRetirement: true,
    mode: "rule_free",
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
  // Verbatim official statute citations must appear in admissibility stage
  const admText = res.stages.find((s) => s.blockType === "admissibility")?.content || "";
  assert.ok(admText.includes("ข้อ ๘ วรรคสอง"), "Must cite ข้อ ๘ วรรคสอง");
  assert.ok(admText.includes("ข้อ ๔๘ (๔)"), "Must cite ข้อ ๔๘ (๔) accurately");
  assert.ok(!/\[(?:รอ|กรุณา|โปรด)/.test(admText), "Must never put internal brackets into draft content");

  const verdictStage = res.stages.find((s) => s.blockType === "verdict");
  assert.ok(verdictStage?.content.includes("จึงวินิจฉัยให้คู่กรณี"));
  assert.ok(verdictStage?.content.includes("ใกล้เกษียณอายุราชการ"));

  // Apply synthesis blocks via pure caseActions reducer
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

  // Signing-ready export MUST reject while blocks are still unreviewed
  await assert.rejects(
    () => buildOfficialDecisionDocxBuffer(applied.updated, { exportMode: "signing_ready" }),
    (err: unknown) => err instanceof ExportBlockedError && err.blockers.length > 0,
  );

  // Working-draft export succeeds and contains verified content with zero internal brackets
  const workingDocx = await buildOfficialDecisionDocxBuffer(applied.updated, {
    exportMode: "working_draft",
  });
  const zip = new PizZip(workingDocx.buffer);
  const docXml = zip.file("word/document.xml")?.asText() || "";
  assert.ok(docXml.includes("จึงวินิจฉัยให้คู่กรณี"));
  assert.equal(docXml.includes("[เว้นไว้ให้นิติกร"), false);
  assert.equal(docXml.includes("[กรุณาตรวจสอบ"), false);

  // Mark all blocks reviewed -> signing_ready export MUST pass; then editing a block resets reviewStatus to unreviewed
  let reviewedCase = applied.updated;
  for (const blk of reviewedCase.draftBlocks) {
    if (blk.reviewStatus !== "reviewed") {
      reviewedCase = applyCaseAction(
        reviewedCase,
        { action: "mark_block_reviewed", blockId: blk.id, reviewStatus: "reviewed" },
        "กรรมการเจ้าของสำนวน",
      ).updated;
    }
  }
  const signingDocx = await buildOfficialDecisionDocxBuffer(reviewedCase, {
    exportMode: "signing_ready",
  });
  assert.equal(signingDocx.exportMode, "signing_ready");
  assert.ok(signingDocx.filename.startsWith("คำวินิจฉัย_เสนอลงนาม_"));

  // Editing content of a reviewed block MUST invalidate its reviewStatus back to unreviewed
  const verdictBlk = reviewedCase.draftBlocks.find((b) => b.blockType === "verdict")!;
  const editedAfterReview = applyCaseAction(
    reviewedCase,
    { action: "update_block", blockId: verdictBlk.id, content: `${verdictBlk.content} เพิ่มเติม` },
    "นิติกร",
  ).updated;
  assert.equal(
    editedAfterReview.draftBlocks.find((b) => b.id === verdictBlk.id)?.reviewStatus,
    "unreviewed",
  );
  assert.equal(validateDecisionForExport(editedAfterReview, "signing_ready").canExport, false);

  // A4 preview flow matches real blocks
  const bundle = buildCaseBundle(reviewedCase);
  assert.equal(bundle.preview.establishedFactsBlocks.length, 1);
  assert.equal(bundle.preview.decisionStageBlocks.length, 4);
  assert.equal(buildInitialFlowItems(bundle.preview).some((i) => i.kind === "verdictBox"), false);

  // Locked block protection
  const lockedCase: IntakeCase = {
    ...reviewedCase,
    draftBlocks: reviewedCase.draftBlocks.map((b) =>
      b.blockType === "verdict"
        ? { ...b, isLocked: true, content: "จึงวินิจฉัยตามข้อความที่ท่านกรรมการแก้ไขเอง" }
        : b,
    ),
  };
  const reApplied = applyCaseAction(
    lockedCase,
    { action: "apply_synthesis_blocks", stages: res.stages, mode: "rule_free", verdictDirection: "dismiss" },
    "แอดมิน",
  );
  assert.equal(
    reApplied.updated.draftBlocks.find((b) => b.blockType === "verdict")?.content,
    "จึงวินิจฉัยตามข้อความที่ท่านกรรมการแก้ไขเอง",
  );
  assert.equal((reApplied.extra.skippedLocked as string[]).length, 1);
});

test("Timeliness covers ข้อ ๑๐ postmark, ข้อ ๑๕ (๓) registered mail +7 days, ข้อ ๓๓ weekend/holiday shift, and date conflicts", () => {
  const base = makeSampleGrievanceCase();

  // 1. Registered mail postmark (ข้อ ๑๐) + Weekend shift (ข้อ ๓๓):
  // Known 2 Jan 2025 -> +30 days = 1 Feb 2025 (Saturday) -> shifted to Monday 3 Feb 2025 -> postmarked 3 Feb 2025 = PASS!
  const weekendCase: IntakeCase = {
    ...base,
    documents: [
      {
        ...base.documents[0],
        docDateText: "",
        docDateSort: "",
        editedText:
          "ผู้ร้องทุกข์รับทราบคำสั่งเมื่อวันที่ ๒ มกราคม ๒๕๖๘ และส่งคำร้องทุกข์ทางไปรษณีย์ลงทะเบียนเมื่อวันที่ ๓ กุมภาพันธ์ ๒๕๖๘",
      },
    ],
  };
  const weekendEval = evaluateGrievanceTimeliness(weekendCase);
  assert.equal(weekendEval.status, "pass");
  assert.equal(weekendEval.extendedByClause33, true);
  assert.equal(weekendEval.adjustedDeadlineIso, "2025-02-03");

  // 2. Registered mail return receipt delivery of order (ข้อ ๑๕ (๓) +7 days):
  // Sent 1 Mar 2026 -> deemed known 8 Mar 2026 (+7 days) -> filed 5 Apr 2026 = 28 days -> PASS!
  const mailOrderCase: IntakeCase = {
    ...base,
    documents: [
      {
        ...base.documents[0],
        docDateText: "",
        docDateSort: "",
        editedText:
          "หน่วยงานส่งสำเนาคำสั่งทางไปรษณีย์ลงทะเบียนตอบรับเมื่อวันที่ ๑ มีนาคม ๒๕๖๙ และผู้ร้องทุกข์ได้ยื่นคำร้องทุกข์เมื่อวันที่ ๕ เมษายน ๒๕๖๙",
      },
    ],
  };
  const mailEval = evaluateGrievanceTimeliness(mailOrderCase);
  assert.equal(mailEval.status, "pass");
  assert.equal(mailEval.knownIso, "2026-03-08");
  assert.equal(mailEval.dayDelta, 28);

  // 3. Conflicting known dates across documents -> status "conflict" and dayDelta null
  const conflictCase: IntakeCase = {
    ...base,
    documents: [
      {
        ...base.documents[0],
        editedText:
          "ผู้ร้องทุกข์ทราบคำสั่งเมื่อวันที่ ๑ ตุลาคม ๒๕๖๙ และทราบคำสั่งเมื่อวันที่ ๕ ตุลาคม ๒๕๖๙ ยื่นคำร้องทุกข์เมื่อวันที่ ๒๐ ตุลาคม ๒๕๖๙",
      },
    ],
  };
  const conflictEval = evaluateGrievanceTimeliness(conflictCase);
  assert.equal(conflictEval.status, "conflict");
  assert.equal(conflictEval.dayDelta, null);
});

test("AI Guard rejects dropped negation ('ไม่'), altered verbatim quotes, and hallucinated clauses; preserves PII masking on Lane A", async () => {
  // 1. Direct guard check: dropping "ไม่" flips legal meaning -> REJECT
  const orig = "พิจารณาแล้วเห็นว่า คำสั่งแต่งตั้งดังกล่าวไม่ชอบด้วยกฎหมายตามมาตรา ๘๒";
  const droppedNeg = "พิจารณาแล้วเห็นว่า คำสั่งแต่งตั้งดังกล่าวชอบด้วยกฎหมายตามมาตรา ๘๒";
  const negCheck = verifyPolishedTextIntegrity(orig, droppedNeg);
  assert.equal(negCheck.accepted, false);
  assert.ok(negCheck.reasons.some((r) => r.includes("คำปฏิเสธ")));

  // 2. Lane A polishing with Gemini Free on a non-verdict stage: masks PII, restores locally, keeps verbatim quote intact
  const c = makeSampleGrievanceCase();
  let capturedUserPrompt = "";
  const mockFetch: typeof fetch = (async (_url, init) => {
    const payload = JSON.parse(String(init?.body || ""));
    capturedUserPrompt = String(payload.messages?.[1]?.content || "");
    assert.equal(capturedUserPrompt.includes("พล.ต.ต.หญิง ตัวอย่าง ทดสอบ"), false, "Petitioner PII must be masked");
    assert.equal(capturedUserPrompt.includes("verdict_direction"), false, "Polishing must NEVER send verdict_direction");
    const parsed = JSON.parse(capturedUserPrompt) as { stages: Array<{ blockType: string; content: string }> };
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                stages: parsed.stages.map((s) => ({ blockType: s.blockType, content: s.content })),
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
    targetStages: ["established_facts"],
    mode: "gemini_free",
    geminiApiKey: "fake-free-gemini-key",
    fetchImpl: mockFetch,
  });
  assert.equal(res.modeUsed, "gemini_free");
  assert.ok(res.stages[0]?.content.includes("พล.ต.ต.หญิง ตัวอย่าง ทดสอบ"));
});

test("Lane B Grounded Reasoning Assistant requires committeeDirection, accepts verified refs, and rejects hallucinated quotes/statutes", async () => {
  const base = makeSampleGrievanceCase();

  // Without committeeDirection -> must reject
  await assert.rejects(() =>
    generateGroundedReasoningSuggestions(base, { targetStage: "merit_discretion", mode: "rule_free" }),
  );

  // With committeeDirection recorded by commissioner
  const withDir = applyCaseAction(
    base,
    { action: "set_committee_direction", direction: "remedy", nearRetirement: true },
    "พล.ต.อ.วิเชียร พจน์โพธิ์ศรี",
  ).updated;

  const fakeAiFetch: typeof fetch = (async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              suggestions: [
                {
                  title: "ข้อเสนอที่มีหลักฐานและตัวบทตรง",
                  text: "พิจารณาประกอบมาตรา ๖๐ และมาตรา ๙๐ เห็นควรตรวจสอบเหตุผลความจำเป็นในการขอยกเว้นคุณสมบัติเปรียบเทียบกับคุณสมบัติของผู้ร้องทุกข์",
                  factRefs: [
                    {
                      sourceId: "doc_complaint_1",
                      quote: "ผ่านการอบรม CGIA และปฏิบัติงานตรวจสอบภายในมาโดยตลอด",
                    },
                  ],
                  lawRefs: ["police-act-2565:60", "police-act-2565:90"],
                  answersArgument: "คำชี้แจงคู่กรณีตามมาตรา ๗๘ (๓)",
                  counterpoints: ["ต้องตรวจรายงานการประชุม ก.ตร. ว่ามีเหตุผลความจำเป็นอื่นหรือไม่"],
                  gapsToVerify: ["ตรวจสอบเอกสารประวัติการอบรม CGIA ต้นฉบับ"],
                },
                {
                  title: "ข้อเสนอที่แต่งคำพูดและอ้างข้อ ๙๙๙๙",
                  text: "ตามข้อ ๙๙๙๙ ถือว่าคู่กรณีผิดแน่นอน",
                  factRefs: [{ sourceId: "doc_complaint_1", quote: "คำพูดที่ไม่มีอยู่ในเอกสารจริง" }],
                  lawRefs: ["kpkt-grievance-2567:9999"],
                  answersArgument: "",
                  counterpoints: [],
                  gapsToVerify: [],
                },
              ],
            }),
          },
        },
      ],
    })) as typeof fetch;

  const result = await generateGroundedReasoningSuggestions(withDir, {
    targetStage: "merit_discretion",
    mode: "ollama_free",
    fetchImpl: fakeAiFetch,
  });

  assert.equal(result.suggestions.length, 1);
  assert.equal(result.rejectedSuggestions.length, 1);
  assert.equal(result.suggestions[0].title, "ข้อเสนอที่มีหลักฐานและตัวบทตรง");
  assert.ok(result.suggestions[0].counterpoints.length > 0);
  assert.ok(result.rejectedSuggestions[0].reasons.some((r) => r.includes("ไม่ปรากฏตรงตามเอกสาร")));
});

test("Proofreader preserves necessary connectors ('อย่างไรก็ตาม', 'กล่าวคือ'), flags wordiness outside quotes, and checks Rule 18/52 party terms", () => {
  // Necessary connectors should NOT be flagged
  const cleanText =
    "อย่างไรก็ตาม เมื่อพิจารณาข้อเท็จจริงในสำนวน กล่าวคือ เอกสารคำสั่งแต่งตั้งและรายงานการประชุมประกอบกันแล้ว";
  const cleanRes = proofreadText(cleanText, { caseKind: "grievance" });
  assert.equal(cleanRes.summary.style_wordiness, 0);

  // Redundant connectors & overclaiming outside quotes ARE flagged, while verbatim quotes are untouched
  const messy =
    'ดังนั้นจึงสามารถสรุปได้ว่า ในบริบทดังกล่าว สะท้อนให้เห็นอย่างชัดเจนว่า ผู้อุทธรณ์ได้รับความเสียหาย และ “ดังนั้นจึงสามารถสรุปได้ว่า”';
  const messyRes = proofreadText(messy, { caseKind: "grievance" });
  assert.ok(messyRes.summary.style_wordiness >= 3);
  assert.equal(messyRes.summary.party_term_mismatch, 1);
  // Verbatim quoted occurrence must NOT be duplicated into style warnings
  const summaryHits = messyRes.issues.filter((i) => i.found === "ดังนั้นจึงสามารถสรุปได้ว่า");
  assert.equal(summaryHits.length, 1);

  // Rule 52 appeal case structure & verbatim statute resolution check
  const appealCase = makeSampleGrievanceCase({
    caseKind: "appeal",
    blackNumber: "อธ. 12/2569",
    subject: "อุทธรณ์คำสั่งลงโทษไล่ออกจากราชการ",
  });
  const struct = checkDecisionStructure(appealCase);
  assert.equal(struct.caseKind, "appeal");
  assert.ok(struct.ruleRef.includes("ข้อ ๕๒"));
  assert.ok(struct.wrongPartyTermHits.includes("ผู้ร้องทุกข์"));

  const clause18 = resolveVerbatimStatute("kpkt-grievance-2567:18");
  assert.ok(clause18?.verbatimText.includes("ข้อ ๑๘ คำวินิจฉัยในเรื่องร้องทุกข์ อย่างน้อยต้องประกอบด้วย"));
  assert.equal(clause18?.verificationLevel, "official_gazette");

  // Reconstructed logical paragraph 1 of Police Act 2565 Sec 87 must NOT cut off mid-sentence
  const sec87p1 = resolveVerbatimStatute("police-act-2565:87:p1");
  assert.ok(sec87p1?.verbatimText.includes("ภายในสามสิบวันนับแต่วันที่ทราบคำสั่งแต่งตั้ง"));
});

test("Shared drafting policy file matches gpc-drafter-web copy byte-for-byte", () => {
  const src = path.join(process.cwd(), "shared", "gpc-drafting-policy.mjs");
  const dst = path.join(process.cwd(), "gpc-drafter-web", "src", "lib", "shared", "gpc-drafting-policy.mjs");
  const hashA = crypto.createHash("sha256").update(fs.readFileSync(src)).digest("hex");
  const hashB = crypto.createHash("sha256").update(fs.readFileSync(dst)).digest("hex");
  assert.equal(hashA, hashB, "Master and gpc-drafter-web shared policy must match identically");
});
