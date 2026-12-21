import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import PizZip from "pizzip";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  hashPassword,
  recordLoginFailure,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/auth";
import {
  authenticateUser,
  createUserAccount,
  deleteUserAccount,
  listAuditLogs,
  listUsers,
  recordAudit,
  saveCase,
  updateUserAccount,
  UserSeatLimitError,
  VersionConflictError,
} from "../src/lib/db";
import {
  applySafeFixes,
  detectCrossDocDiscrepancies,
  extractNumericAudits,
  parsePageSelection,
  proofreadText,
} from "../src/lib/proofreader";
import { appendDocumentToDraftPure } from "../src/lib/draftComposer";
import { buildOfficialDecisionDocxBuffer } from "../src/lib/docxExporter";
import {
  isLocalOfficerMode,
  maskTokenHint,
  normalizePortalUrl,
  verifySyncToken,
} from "../src/lib/localMode";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "../src/lib/types";

const LOCAL_STORE = path.join(process.cwd(), "data", "drafter-store.json");

function resetTestStore() {
  if (fs.existsSync(LOCAL_STORE)) fs.unlinkSync(LOCAL_STORE);
}

test("Auth: scrypt password hash, signed session token, and brute-force rate limit", () => {
  const hash = hashPassword("wpp-secret-2569");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(verifyPassword("wpp-secret-2569", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);

  const token = createSessionToken({
    id: "usr_1",
    username: "wpp",
    displayName: "ผู้ดูแลระบบ",
    role: "ADMIN",
  });
  const claims = verifySessionToken(token);
  assert.ok(claims);
  assert.equal(claims?.username, "wpp");
  assert.equal(claims?.role, "ADMIN");
  assert.equal(verifySessionToken(`${token}x`), null);

  const key = "127.0.0.1:ratetest";
  clearLoginFailures(key);
  for (let i = 0; i < 8; i += 1) {
    assert.equal(checkLoginRateLimit(key).allowed, true);
    recordLoginFailure(key);
  }
  assert.equal(checkLoginRateLimit(key).allowed, false);
  clearLoginFailures(key);
  assert.equal(checkLoginRateLimit(key).allowed, true);
});

test("10-User Seat Limit, disable/reset user, audit log, and optimistic concurrency conflict", async () => {
  const prevUser = process.env.ADMIN_USERNAME;
  const prevPass = process.env.ADMIN_PASSWORD;
  const prevDb = process.env.DATABASE_URL;
  process.env.ADMIN_USERNAME = "wpp";
  process.env.ADMIN_PASSWORD = "wpp";
  process.env.DATABASE_URL = "";
  resetTestStore();

  try {
    // 1. Initial admin bootstrap (seat 1/10)
    const admin = await authenticateUser("wpp", "wpp");
    assert.ok(admin);
    assert.equal(admin?.role, "ADMIN");
    assert.equal(await authenticateUser("wpp", "wrong"), null);

    // 2. Add 9 legal officers (fills seats 2..10)
    const createdIds: string[] = [];
    for (let i = 1; i <= 9; i += 1) {
      const u = await createUserAccount({
        username: `officer${i}`,
        displayName: `นิติกรคนที่ ${i}`,
        password: `pass${i}23`,
        role: "OFFICER",
      });
      createdIds.push(u.id);
    }
    const roster = await listUsers();
    assert.equal(roster.users.length, 10);

    // 3. 11th user MUST be rejected with UserSeatLimitError!
    await assert.rejects(
      () =>
        createUserAccount({
          username: "officer10",
          displayName: "นิติกรคนที่ 10 (เกินโควตา)",
          password: "pass999",
          role: "OFFICER",
        }),
      UserSeatLimitError,
    );

    // 4. Disable officer1 -> login blocked immediately; reset password -> works when re-enabled
    await updateUserAccount(createdIds[0], { isActive: false });
    assert.equal(await authenticateUser("officer1", "pass123"), null);
    await updateUserAccount(createdIds[0], { isActive: true, password: "newpass99" });
    assert.ok(await authenticateUser("officer1", "newpass99"));

    // 5. Delete officer9 -> seat frees up
    assert.equal(await deleteUserAccount(createdIds[8]), true);
    assert.equal((await listUsers()).users.length, 9);

    // 6. Audit Log records activity
    await recordAudit({
      username: "wpp",
      displayName: "ผู้ดูแล",
      action: "TEST_AUDIT",
      detail: "ทดสอบบันทึกประวัติ",
    });
    const logs = await listAuditLogs(10);
    assert.ok(logs.some((l) => l.action === "TEST_AUDIT"));

    // 7. Optimistic concurrency lock catches stale overwrite between 2 officers
    const now = new Date().toISOString();
    const baseCase: IntakeCase = {
      id: "case_conc_1",
      version: 0,
      title: "พันตำรวจเอก ทดสอบ",
      petitionerName: "พันตำรวจเอก ทดสอบ",
      petitionerPosition: "",
      blackNumber: "๑/๒๕๖๙",
      redNumber: "",
      subject: "ทดสอบ",
      decisionMonthText: "ธันวาคม",
      decisionYearBe: "๒๕๖๙",
      meetingNo: "",
      meetingDateText: "",
      respondents: [],
      committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
      documents: [],
      draftBlocks: [],
      exports: [],
      createdBy: "wpp",
      updatedBy: "wpp",
      createdAt: now,
      updatedAt: now,
    };
    const v1 = await saveCase(baseCase);
    assert.equal(v1.version, 1);
    const v2 = await saveCase({ ...v1, subject: "นิติกร ๑ แก้ไข" }, v1.version);
    assert.equal(v2.version, 2);
    // Officer 2 tries to save using stale version 1 -> MUST throw VersionConflictError
    await assert.rejects(
      () => saveCase({ ...v1, subject: "นิติกร ๒ ทับงานเก่า" }, v1.version),
      VersionConflictError,
    );
  } finally {
    resetTestStore();
    if (prevUser === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = prevUser;
    if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevPass;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }
});

test("Proofreader, statute-year guard, non-destructive append & Official 18pt DOCX with Garuda", async () => {
  const pr = proofreadText("ปรากฎว่าคณะกรมการฯ ปฎิบัติ วาระประปี 2569 ต\u0e4dารวจ ก้ี ตีี ตำรlวจ");
  assert.ok(pr.summary.typo >= 4);
  assert.ok(pr.summary.orthography >= 2);
  assert.ok(pr.summary.ocr_noise >= 1);
  const fixed = applySafeFixes("ปรากฎว่าคณะกรมการฯ ปฎิบัติ วาระประปี 2569 ต\u0e4dารวจ ก้ี ตีี", true);
  assert.ok(fixed.text.includes("ปรากฏว่าคณะกรรมการฯ ปฏิบัติ วาระประจำปี ๒๕๖๙ ตำรวจ กี้ ตี"));

  // Selective PDF page parser (supports Arabic + Thai digits & rejects out-of-range)
  const pOk = parsePageSelection("1-3, ๕, 7-8", 10);
  assert.deepEqual(pOk.pages, [1, 2, 3, 5, 7, 8]);
  assert.equal(pOk.error, undefined);
  const pBad = parsePageSelection("1-15", 10);
  assert.ok(pBad.error);

  const audits = extractNumericAudits(
    "d1",
    [
      {
        pageNo: 1,
        extractionMode: "digital_pdf",
        avgConfidence: 1,
        text: "พระราชบัญญัติวิธีพิจารณา พ.ศ. ๒๕๐๒ แต่มีวาระประจำปี ๒๕๐๘ ตามคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๘ หมู่ที่ ไ ข้อ อ้างอิง",
        lines: [],
      },
    ],
    2569,
  );
  assert.equal(audits.some((a) => a.severity === "critical" && a.rawValue.includes("๒๕๐๒")), false);
  assert.equal(audits.some((a) => a.severity === "critical" && a.rawValue.includes("๒๕๐๘")), true);
  assert.equal(audits.some((a) => a.severity === "critical" && a.rawValue === "หมู่ที่ ไ"), true);
  assert.equal(audits.some((a) => a.rawValue.includes("ข้อ อ้าง")), false);

  const audits2 = extractNumericAudits(
    "d2",
    [{ pageNo: 1, extractionMode: "digital_pdf", avgConfidence: 1, text: "ตามคำสั่ง ตร. ที่ ๒๕๘/๒๕๖๘", lines: [] }],
    2569,
  );
  const discs = detectCrossDocDiscrepancies([...audits, ...audits2], { d1: "คำร้องทุกข์", d2: "คำแก้" });
  assert.equal(discs.length, 1);

  const now = new Date().toISOString();
  let c: IntakeCase = {
    id: "case_docx_1",
    version: 1,
    title: "พันตำรวจเอก ตัวอย่าง",
    petitionerName: "พันตำรวจเอก ตัวอย่าง",
    petitionerPosition: "รองผู้บังคับการ",
    blackNumber: "๗๑/๒๕๖๙",
    redNumber: "",
    subject: "ร้องทุกข์กรณีการแต่งตั้งข้าราชการตำรวจ",
    decisionMonthText: "ธันวาคม",
    decisionYearBe: "๒๕๖๙",
    meetingNo: "",
    meetingDateText: "",
    respondents: [{ index: 1, name: "ผู้บัญชาการตำรวจแห่งชาติ" }],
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
        originalFilename: "c1.pdf",
        pageCount: 1,
        ocrEngine: "Digital PDF",
        avgConfidence: 1,
        trimBoilerplate: true,
        rawText: "ขอร้องทุกข์ต่อ ก.พ.ค.ตร.",
        cleanedText: "ขอร้องทุกข์ต่อ ก.พ.ค.ตร.",
        editedText: "ขอร้องทุกข์ต่อ ก.พ.ค.ตร.",
        isInDraft: false,
        pages: [],
        numericAudits: [],
        uploadedBy: "wpp",
        createdAt: now,
        updatedAt: now,
      },
    ],
    draftBlocks: [],
    exports: [],
    createdBy: "wpp",
    updatedBy: "wpp",
    createdAt: now,
    updatedAt: now,
  };

  c = appendDocumentToDraftPure(c, "doc_1", false, "นิติกร ๑").caseData;
  assert.equal(c.draftBlocks.length, 1);
  assert.equal(c.draftBlocks[0].updatedBy, "นิติกร ๑");

  const { buffer, filename } = await buildOfficialDecisionDocxBuffer(c);
  assert.ok(filename.endsWith(".docx"));
  const zip = new PizZip(buffer);
  assert.ok(Object.keys(zip.files).some((k) => k.startsWith("word/media/")));
  const xml = zip.file("word/document.xml")?.asText() || "";
  assert.ok(xml.includes("TH SarabunPSK"));
  assert.ok(xml.includes('w:val="36"'));
  assert.ok(xml.includes("เรื่องดำที่ รท.๗๑/๒๕๖๙"));
  assert.ok(xml.includes("ศาลปกครองสูงสุด"));
});

