import test from "node:test";
import assert from "node:assert/strict";
import PizZip from "pizzip";
import {
  createSignedIntakeGateToken,
  getGateConfigStatus,
  verifySignedIntakeGateToken,
  verifySuppliedCredentials,
  verifySuppliedPasscode,
} from "./accessGate";
import {
  applySafeFixes,
  cleanDocumentBody,
  detectCrossDocDiscrepancies,
  extractDocMetadata,
  extractNumericAudits,
  isCleanThaiTextLayer,
  proofreadText,
} from "./proofreader";
import { appendDocumentToDraftPure } from "./draftComposer";
import { buildOfficialDecisionDocxBuffer } from "./docxExporter";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "./types";

test("Passcode Gate signs, verifies, rejects tampering and wrong username/password", () => {
  const prevUser = process.env.DECISION_INTAKE_USERNAME;
  const prevCode = process.env.DECISION_INTAKE_PASSCODE;
  const prevSecret = process.env.DECISION_INTAKE_SECRET;
  try {
    process.env.DECISION_INTAKE_USERNAME = "officer_test";
    process.env.DECISION_INTAKE_PASSCODE = "gpc-2569-secret";
    process.env.DECISION_INTAKE_SECRET = "0123456789abcdef0123456789abcdef";

    const st = getGateConfigStatus();
    assert.equal(st.passcodeConfigured, true);
    assert.equal(st.usernameRequired, true);
    assert.equal(st.requiresPasscode, true);
    assert.equal(verifySuppliedCredentials("officer_test", "gpc-2569-secret"), true);
    assert.equal(verifySuppliedCredentials("wrong_user", "gpc-2569-secret"), false);
    assert.equal(verifySuppliedCredentials("officer_test", "wrong-code"), false);
    assert.equal(verifySuppliedCredentials("", "gpc-2569-secret"), false);
    assert.equal(verifySuppliedPasscode("gpc-2569-secret"), true);
    assert.equal(verifySuppliedPasscode("wrong-code"), false);

    const token = createSignedIntakeGateToken();
    assert.equal(verifySignedIntakeGateToken(token), true);
    assert.equal(verifySignedIntakeGateToken(`${token}tampered`), false);
    assert.equal(verifySignedIntakeGateToken("v1.1000.abc.fake"), false);
  } finally {
    if (prevUser === undefined) delete process.env.DECISION_INTAKE_USERNAME;
    else process.env.DECISION_INTAKE_USERNAME = prevUser;
    if (prevCode === undefined) delete process.env.DECISION_INTAKE_PASSCODE;
    else process.env.DECISION_INTAKE_PASSCODE = prevCode;
    if (prevSecret === undefined) delete process.env.DECISION_INTAKE_SECRET;
    else process.env.DECISION_INTAKE_SECRET = prevSecret;
  }
});

