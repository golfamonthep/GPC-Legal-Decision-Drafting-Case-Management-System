// เรียกด้วย node จากโฟลเดอร์หลักของ GPC ที่ติดตั้ง dependencies แล้ว
// ใช้ข้อมูลสมมติในหน่วยความจำ ส่งคำตอบจำลองแทนบริการ AI และไม่อ่านสำนวนจริง
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");

const project = createRequire(resolve("package.json"));
project("tsx/cjs");
globalThis.fetch = async () => { throw new Error("ปิดการเชื่อมต่อภายนอกในการทดสอบ"); };
const { synthesizeGrievanceDecision } = project("./src/lib/drafter/grievanceSynthesizer.ts");

function complaint(text, docDateText = "", docDateSort = "") {
  return {
    id: "demo-doc", slotType: "complaint", docDateText, docDateSort,
    rawText: text, cleanedText: text, editedText: text, isInDraft: true,
  };
}

function draft(doc, verdictDirection = "neutral", options = {}) {
  return synthesizeGrievanceDecision({
    id: "demo-case", version: 1, subject: "ทบทวนคำสั่งแต่งตั้ง (กรณีสมมติ)",
    petitionerName: "ผู้ร้อง ก", respondents: [{ index: 1, name: "หน่วยงาน ข" }],
    documents: doc ? [doc] : [], draftBlocks: [],
  }, { mode: "rule_free", verdictDirection, fetchImpl: globalThis.fetch, ...options });
}

const content = (result, type) => result.stages.find(s => s.blockType === type)?.content ?? "";
const undated = () => complaint("ผู้ร้องทุกข์ขอให้ทบทวนคำสั่งแต่งตั้ง");

test("กรณีควบคุม ใช้กฎออฟไลน์และแจ้งว่าวันที่ไม่ครบ", async () => {
  const r = await draft(undated());
  assert.equal(r.modeUsed, "rule_free");
  assert.equal(r.summary.admissibilityStatus, "needs_dates");
  assert.ok(r.summary.gaps.length > 0);
});

for (const direction of ["neutral", "inadmissible", "dismiss", "remedy"]) {
  test("ไม่มีหลักฐานวันทราบและวันยื่น ต้องไม่ยืนยันว่าทันหรือเกินกำหนด (" + direction + ")", async () => {
    const r = await draft(undated(), direction);
    assert.equal(r.summary.admissibilityStatus, "needs_dates");
    const text = content(r, "admissibility");
    const finding = text.match(/ผู้ร้องทุกข์ยื่นคำร้องทุกข์(?:ภายในกำหนด|เกินกำหนด)|จึงเป็นการยื่นภายในกำหนด|ซึ่งล่วงเลยกำหนดระยะเวลา/);
    assert.ok(!finding, "ร่างยืนยันข้อเท็จจริงโดยไม่มีวันที่ " + finding?.[0]);
  });
}

test("วันลงคำสั่งกับวันลงหนังสือร้องทุกข์เพียงอย่างเดียวยังใช้สรุปวันทราบและวันยื่นไม่ได้", async () => {
  const r = await draft(complaint("คำสั่ง ตร. ที่ ๑ ลงวันที่ ๑ มกราคม ๒๕๖๘", "๑๐ กุมภาพันธ์ ๒๕๖๘", "2025-02-10"));
  assert.equal(r.summary.admissibilityStatus, "needs_dates");
  assert.equal(r.summary.dayDelta, null);
});

test("เมื่อวันลงหนังสือต่างจากวันยื่นที่ระบุในข้อความ ต้องไม่ใช้วันลงหนังสือสรุปว่าใช้เวลา ๙ วัน", async () => {
  const doc = complaint("ผู้ร้องทุกข์ทราบคำสั่งเมื่อวันที่ ๑ มกราคม ๒๕๖๘ ได้ยื่นคำร้องทุกข์เมื่อวันที่ ๕ กุมภาพันธ์ ๒๕๖๘",
    "๑๐ มกราคม ๒๕๖๘", "2025-01-10");
  const r = await draft(doc);
  assert.notEqual(r.summary.dayDelta, 9);
  assert.notEqual(r.summary.admissibilityStatus, "pass");
});

test("ไม่มีคำร้อง ต้องไม่แต่งข้ออ้างเรื่องคุณสมบัติของผู้ร้องทุกข์", async () => {
  const r = await draft(null);
  assert.ok(!content(r, "merit_discretion").includes("ผู้ร้องทุกข์อ้างว่ามีคุณสมบัติ"));
});

test("คำตอบจำลองจาก AI ที่เติมข้อกฎหมายและกำหนดเวลานอกต้นฉบับต้องไม่เข้าเนื้อร่าง", async () => {
  let called = false;
  const r = await draft(undated(), "neutral", {
    mode: "gemini_free", geminiApiKey: "offline-test-only",
    fetchImpl: async () => {
      called = true;
      const stages = [{ blockType: "admissibility", content: "ข้อ ๙๙๙๙ กำหนดให้ยื่นภายในเก้าสิบวัน" }];
      return Response.json({ choices: [{ message: { content: JSON.stringify({ stages }) } }] });
    },
  });
  assert.ok(called || r.modeUsed === "rule_free", "ตรวจการเลือกโหมดการร่าง");
  assert.ok(!/๙๙๙๙|9999|เก้าสิบวัน/.test(content(r, "admissibility")), "ร่างรับข้อความที่ AI จำลองแต่งขึ้น");
});

// สองกรณีนี้ทดสอบขอบเขตการเกลาภาษาที่เสนอสำหรับ GPC โดยดักข้อมูลในหน่วยความจำ
async function capturePolishingRequest(doc, direction) {
  let body = null;
  const result = await draft(doc, direction, {
    mode: "gemini_free", geminiApiKey: "offline-test-only",
    fetchImpl: async (_url, init) => {
      body = JSON.parse(init.body);
      return Response.json({ choices: [{ message: { content: '{"stages":[]}' } }] });
    },
  });
  if (body === null) assert.equal(result.modeUsed, "rule_free");
  return JSON.stringify(body?.messages ?? []);
}

test("ไม่ส่งชื่อบุคคลที่สามในเนื้อคำร้องไปให้บริการเกลาภาษา", async () => {
  const doc = complaint("ผู้ร้องทุกข์ขอให้สอบพยานชื่อ นายทดสอบ นามสมมติ ซึ่งเป็นผู้รับหนังสือ");
  const request = await capturePolishingRequest(doc, "neutral");
  assert.ok(!request.includes("นามสมมติ"), "ยังพบชื่อสมมติของพยานในคำขอจำลอง");
});

test("การเกลาภาษาไม่ต้องส่งธงผลหรือขอให้ระบบเขียนตามผลที่ตั้งไว้", async () => {
  const request = await capturePolishingRequest(undated(), "dismiss");
  assert.ok(!/verdict_direction|จึงวินิจฉัยให้ยกคำร้องทุกข์/.test(request), "คำขอจำลองมีธงผลหรือข้อยุติ");
});