test("Local Officer Desktop Mode safety, URL validation, and timing-safe Sync Token", () => {
  const prevVercel = process.env.VERCEL;
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevToken = process.env.PORTAL_SYNC_TOKEN;

  try {
    // 1. Local mode activates ONLY when LOCAL_OFFICER_MODE=1 and NOT on Vercel
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.LOCAL_OFFICER_MODE = "1";
    assert.equal(isLocalOfficerMode(), true);

    // 2. Fail-closed on Vercel even if LOCAL_OFFICER_MODE=1 is accidentally set
    process.env.VERCEL = "1";
    assert.equal(isLocalOfficerMode(), false);
    delete process.env.VERCEL;
    process.env.VERCEL_ENV = "production";
    assert.equal(isLocalOfficerMode(), false);
    delete process.env.VERCEL_ENV;
    process.env.LOCAL_OFFICER_MODE = "0";
    assert.equal(isLocalOfficerMode(), false);

    // 3. Portal URL SSRF / scheme guard
    assert.equal(
      normalizePortalUrl("https://gpc-drafter-web.vercel.app/"),
      "https://gpc-drafter-web.vercel.app",
    );
    assert.equal(normalizePortalUrl("http://127.0.0.1:3010/foo"), "http://127.0.0.1:3010");
    assert.throws(() => normalizePortalUrl("http://evil.example.com"), /https:\/\//);

    // 4. Sync Token fail-closed when unset, exact timing-safe match when set
    process.env.PORTAL_SYNC_TOKEN = "";
    assert.deepEqual(verifySyncToken("anything"), { ok: false, configured: false });

    process.env.PORTAL_SYNC_TOKEN = "gpc-sync-secret-9876543210";
    assert.deepEqual(verifySyncToken("gpc-sync-secret-9876543210"), { ok: true, configured: true });
    assert.deepEqual(verifySyncToken("gpc-sync-secret-9876543211"), { ok: false, configured: true });
    assert.deepEqual(verifySyncToken(""), { ok: false, configured: true });
    assert.equal(maskTokenHint("gpc-sync-secret-9876543210"), "••••3210");
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevToken === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevToken;
  }
});