test("Proofreader & Numeric Integrity catch real ก.พ.ค.ตร. typos, abnormal years and cross-doc mismatch", () => {
  const bad =
    "พันต\u0e4dารวจเอก สมชาย ร้องทุกข์ต่อคณะกรมการข้าราชการตำรวจ " +
    "ปรากฎว่าวาระประปี 2568 คำแก้คร้องทุกข์ของข้าราชการนตำรวจ ที่ ที่ ผู้เหมาะสมสม";
  const pr = proofreadText(bad);
  assert.ok(pr.summary.typo >= 4);
  assert.ok(pr.summary.sara_am >= 1);
  assert.ok(pr.summary.digits >= 1);
  assert.ok(pr.summary.duplicate >= 1);

  const fixed = applySafeFixes(bad, true);
  assert.ok(fixed.text.includes("พันตำรวจเอก"));
  assert.ok(fixed.text.includes("คณะกรรมการข้าราชการตำรวจ"));
  assert.ok(fixed.text.includes("ปรากฏว่าวาระประจำปี ๒๕๖๘"));
  assert.ok(fixed.text.includes("คำแก้คำร้องทุกข์"));
  assert.ok(!fixed.text.includes("ที่ ที่"));

  // Mojibake guard
  assert.equal(isCleanThaiTextLayer("L G -- -- , tt 4l gntutgtdl,K['e, uttdePrurulL^tdgg"), false);
  const cleanMemo =
    "บันทึกข้อความ\nที่ ๐๐๐๙.๒๓๑/๕๖๗๘\nลงวันที่ ๔ มีนาคม ๒๕๖๙\nเรื่อง ร้องทุกข์กรณีการแต่งตั้งข้าราชการตำรวจ\n" +
    "ผู้ร้องทุกข์ดำรงตำแหน่ง รองผู้บังคับการ ตำรวจภูธรจังหวัดตัวอย่าง ร้องทุกข์ต่อ ก.พ.ค.ตร.\n- ๑ -\nจึงเรียนมาเพื่อโปรดพิจารณา";
  assert.equal(isCleanThaiTextLayer(cleanMemo), true);
  const meta = extractDocMetadata(cleanMemo);
  assert.equal(meta.docNumber, "๐๐๐๙.๒๓๑/๕๖๗๘");
  assert.equal(meta.docDateText, "๔ มีนาคม ๒๕๖๙");
  assert.equal(meta.docDateSort, "2026-03-04");
  const trimmed = cleanDocumentBody(cleanMemo, true);
  assert.ok(!trimmed.includes("บันทึกข้อความ"));
  assert.ok(!trimmed.includes("- ๑ -"));
  assert.ok(trimmed.includes("ผู้ร้องทุกข์ดำรงตำแหน่ง"));

  // Numeric anomaly & cross-doc 1-digit order discrepancy
  const auditsA = extractNumericAudits(
    "doc_a",
    [
      {
        pageNo: 1,
        extractionMode: "ocr_cloud",
        avgConfidence: 0.85,
        text: "เมื่อวันที่ ๓๐ มกราคม ๒๕๐๘ มีคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๘ และวันที่ ๓๑ กุมภาพันธ์ ๒๕๖๙ อาวุโสลำดับที่ ๕๙",
        lines: [{ text: "อาวุโสลำดับที่ ๕๙", confidence: 0.85, row: 1 }],
      },
    ],
    2569,
  );
  assert.ok(auditsA.some((a) => a.severity === "critical" && a.rawValue.includes("๒๕๐๘")));
  assert.ok(auditsA.some((a) => a.severity === "critical" && a.rawValue.includes("๓๑ กุมภาพันธ์")));
  assert.ok(auditsA.some((a) => a.severity === "warning" && a.rawValue.includes("๕๙")));

  // Historical statute year (พ.ศ. ๒๕๐๒) must NOT false-alarm as critical, while วาระประจำปี ๒๕๐๘ MUST
  const statuteAudits = extractNumericAudits(
    "doc_stat",
    [
      {
        pageNo: 1,
        extractionMode: "digital_pdf",
        avgConfidence: 1,
        text: "ตามพระราชบัญญัติวิธีพิจารณา พ.ศ. ๒๕๐๒ มาตรา ๑๐ แต่วาระประจำปี ๒๕๐๘",
        lines: [],
      },
    ],
    2569,
  );
  assert.equal(
    statuteAudits.some((a) => a.severity === "critical" && a.rawValue.includes("๒๕๐๒")),
    false,
  );
  assert.equal(
    statuteAudits.some((a) => a.severity === "critical" && a.rawValue.includes("๒๕๐๘")),
    true,
  );

  const auditsB = extractNumericAudits(
    "doc_b",
    [
      {
        pageNo: 2,
        extractionMode: "digital_pdf",
        avgConfidence: 1,
        text: "ตามคำสั่ง ตร. ที่ ๒๕๘/๒๕๖๘",
        lines: [],
      },
    ],
    2569,
  );
  const discs = detectCrossDocDiscrepancies([...auditsA, ...auditsB], {
    doc_a: "คำร้องทุกข์",
    doc_b: "คำแก้คำร้องทุกข์",
  });
  assert.equal(discs.length, 1);
  assert.ok(discs[0].message.includes("๒๕๖/๒๕๖๘"));
  assert.ok(discs[0].message.includes("๒๕๘/๒๕๖๘"));
});

test("Incremental non-destructive append & Official 18pt DOCX export with Garuda and Thai numerals", async () => {
  const now = new Date().toISOString();
  let sampleCase: IntakeCase = {
    id: "case_test_01",
    title: "พันตำรวจเอก ทดสอบ  ระบบงาน",
    petitionerName: "พันตำรวจเอก ทดสอบ  ระบบงาน",
    petitionerPosition: "รองผู้บังคับการ ตำรวจภูธรจังหวัดตัวอย่าง",
    blackNumber: "๙๙/๒๕๖๙",
    redNumber: "",
    subject: "ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งข้าราชการตำรวจ วาระประจำปี ๒๕๖๙",
    decisionMonthText: "ธันวาคม",
    decisionYearBe: "๒๕๖๙",
    meetingNo: "",
    meetingDateText: "",
    respondents: [
      { index: 1, name: "คณะกรรมการข้าราชการตำรวจ", representative: "ผู้บัญชาการสำนักงานคณะกรรมการข้าราชการตำรวจ" },
      { index: 2, name: "ผู้บัญชาการตำรวจแห่งชาติ", representative: "ผู้บัญชาการสำนักงานกำลังพล" },
    ],
    committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
    documents: [
      {
        id: "doc_1",
        slotType: "complaint",
        respondentIndex: 1,
        respondentName: "",
        representativeName: "",
        roundNo: 1,
        docDateText: "๔ มีนาคม ๒๕๖๙",
        docDateSort: "2026-03-04",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "complaint.pdf",
        pageCount: 1,
        ocrEngine: "Digital PDF",
        avgConfidence: 1,
        trimBoilerplate: true,
        rawText: "ไม่ได้รับความเป็นธรรมจากการแต่งตั้งตามคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๙",
        cleanedText: "ไม่ได้รับความเป็นธรรมจากการแต่งตั้งตามคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๙",
        editedText: "ไม่ได้รับความเป็นธรรมจากการแต่งตั้งตามคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๙",
        isInDraft: false,
        pages: [],
        numericAudits: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "doc_2",
        slotType: "response_1",
        respondentIndex: 1,
        respondentName: "คณะกรรมการข้าราชการตำรวจ",
        representativeName: "ผู้บัญชาการสำนักงานคณะกรรมการข้าราชการตำรวจ",
        roundNo: 1,
        docDateText: "๒๐ มีนาคม ๒๕๖๙",
        docDateSort: "2026-03-20",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "response_1.pdf",
        pageCount: 1,
        ocrEngine: "iApp OpenThai 2.2 Cloud",
        avgConfidence: 0.96,
        trimBoilerplate: true,
        rawText: "การพิจารณาแต่งตั้งเป็นไปตามมาตรา ๗๘ และกฎ ก.ตร. ทุกประการ",
        cleanedText: "การพิจารณาแต่งตั้งเป็นไปตามมาตรา ๗๘ และกฎ ก.ตร. ทุกประการ",
        editedText: "การพิจารณาแต่งตั้งเป็นไปตามมาตรา ๗๘ และกฎ ก.ตร. ทุกประการ",
        isInDraft: false,
        pages: [],
        numericAudits: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "doc_4",
        slotType: "rebuttal_1",
        respondentIndex: 1,
        respondentName: "คณะกรรมการข้าราชการตำรวจ",
        representativeName: "",
        roundNo: 1,
        docDateText: "๕ เมษายน ๒๕๖๙",
        docDateSort: "2026-04-05",
        docNumber: "",
        verbStyle: "โต้แย้ง",
        originalFilename: "rebuttal_1.pdf",
        pageCount: 1,
        ocrEngine: "iApp OpenThai 2.2 Cloud",
        avgConfidence: 0.97,
        trimBoilerplate: true,
        rawText: "ผู้ร้องทุกข์เห็นว่าข้อมูลผลงานของผู้ร้องทุกข์มิได้ถูกนำเสนอต่อที่ประชุม",
        cleanedText: "ผู้ร้องทุกข์เห็นว่าข้อมูลผลงานของผู้ร้องทุกข์มิได้ถูกนำเสนอต่อที่ประชุม",
        editedText: "ผู้ร้องทุกข์เห็นว่าข้อมูลผลงานของผู้ร้องทุกข์มิได้ถูกนำเสนอต่อที่ประชุม",
        isInDraft: false,
        pages: [],
        numericAudits: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    draftBlocks: [],
    exports: [],
    createdAt: now,
    updatedAt: now,
  };

  // Append Box 1, then simulate human lock edit
  sampleCase = appendDocumentToDraftPure(sampleCase, "doc_1").caseData;
  const sentinel = "ผู้ร้องทุกข์มีหนังสือลงวันที่ ๔ มีนาคม ๒๕๖๙ [ข้อความที่นิติกรตรวจแก้และล็อกแล้ว]";
  sampleCase.draftBlocks[0] = { ...sampleCase.draftBlocks[0], content: sentinel, isLocked: true };

  // Append Box 2 (response_1) and Box 4 (rebuttal_1) later
  sampleCase = appendDocumentToDraftPure(sampleCase, "doc_2").caseData;
  sampleCase = appendDocumentToDraftPure(sampleCase, "doc_4").caseData;

  assert.equal(sampleCase.draftBlocks[0].content, sentinel);
  assert.equal(sampleCase.draftBlocks[0].isLocked, true);
  assert.ok(sampleCase.draftBlocks.some((b) => b.content.includes("คู่กรณีในการร้องทุกข์ ทำคำแก้คำร้องทุกข์ ดังนี้")));
  assert.ok(sampleCase.draftBlocks.some((b) => b.content.includes("กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ")));

  // Export Official Word (.docx) and verify OOXML
  const { buffer, filename } = await buildOfficialDecisionDocxBuffer(sampleCase);
  assert.ok(filename.endsWith(".docx"));
  const zip = new PizZip(buffer);
  const fileNames = Object.keys(zip.files);
  assert.ok(fileNames.some((n) => n.startsWith("word/media/")), "Expected Garuda image embedded in DOCX");
  const docXml = zip.file("word/document.xml")?.asText() || "";
  assert.ok(docXml.includes("TH SarabunPSK"));
  assert.ok(docXml.includes('w:val="36"')); // 18 pt
  assert.ok(docXml.includes('w:val="44"')); // 22 pt heading
  assert.ok(docXml.includes('w:val="thaiDistribute"'));
  assert.ok(docXml.includes("<w:titlePg"));
  assert.ok(docXml.includes("เรื่องดำที่ รท.๙๙/๒๕๖๙"));
  assert.ok(docXml.includes(sentinel));
  assert.ok(docXml.includes("ศาลปกครองสูงสุด"));
  assert.ok(docXml.includes("พลตำรวจเอก วิเชียร"));
});
