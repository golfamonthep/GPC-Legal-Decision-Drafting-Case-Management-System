import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import PizZip from "pizzip";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  hashPassword,
  recordLoginFailure,
  resolveMaxUsersLimit,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/auth";
import { applyCaseAction, CaseActionError } from "../src/lib/caseActions";
import {
  authenticateUser,
  compactCaseForStorage,
  createUserAccount,
  deleteUserAccount,
  getCaseById,
  listAuditLogs,
  listCases,
  listUsers,
  mutateCase,
  PrimaryDatabaseError,
  recordAudit,
  saveCase,
  StoreCorruptError,
  updateUserAccount,
  UserSeatLimitError,
  VersionConflictError,
} from "../src/lib/db";
import {
  applySafeFixes,
  cleanDocumentBody,
  detectCrossDocDiscrepancies,
  extractDocMetadata,
  extractNumericAudits,
  isValidThaiCalendarDate,
  parsePageSelection,
  parseThaiDateToIso,
  proofreadText,
  reconcileAuditsAfterEdit,
} from "../src/lib/proofreader";
import { appendDocumentToDraftPure, assembleFullPreviewModel } from "../src/lib/draftComposer";
import { buildOfficialDecisionDocxBuffer } from "../src/lib/docxExporter";
import {
  compareSemver,
  isLocalOfficerMode,
  maskTokenHint,
  normalizePortalUrl,
  readLocalOfficerConfig,
  verifySyncToken,
} from "../src/lib/localMode";
import { runCloudIappOcr } from "../src/lib/ocrClient";
import { POST as localSyncPost } from "../src/app/api/local/sync/route";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "../src/lib/types";
import { NextRequest } from "next/server";

/**
 * GPC-01: Every test runs inside a dedicated temporary directory under os.tmpdir()
 * with cloud storage explicitly disabled, NEVER touching process.cwd()/data/drafter-store.json.
 */
async function withIsolatedStore<T>(fn: (storePath: string, tmpDir: string) => Promise<T>): Promise<T> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gpc-drafter-test-"));
  const storePath = path.join(tmpDir, "drafter-store.json");
  const prevStore = process.env.GPC_DRAFTER_STORE_PATH;
  const prevDisable = process.env.GPC_DRAFTER_DISABLE_CLOUD;
  const prevDb = process.env.DATABASE_URL;
  const prevPg = process.env.POSTGRES_URL;
  const prevBlob = process.env.BLOB_READ_WRITE_TOKEN;

  process.env.GPC_DRAFTER_STORE_PATH = storePath;
  process.env.GPC_DRAFTER_DISABLE_CLOUD = "1";
  process.env.DATABASE_URL = "";
  process.env.POSTGRES_URL = "";
  process.env.BLOB_READ_WRITE_TOKEN = "";

  try {
    return await fn(storePath, tmpDir);
  } finally {
    if (prevStore === undefined) delete process.env.GPC_DRAFTER_STORE_PATH;
    else process.env.GPC_DRAFTER_STORE_PATH = prevStore;
    if (prevDisable === undefined) delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    else process.env.GPC_DRAFTER_DISABLE_CLOUD = prevDisable;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevPg === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = prevPg;
    if (prevBlob === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = prevBlob;

    // Guard: delete ONLY inside os.tmpdir()
    assert.ok(tmpDir.startsWith(os.tmpdir()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function makeSampleCase(id = "case_sample_1", overrides: Partial<IntakeCase> = {}): IntakeCase {
  const now = new Date().toISOString();
  return {
    id,
    version: 0,
    title: "พันตำรวจเอก ทดสอบ",
    petitionerName: "พันตำรวจเอก ทดสอบ",
    petitionerPosition: "ผู้กำกับการ สภ.เมือง",
    blackNumber: "รท.๗๑/๒๕๖๙",
    redNumber: "",
    subject: "ร้องทุกข์คำสั่งแต่งตั้ง",
    decisionMonthText: "ธันวาคม",
    decisionYearBe: "๒๕๖๙",
    meetingNo: "",
    meetingDateText: "",
    respondents: [{ index: 1, name: "ผู้บัญชาการตำรวจแห่งชาติ" }],
    committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
    documents: [],
    draftBlocks: [],
    exports: [],
    createdBy: "wpp",
    updatedBy: "wpp",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("Auth, rate limit, and hard max-users cap <= 10 (GPC-25)", () => {
  const hash = hashPassword("secret-2569");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(verifyPassword("secret-2569", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);

  const token = createSessionToken({
    id: "usr_1",
    username: "admin1",
    displayName: "ผู้ดูแลระบบ",
    role: "ADMIN",
  });
  const claims = verifySessionToken(token);
  assert.equal(claims?.username, "admin1");
  assert.equal(verifySessionToken(`${token}x`), null);

  // GPC-25: Hard ceiling MUST be 10 (never 20)
  assert.equal(resolveMaxUsersLimit("1"), 1);
  assert.equal(resolveMaxUsersLimit("10"), 10);
  assert.equal(resolveMaxUsersLimit("11"), 10);
  assert.equal(resolveMaxUsersLimit("20"), 10);
  assert.equal(resolveMaxUsersLimit("abc"), 10);
  assert.equal(resolveMaxUsersLimit("3.5"), 10);

  const key = "127.0.0.1:ratetest";
  clearLoginFailures(key);
  for (let i = 0; i < 8; i += 1) {
    assert.equal(checkLoginRateLimit(key).allowed, true);
    recordLoginFailure(key);
  }
  assert.equal(checkLoginRateLimit(key).allowed, false);
  clearLoginFailures(key);
});

test("GPC-01 & 10-user seat limit + optimistic version conflict in isolated temp dir", async () => {
  // Verify pre-existing workspace store file is NEVER touched by test suite
  const realPath = path.join(process.cwd(), "data", "drafter-store.json");
  const realExistedBefore = fs.existsSync(realPath);
  const realHashBefore = realExistedBefore
    ? crypto.createHash("sha256").update(fs.readFileSync(realPath)).digest("hex")
    : null;

  const prevUser = process.env.ADMIN_USERNAME;
  const prevPass = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_USERNAME = "admin_test";
  process.env.ADMIN_PASSWORD = "pass_test";

  try {
    await withIsolatedStore(async () => {
      const admin = await authenticateUser("admin_test", "pass_test");
      assert.ok(admin);
      assert.equal(admin?.role, "ADMIN");
      assert.equal(await authenticateUser("admin_test", "wrong"), null);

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
      assert.equal((await listUsers()).users.length, 10);

      await assert.rejects(
        () =>
          createUserAccount({
            username: "officer10",
            displayName: "เกินโควตา",
            password: "pass999",
            role: "OFFICER",
          }),
        UserSeatLimitError,
      );

      await updateUserAccount(createdIds[0], { isActive: false });
      assert.equal(await authenticateUser("officer1", "pass123"), null);
      await updateUserAccount(createdIds[0], { isActive: true, password: "newpass99" });
      assert.ok(await authenticateUser("officer1", "newpass99"));
      assert.equal(await deleteUserAccount(createdIds[8]), true);

      await recordAudit({ username: "admin_test", displayName: "Admin", action: "TEST", detail: "ok" });
      assert.ok((await listAuditLogs(10)).some((l) => l.action === "TEST"));

      const v1 = await saveCase(makeSampleCase("case_conc_1"));
      const v2 = await saveCase({ ...v1, subject: "แก้ไขโดยคนที่ ๑" }, v1.version);
      assert.equal(v2.version, 2);
      await assert.rejects(
        () => saveCase({ ...v1, subject: "แก้ไขทับด้วยรุ่นเก่า" }, v1.version),
        VersionConflictError,
      );
    });
  } finally {
    if (prevUser === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = prevUser;
    if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevPass;
  }

  // Assert workspace live store file was NOT created, deleted, or modified
  assert.equal(fs.existsSync(realPath), realExistedBefore);
  if (realExistedBefore) {
    const realHashAfter = crypto.createHash("sha256").update(fs.readFileSync(realPath)).digest("hex");
    assert.equal(realHashAfter, realHashBefore);
  }
});

test("GPC-02: Concurrent saves of distinct cases + audit logs lose ZERO writes", async () => {
  await withIsolatedStore(async () => {
    // 1. Concurrent writes to 10 distinct case IDs + concurrent audit entries
    await Promise.all([
      ...Array.from({ length: 10 }, (_, i) =>
        saveCase(makeSampleCase(`case_par_${i}`, { petitionerName: `ผู้ร้องคนที่ ${i}` })),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        recordAudit({ username: "u", displayName: "U", action: `PAR_${i}`, detail: `d${i}` }),
      ),
    ]);
    const listed = await listCases();
    assert.equal(listed.cases.length, 10);
    for (let i = 0; i < 10; i += 1) {
      assert.ok(await getCaseById(`case_par_${i}`));
    }

    // 2. Concurrent updates to the SAME case from the SAME expectedVersion: exactly 1 succeeds, 1 gets 409
    const base = await getCaseById("case_par_0");
    assert.ok(base);
    const results = await Promise.allSettled([
      saveCase({ ...base!, subject: "A" }, base!.version),
      saveCase({ ...base!, subject: "B" }, base!.version),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok((rejected[0] as PromiseRejectedResult).reason instanceof VersionConflictError);
  });
});

test("GPC-03: Corrupt, empty, or malformed store throws StoreCorruptError and NEVER overwrites bytes", async () => {
  for (const badPayload of ['{"users":[],"cases":{"a":', "", '{"onlyWrong":true}']) {
    await withIsolatedStore(async (storePath) => {
      fs.writeFileSync(storePath, badPayload, "utf8");
      const hashBefore = crypto.createHash("sha256").update(fs.readFileSync(storePath)).digest("hex");

      await assert.rejects(() => listCases(), StoreCorruptError);
      await assert.rejects(() => saveCase(makeSampleCase("case_new")), StoreCorruptError);

      // Exact original bytes must be preserved untouched!
      const hashAfter = crypto.createHash("sha256").update(fs.readFileSync(storePath)).digest("hex");
      assert.equal(hashAfter, hashBefore);
    });
  }
});

test("GPC-04: Locked block cannot be overwritten by replaceExisting=true until explicitly unlocked", () => {
  let c = makeSampleCase("case_lock");
  const addRes = applyCaseAction(
    c,
    {
      action: "add_document",
      slotType: "complaint",
      originalFilename: "c1.pdf",
      pages: [{ pageNo: 1, extractionMode: "digital_pdf", avgConfidence: 1, text: "ข้อความต้นฉบับคำร้องทุกข์", lines: [] }],
    },
    "นิติกร ๑",
  );
  c = addRes.updated;
  const docId = (addRes.extra.document as { id: string }).id;

  c = applyCaseAction(c, { action: "append_to_draft", docId }, "นิติกร ๑").updated;
  const blkId = c.draftBlocks[0].id;
  c = applyCaseAction(c, { action: "update_block", blockId: blkId, content: "LOCKED BY OFFICER" }, "นิติกร ๑").updated;
  assert.equal(c.draftBlocks[0].isLocked, true);

  // Pure function MUST refuse overwrite even with replaceExisting=true!
  const blocked = appendDocumentToDraftPure(c, docId, true, "นิติกร ๒");
  assert.equal(blocked.action, "locked_block");
  assert.equal(blocked.caseData.draftBlocks[0].content, "LOCKED BY OFFICER");
  assert.equal(blocked.caseData.draftBlocks[0].isLocked, true);

  // CaseAction MUST throw 409 BLOCK_LOCKED
  assert.throws(
    () => applyCaseAction(c, { action: "append_to_draft", docId, replaceExisting: true }, "นิติกร ๒"),
    (err: unknown) => err instanceof CaseActionError && err.code === "BLOCK_LOCKED" && err.status === 409,
  );

  // After explicit unlock_block, replace succeeds AND preserves previousContent!
  c = applyCaseAction(c, { action: "unlock_block", blockId: blkId }, "นิติกร ๑").updated;
  assert.equal(c.draftBlocks[0].isLocked, false);
  c = applyCaseAction(c, { action: "append_to_draft", docId, replaceExisting: true }, "นิติกร ๑").updated;
  assert.equal(c.draftBlocks[0].previousContent, "LOCKED BY OFFICER");
  assert.ok(c.draftBlocks[0].content.includes("ข้อความต้นฉบับคำร้องทุกข์"));
});

test("GPC-05, GPC-10, GPC-12: Atomic save_and_append, audit preservation on page 8, and clean doc deletion", async () => {
  let c = makeSampleCase("case_rev");
  const addRes = applyCaseAction(
    c,
    {
      action: "add_document",
      slotType: "complaint",
      originalFilename: "p8.pdf",
      avgConfidence: 0.73,
      pages: [
        {
          pageNo: 8,
          extractionMode: "ocr_local",
          avgConfidence: 0.73,
          text: "ตามคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๑๐ มกราคม ๒๕๖๙",
          lines: [{ text: "ตามคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๑๐ มกราคม ๒๕๖๙", confidence: 0.73, row: 0 }],
        },
      ],
    },
    "นิติกร ๑",
  );
  c = addRes.updated;
  const docId = (addRes.extra.document as { id: string }).id;
  const audit0 = c.documents[0].numericAudits[0];
  assert.equal(audit0.pageNo, 8);
  assert.equal(audit0.lineConfidence, 0.73);

  // Verify audit, then save identical editedText -> pageNo, confidence (0.73), and verified MUST remain intact!
  c = applyCaseAction(c, { action: "verify_audit", docId, auditId: audit0.id, verified: true }, "นิติกร ๑").updated;
  c = applyCaseAction(
    c,
    { action: "update_document", docId, editedText: c.documents[0].editedText },
    "นิติกร ๑",
  ).updated;
  assert.equal(c.documents[0].numericAudits[0].pageNo, 8);
  assert.equal(c.documents[0].numericAudits[0].lineConfidence, 0.73);
  assert.equal(c.documents[0].numericAudits[0].verified, true);

  // GPC-05: save_and_append with newly typed invalid date triggers needs_alert_confirm in ONE step
  const badDateSave = applyCaseAction(
    c,
    {
      action: "save_and_append_document",
      docId,
      editedText: "ลงวันที่ ๓๑ เมษายน ๒๕๖๙ ตามคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙",
      ignoreAlerts: false,
    },
    "นิติกร ๑",
  );
  assert.equal(badDateSave.extra.appendAction, "needs_alert_confirm");
  assert.equal(badDateSave.updated.draftBlocks.length, 0);

  // Save clean date and append atomically in ONE action
  const okAppend = applyCaseAction(
    badDateSave.updated,
    {
      action: "save_and_append_document",
      docId,
      editedText: "ตามคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๑๐ มกราคม ๒๕๖๙",
      ignoreAlerts: true,
    },
    "นิติกร ๑",
  );
  c = okAppend.updated;
  assert.equal(c.draftBlocks.length, 1);

  // GPC-12: Delete document -> removes linked draft block so deleted doc text does NOT appear in Word!
  c = applyCaseAction(c, { action: "delete_document", docId, blockMode: "delete_blocks" }, "นิติกร ๑").updated;
  assert.equal(c.documents.length, 0);
  assert.equal(c.draftBlocks.length, 0);
  const { buffer } = await buildOfficialDecisionDocxBuffer(c);
  const xml = new PizZip(buffer).file("word/document.xml")?.asText() || "";
  assert.equal(xml.includes("๕๑๕/๒๕๖๙"), false);
});

test("GPC-11, GPC-14, GPC-21, GPC-22: Proofreader precision, calendar leap years, cross-doc & page range", () => {
  // GPC-11: Substantive line starting with "วันที่ ..." is NEVER stripped!
  const kept = cleanDocumentBody("วันที่ ๑ มกราคม ๒๕๖๙ ผู้ร้องได้รับคำสั่งแล้ว\nข้อเท็จจริงประกอบเพิ่มเติม", true);
  assert.ok(kept.includes("วันที่ ๑ มกราคม ๒๕๖๙ ผู้ร้องได้รับคำสั่งแล้ว"));
  // Standalone memo header date line IS stripped
  const memoClean = cleanDocumentBody("บันทึกข้อความ\nวันที่ ๑ มกราคม ๒๕๖๙\nเนื้อหาหลักของคำร้องทุกข์", true);
  assert.equal(memoClean, "เนื้อหาหลักของคำร้องทุกข์");

  // GPC-11: applySafeFixes preserves เปอร์เซ็นต์, ๑๒ ๑๒, A123B while fixing real typos
  const fixed = applySafeFixes("ร้อยละ ๕๐ เปอร์เซ็นต์ ลายเซ็นต์ ๑๒ ๑๒ รหัส A123B กฏหมาย", true);
  assert.ok(fixed.text.includes("เปอร์เซ็นต์"));
  assert.ok(fixed.text.includes("ลายเซ็น"));
  assert.ok(fixed.text.includes("๑๒ ๑๒"));
  assert.ok(fixed.text.includes("A123B"));
  assert.ok(fixed.text.includes("กฎหมาย"));

  // GPC-14: Exact leap-year validation + order serial not flagged as year + no double letter_no
  assert.equal(isValidThaiCalendarDate(29, 2, 2567), true); // 2024 leap year
  assert.equal(isValidThaiCalendarDate(29, 2, 2569), false); // 2026 non-leap
  assert.equal(parseThaiDateToIso("๒๙ กุมภาพันธ์ ๒๕๖๗"), "2024-02-29");
  assert.equal(parseThaiDateToIso("๒๙ กุมภาพันธ์ ๒๕๖๙"), "");
  assert.equal(parseThaiDateToIso("๓๑ เมษายน ๒๕๖๙"), "");

  const orderAudits = extractNumericAudits(
    "d1",
    [
      {
        pageNo: 1,
        extractionMode: "digital_pdf",
        avgConfidence: 1,
        text: "ตามคำสั่งที่ ๓๔๕๖/๒๕๖๙ วันที่ ๒๙ กุมภาพันธ์ ๒๕๖๙ และพระราชบัญญัติระเบียบบริหารราชการแผ่นดินและกฎหมายที่เกี่ยวข้อง พ.ศ. ๒๕๓๔",
        lines: [],
      },
    ],
    2569,
  );
  const orderItem = orderAudits.find((a) => a.category === "order_no");
  assert.ok(orderItem);
  assert.equal(orderItem?.severity, "info"); // 3456 is serial, 2569 is valid year!
  assert.equal(orderAudits.some((a) => a.category === "letter_no"), false); // No overlap double-count!
  const badFeb = orderAudits.find((a) => a.category === "date");
  assert.equal(badFeb?.severity, "critical");
  const statuteYr = orderAudits.find((a) => a.category === "year");
  assert.equal(statuteYr?.severity, "info"); // Long Thai Act name lookback works!
  assert.equal(extractDocMetadata("เนื้อหาอ้างคำสั่งที่ ๓๔๕๖/๒๕๖๙").docNumber, ""); // Body prose not captured as header docNumber

  // GPC-21: 1-digit numbers & separate years & separate prefixes
  const cross = detectCrossDocDiscrepancies(
    [
      { id: "1", docId: "d1", pageNo: 1, category: "order_no", rawValue: "คำสั่งที่ 1/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "2", docId: "d2", pageNo: 2, category: "order_no", rawValue: "คำสั่งที่ 2/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "3", docId: "d1", pageNo: 1, category: "order_no", rawValue: "คำสั่งที่ 12/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "4", docId: "d2", pageNo: 1, category: "order_no", rawValue: "คำสั่งที่ 13/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "5", docId: "d1", pageNo: 1, category: "order_no", rawValue: "คำสั่งที่ 12/2568", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "6", docId: "d2", pageNo: 1, category: "order_no", rawValue: "คำสั่งที่ 13/2568", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "7", docId: "d1", pageNo: 1, category: "case_no", rawValue: "รท.12/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
      { id: "8", docId: "d2", pageNo: 1, category: "case_no", rawValue: "อธ.13/2569", normalizedThai: "", context: "", lineConfidence: 1, severity: "info", note: "", verified: false },
    ],
    { d1: "เอกสาร ๑", d2: "เอกสาร ๒" },
  );
  assert.equal(cross.length, 3); // 1 vs 2 (2569), 12 vs 13 (2569), 12 vs 13 (2568); NOT รท. vs อธ.!

  // GPC-22: Spaces around dash & strict non-empty range mode
  assert.deepEqual(parsePageSelection("๒ - ๓, 8", 8, { requireNonEmpty: true }).pages, [2, 3, 8]);
  assert.ok(parsePageSelection("", 8, { requireNonEmpty: true }).error);
});

test("GPC-13 & GPC-23: Unconfirmed transition excluded from Word, Thai page numbers, blackNumber year & Garuda check", async () => {
  let c = makeSampleCase("case_gpc13", { blackNumber: "", decisionYearBe: "๒๕๗๐" });
  const prev = assembleFullPreviewModel(c);
  assert.equal(prev.header.blackDisplay.includes("๒๕๖๙"), false); // Never hardcodes 2569!
  assert.equal(prev.closingSkeleton.meetingConfirmed, false);

  const r1 = applyCaseAction(
    c,
    {
      action: "add_document",
      slotType: "response_1",
      originalFilename: "resp1.pdf",
      pages: [{ pageNo: 1, extractionMode: "digital_pdf", avgConfidence: 1, text: "คู่กรณีชี้แจงข้อเท็จจริงครบถ้วนแล้ว", lines: [] }],
    },
    "นิติกร",
  );
  c = applyCaseAction(r1.updated, { action: "append_to_draft", docId: (r1.extra.document as { id: string }).id }, "นิติกร").updated;

  const reb1 = applyCaseAction(
    c,
    {
      action: "add_document",
      slotType: "rebuttal_1",
      originalFilename: "reb1.pdf",
      pages: [{ pageNo: 1, extractionMode: "digital_pdf", avgConfidence: 1, text: "ผู้ร้องทุกข์โต้แย้งว่าคำสั่งไม่ชอบด้วยกฎหมาย", lines: [] }],
    },
    "นิติกร",
  );
  c = applyCaseAction(reb1.updated, { action: "append_to_draft", docId: (reb1.extra.document as { id: string }).id }, "นิติกร").updated;

  const transBlk = c.draftBlocks.find((b) => b.blockType === "transition");
  assert.ok(transBlk);
  assert.equal(transBlk?.pendingConfirmation, true);

  // Before confirmation: transition text MUST NOT appear in exported Word!
  const beforeDocx = await buildOfficialDecisionDocxBuffer(c);
  assert.equal(beforeDocx.skippedPendingBlocks, 1);
  const beforeZip = new PizZip(beforeDocx.buffer);
  const xmlBefore = beforeZip.file("word/document.xml")?.asText() || "";
  assert.equal(xmlBefore.includes("กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์"), false);
  assert.ok(xmlBefore.includes('w:fmt="thaiNumbers"')); // GPC-23 Thai page number format!
  // Official ก.พ.ค.ตร. Header & Footer Pattern Checks (v1.3.3):
  const mediaFiles = Object.keys(beforeZip.files).filter((k) => k.startsWith("word/media/"));
  assert.ok(mediaFiles.length >= 3, `Expected Garuda + circle + brace media, got ${mediaFiles.length}`);
  assert.ok(xmlBefore.includes("w:vMerge"), "Party block must merge 'ระหว่าง' and tall curly brace across rows");
  assert.ok(xmlBefore.includes("ภายในเก้าสิบวันนับแต่วันที่ได้รับแจ้งผลการพิจารณาของ ก.พ.ค.ตร."));
  assert.ok(xmlBefore.includes("w:cantSplit"), "Signature rows must not split across pages");
  assert.equal(xmlBefore.includes("กรรมการเจ้าของสำนวน"), false, "Signature block must not print extra text beside Pol.Gen. Wichian");

  // Missing Garuda asset MUST fail loudly when required
  await assert.rejects(
    () => buildOfficialDecisionDocxBuffer(c, { garudaPath: path.join(os.tmpdir(), "no-such-garuda.png") }),
    /ตราครุฑ/,
  );

  // After officer explicitly confirms -> appears cleanly in Word!
  c = applyCaseAction(c, { action: "confirm_block", blockId: transBlk!.id }, "นิติกร").updated;
  const afterDocx = await buildOfficialDecisionDocxBuffer(c);
  assert.equal(afterDocx.skippedPendingBlocks, 0);
  const xmlAfter = new PizZip(afterDocx.buffer).file("word/document.xml")?.asText() || "";
  assert.ok(xmlAfter.includes("กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์"));
});

test("GPC-06, GPC-18, GPC-20, GPC-26: Atomic sync metadata update, UTF-8 BOM config, semver & Postgres fail-closed", async () => {
  // GPC-06: mutateCase({ bumpVersion: false }) preserves concurrent edits during slow sync/export
  await withIsolatedStore(async () => {
    const saved = await saveCase(makeSampleCase("case_slow", { petitionerName: "ORIG" }));
    await saveCase({ ...saved, petitionerName: "CHANGED_DURING_SYNC" }, saved.version);
    const afterSync = await mutateCase(
      "case_slow",
      (latest) => ({ ...latest, syncedAt: "2026-12-21T10:00:00.000Z", syncedLocalVersion: saved.version }),
      { bumpVersion: false },
    );
    assert.equal(afterSync?.petitionerName, "CHANGED_DURING_SYNC");
    assert.equal(afterSync?.syncedAt, "2026-12-21T10:00:00.000Z");
    assert.equal(afterSync?.version, 2);
  });

  // GPC-26: UTF-8 BOM written by PowerShell 5.1 is stripped cleanly so Thai name is NOT lost to env fallback
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gpc-bom-test-"));
  const cfgPath = path.join(tmpDir, "officer-config.json");
  const prevCfgPath = process.env.GPC_OFFICER_CONFIG_PATH;
  const prevOffName = process.env.OFFICER_NAME;
  try {
    process.env.GPC_OFFICER_CONFIG_PATH = cfgPath;
    process.env.OFFICER_NAME = "ENV-FALLBACK";
    fs.writeFileSync(cfgPath, "\uFEFF" + JSON.stringify({ officerName: "พ.ต.ท. ทดสอบ บอม" }), "utf8");
    const cfg = await readLocalOfficerConfig();
    assert.equal(cfg.officerName, "พ.ต.ท. ทดสอบ บอม");
  } finally {
    if (prevCfgPath === undefined) delete process.env.GPC_OFFICER_CONFIG_PATH;
    else process.env.GPC_OFFICER_CONFIG_PATH = prevCfgPath;
    if (prevOffName === undefined) delete process.env.OFFICER_NAME;
    else process.env.OFFICER_NAME = prevOffName;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // GPC-18: Semver comparison never treats older remote version as newer
  assert.equal(compareSemver("1.1.0", "1.2.0"), -1);
  assert.equal(compareSemver("1.2.0", "1.2.0"), 0);
  assert.equal(compareSemver("1.3.0", "1.2.0"), 1);

  // GPC-20: Configured DATABASE_URL that cannot connect fails closed with PrimaryDatabaseError
  const prevDisable = process.env.GPC_DRAFTER_DISABLE_CLOUD;
  const prevDb = process.env.DATABASE_URL;
  try {
    process.env.GPC_DRAFTER_DISABLE_CLOUD = "0";
    process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/nodb";
    await assert.rejects(() => listCases(), PrimaryDatabaseError);
  } finally {
    if (prevDisable === undefined) delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    else process.env.GPC_DRAFTER_DISABLE_CLOUD = prevDisable;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }

  // Local mode fail-closed on Vercel + URL SSRF + timing-safe Sync Token + compactCaseForStorage preserves pages
  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  try {
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    assert.equal(isLocalOfficerMode(), true);
    process.env.VERCEL = "1";
    assert.equal(isLocalOfficerMode(), false);
    assert.throws(() => normalizePortalUrl("http://evil.example.com"), /https:\/\//);
    process.env.PORTAL_SYNC_TOKEN = "tok-secret-123456";
    assert.deepEqual(verifySyncToken("tok-secret-123456"), { ok: true, configured: true });
    assert.deepEqual(verifySyncToken("tok-secret-123457"), { ok: false, configured: true });
    assert.equal(maskTokenHint("tok-secret-123456"), "••••3456");

    // GPC-10: 25-page case keeps page texts in "storage" mode
    const bigCase = makeSampleCase("case_25p", {
      documents: [
        {
          id: "d25",
          slotType: "complaint",
          respondentIndex: 1,
          respondentName: "",
          representativeName: "",
          roundNo: 1,
          docDateText: "",
          docDateSort: "",
          docNumber: "",
          verbStyle: "โต้แย้ง",
          originalFilename: "25p.pdf",
          pageCount: 25,
          ocrEngine: "OpenThai",
          avgConfidence: 0.95,
          trimBoilerplate: true,
          rawText: "a",
          cleanedText: "a",
          editedText: "a",
          isInDraft: false,
          pages: Array.from({ length: 25 }, (_, i) => ({
            pageNo: i + 1,
            extractionMode: "ocr_local" as const,
            avgConfidence: 0.95,
            text: `หน้า ${i + 1}`,
            lines: [],
          })),
          numericAudits: [],
          uploadedBy: "u",
          createdAt: "",
          updatedAt: "",
        },
      ],
    });
    const stored = compactCaseForStorage(bigCase, "storage");
    assert.equal(stored.documents[0].pages[24].text, "หน้า 25");
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
  }
});

test("GPC-07, GPC-19, GPC-24: Reject unverified 200 text/plain sync, reject >4MB payload, and Cloud OCR unknown confidence", async () => {
  const prevFetch = globalThis.fetch;
  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  const prevUrl = process.env.PORTAL_SYNC_URL;
  const prevCfgPath = process.env.GPC_OFFICER_CONFIG_PATH;

  try {
    await withIsolatedStore(async (_storePath, tmpDir) => {
      delete process.env.VERCEL;
      process.env.LOCAL_OFFICER_MODE = "1";
      process.env.PORTAL_SYNC_TOKEN = "sync-tok-123";
      process.env.PORTAL_SYNC_URL = "https://gpc-drafter-web.vercel.app";
      process.env.GPC_OFFICER_CONFIG_PATH = path.join(tmpDir, "nonexistent-cfg.json");

      const saved = await saveCase(makeSampleCase("case_receipt"));

      // 1. GPC-07: Mocked 200 text/plain response MUST NOT mark case as synced!
      globalThis.fetch = (async () =>
        new Response("OK plain text proxy page", {
          status: 200,
          headers: { "content-type": "text/plain" },
        })) as typeof fetch;

      const req1 = new NextRequest("http://127.0.0.1:3010/api/local/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId: saved.id }),
      });
      const res1 = await localSyncPost(req1);
      assert.equal(res1.status, 502);
      const j1 = await res1.json();
      assert.equal(j1.code, "UNVERIFIED_RECEIPT");
      const unchanged = await getCaseById(saved.id);
      assert.equal(unchanged?.syncedAt, undefined);

      // 2. GPC-24: Oversized >4 MB UTF-8 case is blocked BEFORE calling fetch!
      let fetchCalledForOversized = false;
      globalThis.fetch = (async () => {
        fetchCalledForOversized = true;
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch;

      const hugeText = "ก".repeat(1_500_000); // ~4.5 MB UTF-8
      const hugeCase = await saveCase(
        makeSampleCase("case_huge", {
          draftBlocks: [
            {
              id: "blk_huge",
              documentId: null,
              blockType: "doc_section",
              title: "ร่างยาวมาก",
              content: hugeText,
              isLocked: false,
              updatedBy: "u",
              createdAt: "",
              updatedAt: "",
            },
          ],
        }),
      );
      const req2 = new NextRequest("http://127.0.0.1:3010/api/local/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId: hugeCase.id }),
      });
      const res2 = await localSyncPost(req2);
      assert.equal(res2.status, 413);
      assert.equal(fetchCalledForOversized, false);

      // 3. GPC-19: Cloud iApp OCR without avg_confidence returns null + confidence_unknown=true (NEVER fabricated 0.96!)
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ pages: [{ markdown: "คำร้องทุกข์ตัวอย่าง" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch;

      const cloudRes = await runCloudIappOcr({
        bytes: Buffer.from("fake-png"),
        fileName: "p1.png",
        mimeType: "image/png",
        apiKey: "dummy-key",
      });
      assert.equal(cloudRes.avg_confidence, null);
      assert.equal(cloudRes.confidence_unknown, true);
      assert.equal(cloudRes.lines[0].confidence, null);

      // 4. Auto-Sync Offline Resilience & Automatic Catch-Up when internet returns
      const { syncAllPendingCases } = await import("../src/lib/autoSync");
      const autoCase = await saveCase(makeSampleCase("case_autosync_offline"));

      // Simulate offline (network error) -> must NOT throw, must report state="offline" & keep pending
      globalThis.fetch = (async () => {
        const err = new TypeError("fetch failed") as TypeError & { cause?: { code: string } };
        err.cause = { code: "ENOTFOUND" };
        throw err;
      }) as typeof fetch;

      const offlineStatus = await syncAllPendingCases({ timeoutMs: 2000 });
      assert.equal(offlineStatus.state, "offline");
      assert.ok(offlineStatus.pendingCount >= 1);
      const stillPending = await getCaseById(autoCase.id);
      assert.equal(stillPending?.syncedLocalVersion, undefined);

      // Simulate internet coming back online -> syncs all pending cases cleanly without bumping local version
      const pushedIds: string[] = [];
      globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body || "{}"));
        const cid = parsed?.case?.id || "unknown";
        pushedIds.push(cid);
        return new Response(
          JSON.stringify({
            ok: true,
            caseId: cid,
            version: 1,
            syncedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;

      // Remove hugeCase so pending sweep pushes only valid-sized pending cases cleanly
      const { deleteCaseById } = await import("../src/lib/db");
      await deleteCaseById(hugeCase.id);

      const onlineStatus = await syncAllPendingCases({ timeoutMs: 2000 });
      assert.equal(onlineStatus.state, "synced");
      assert.equal(onlineStatus.pendingCount, 0);
      assert.ok(pushedIds.includes(autoCase.id));
      const afterAuto = await getCaseById(autoCase.id);
      assert.equal(afterAuto?.version, autoCase.version); // bumpVersion: false preserved!
      assert.equal(afterAuto?.syncedLocalVersion, autoCase.version);
    });
  } finally {
    globalThis.fetch = prevFetch;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
    if (prevUrl === undefined) delete process.env.PORTAL_SYNC_URL;
    else process.env.PORTAL_SYNC_URL = prevUrl;
    if (prevCfgPath === undefined) delete process.env.GPC_OFFICER_CONFIG_PATH;
    else process.env.GPC_OFFICER_CONFIG_PATH = prevCfgPath;
  }
});

test("Offline Thai Legal Condenser (v1.4.0): deduplicates, condenses verbatim statute quotes, keeps all key issues/numbers across all slots", async () => {
  const { condenseLegalDocument } = await import("../src/lib/legalCondenser");

  const longComplaint = [
    "เรียน คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ",
    "สิ่งที่ส่งมาด้วย ๑. สำเนาคำสั่ง ตร. ที่ ๕๙๖/๒๕๖๖ จำนวน ๓ แผ่น",
    "ข้าพเจ้าดำรงตำแหน่ง ผู้บังคับการ กองคดีปกครองและคดีแพ่ง ไม่ได้รับความเป็นธรรมจากคำสั่งสำนักงานตำรวจแห่งชาติ ที่ ๕๙๖/๒๕๖๖ ลงวันที่ ๒๗ ตุลาคม ๒๕๖๖ เรื่องแต่งตั้งโยกย้ายวาระประจำปี ๒๕๖๖",
    "ข้อ ๑ ข้าพเจ้ามีอาวุโสลำดับที่ ๕ และไม่เคยถูกลงโทษทางวินัย แต่ถูกย้ายโดยไม่สมัครใจและขัดต่อหลักเกณฑ์มาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕",
    // Near-duplicate of ข้อ ๑ (slightly shorter) -> MUST be removed!
    "ข้อ ๑ ข้าพเจ้ามีอาวุโสลำดับที่ ๕ ไม่เคยถูกลงโทษทางวินัย ถูกย้ายโดยไม่สมัครใจขัดต่อหลักเกณฑ์มาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕",
    // Verbatim copy-pasted statute block (>240 chars, no party facts) -> MUST condense to crisp citation!
    "มาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ บัญญัติว่า การคัดเลือกหรือแต่งตั้งข้าราชการตำรวจให้ดำรงตำแหน่งสูงขึ้นให้พิจารณาเรียงตามลำดับอาวุโสประกอบกับความรู้ความสามารถ โดยให้ดำเนินการดังต่อไปนี้ (๑) พิจารณาประวัติการรับราชการและความประพฤติ (๒) พิจารณาผลการปฏิบัติงานในหน้าที่ความรับผิดชอบ (๓) พิจารณาความเหมาะสมกับตำแหน่งที่จะแต่งตั้งอย่างเคร่งครัดและโปร่งใสทุกขั้นตอน",
    "ข้อ ๒ การแต่งตั้งดังกล่าวมิได้พิจารณาผลงานและประสบการณ์ในสายงานสอบสวน ทำให้เกิดความเสียหายต่อราชการ",
    "จึงขอให้ ก.พ.ค.ตร. มีคำวินิจฉัยเพิกถอนคำสั่ง ตร. ที่ ๕๙๖/๒๕๖๖ และเยียวยาคืนสิทธิอันพึงมีพึงได้",
    "ขอแสดงความนับถือ",
  ].join("\n\n");

  const res = condenseLegalDocument({ text: longComplaint, slotType: "complaint", level: "standard" });
  assert.ok(res.stats.boilerplateCount >= 2, "Should strip letter header/closing/attachment");
  assert.equal(res.stats.duplicateCount, 1, "Should remove 1 near-duplicate paragraph");
  assert.equal(res.stats.quotedLawCount, 1, "Should condense 1 verbatim statute block");
  assert.ok(res.condensedText.includes("ผู้ร้องทุกข์ดำรงตำแหน่ง"), "Should normalize ข้าพเจ้า -> ผู้ร้องทุกข์");
  assert.ok(res.condensedText.includes("๕๙๖/๒๕๖๖"), "Must keep order number");
  assert.ok(res.condensedText.includes("๒๗ ตุลาคม ๒๕๖๖"), "Must keep order date");
  assert.ok(res.condensedText.includes("ข้อ ๑") && res.condensedText.includes("ข้อ ๒"), "Must keep ALL substantive issues");
  assert.ok(res.condensedText.includes("เพิกถอนคำสั่ง"), "Must keep prayer for relief");
  assert.ok(res.condensedText.includes("มาตรา ๘๒"), "Must preserve statute citation even after condensing verbatim quote");
  assert.ok(res.preservedNumbersCount >= 4, `Expected >=4 preserved critical numbers, got ${res.preservedNumbersCount}`);
  assert.equal(res.omittedNumbers.length, 0, "Zero critical numbers should be lost");
  assert.ok(res.stats.reductionPct > 20, `Expected meaningful reduction, got ${res.stats.reductionPct}%`);

  // Light mode keeps quoted law intact while still removing boilerplate & duplicates
  const lightRes = condenseLegalDocument({ text: longComplaint, slotType: "complaint", level: "light" });
  assert.equal(lightRes.stats.quotedLawCount, 0);
  assert.equal(lightRes.stats.duplicateCount, 1);

  // Respondent slot (response_1): keeps ผู้ร้องทุกข์ distinct and preserves agency defenses
  const respText = [
    "เรียน ประธาน ก.พ.ค.ตร.",
    "คู่กรณีขอแก้คำร้องทุกข์ดังต่อไปนี้ สำนักงานตำรวจแห่งชาติได้ดำเนินการคัดเลือกแต่งตั้งตามมติ ก.ตร. ครั้งที่ ๑๒/๒๕๖๖ ลงวันที่ ๒๖ ตุลาคม ๒๕๖๖ ชอบด้วยกฎหมายแล้ว",
    "การพิจารณาผู้ร้องทุกข์เป็นไปตามหลักเกณฑ์มาตรา ๘๓ แห่ง พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕",
    "จึงเห็นควรยกคำร้องทุกข์",
    "ขอแสดงความนับถือ",
  ].join("\n\n");
  const respRes = condenseLegalDocument({
    text: respText,
    slotType: "response_1",
    respondentName: "สำนักงานตำรวจแห่งชาติ",
    level: "standard",
  });
  assert.ok(respRes.condensedText.includes("๑๒/๒๕๖๖"));
  assert.ok(respRes.condensedText.includes("ผู้ร้องทุกข์"));
  assert.ok(respRes.condensedText.includes("ยกคำร้องทุกข์"));
  assert.equal(respRes.condensedText.includes("ขอแสดงความนับถือ"), false);
});

test("Security & Reliability Audit Fixes (v1.4.1): Dewarp graceful fallback, Condenser RegExp safety, sync/info 403, prototype-key guard, DOCX fixed layout & IP-spoof rate limit", async () => {
  const { condenseLegalDocument } = await import("../src/lib/legalCondenser");
  const { GET: syncInfoGet } = await import("../src/app/api/sync/info/route");
  const { POST: syncPushPost } = await import("../src/app/api/sync/push/route");
  const { POST: ocrPost } = await import("../src/app/api/ocr/route");

  // 1. P0 Condenser RegExp crash guard with parentheses/dots + unmatched paren + single-paragraph clause dedup
  const trickySinglePara =
    "ข้าพเจ้า ข้าพเจ้าชี้แจงว่าคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๑๕ ตุลาคม ๒๕๖๙ ชอบด้วยกฎหมายแล้ว  " +
    "นอกจากนี้ ข้าพเจ้าชี้แจงว่าคำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๑๕ ตุลาคม ๒๕๖๙ ชอบด้วยกฎหมายแล้ว  " +
    "ทั้งนี้ ก.ตร. มีมติเห็นชอบตามมาตรา ๘๒ แห่ง พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ อย่างครบถ้วนและโปร่งใส " +
    "รายละเอียดเพิ่มเติมปรากฏตามเอกสารแนบท้ายหมายเลข ๑ จำนวน ๕ แผ่น";
  const safeParen = condenseLegalDocument({
    text: trickySinglePara,
    slotType: "response_1",
    respondentName: "คณะกรรมการข้าราชการตำรวจ (ก.ตร.)",
    level: "standard",
  });
  assert.ok(safeParen.condensedText.includes("คณะกรรมการข้าราชการตำรวจ (ก.ตร.)"));
  assert.ok(safeParen.stats.duplicateCount >= 1, "Single long paragraph should deduplicate repeated clauses");
  assert.doesNotThrow(() =>
    condenseLegalDocument({
      text: "ข้าพเจ้าชี้แจงข้อเท็จจริงครบถ้วนแล้ว",
      slotType: "response_1",
      respondentName: "สำนักงาน (ตร.",
    }),
  );

  // 2. DOCX fixed table layout guard (<w:tblLayout w:type="fixed"/>)
  const docOut = await buildOfficialDecisionDocxBuffer(makeSampleCase("case_fixed_tbl"));
  const docXml = new PizZip(docOut.buffer).file("word/document.xml")?.asText() || "";
  assert.ok(docXml.includes('w:type="fixed"'), "DOCX tables must enforce fixed layout in Word");

  // 3. Security: GET /api/sync/info MUST return 403 in LOCAL_OFFICER_MODE=1 (never leak raw token)
  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  try {
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    process.env.PORTAL_SYNC_TOKEN = "super-secret-sync-token-v141";

    const infoRes = await syncInfoGet(new NextRequest("http://127.0.0.1:3010/api/sync/info"));
    assert.equal(infoRes.status, 403);
    const infoTxt = await infoRes.text();
    assert.equal(infoTxt.includes("super-secret-sync-token-v141"), false);

    // 4. Security: POST /api/sync/push rejects prototype keys & path traversal IDs with 400
    for (const badId of ["__proto__", "constructor", "../evil", "bad id with space"]) {
      const pushRes = await syncPushPost(
        new NextRequest("http://127.0.0.1:3010/api/sync/push", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-sync-token": "super-secret-sync-token-v141",
          },
          body: JSON.stringify({
            officerName: "tester",
            case: { id: badId, petitionerName: "ทดสอบ", documents: [], draftBlocks: [] },
          }),
        }),
      );
      assert.equal(pushRes.status, 400, `Expected 400 for unsafe caseId=${badId}`);
    }

    // Also verify db.getCaseById("constructor") returns null (never Object.prototype.constructor!)
    await withIsolatedStore(async () => {
      assert.equal(await getCaseById("constructor"), null);
      assert.equal(await getCaseById("__proto__"), null);
    });

    // 5. P0 OCR Dewarp graceful fallback: dewarp=true WITHOUT requireDewarp=true MUST NOT fail 400 DEWARP_UNAVAILABLE!
    const fd = new FormData();
    fd.append("file", new Blob([Buffer.from("not-an-image")], { type: "image/png" }), "p1.png");
    fd.append("dewarp", "true");
    fd.append("requireDewarp", "true");
    const strictDewarpRes = await ocrPost(
      new NextRequest("http://127.0.0.1:3010/api/ocr", { method: "POST", body: fd }),
    );
    // Only strict requireDewarp=true returns 400 DEWARP_UNAVAILABLE when inference.onnx is missing
    const strictJson = await strictDewarpRes.json();
    if (strictDewarpRes.status === 400) {
      assert.equal(strictJson.code, "DEWARP_UNAVAILABLE");
    }

    const fdAuto = new FormData();
    fdAuto.append("file", new Blob([Buffer.from("not-an-image")], { type: "image/png" }), "p1.png");
    fdAuto.append("dewarp", "true");
    const autoDewarpRes = await ocrPost(
      new NextRequest("http://127.0.0.1:3010/api/ocr", { method: "POST", body: fdAuto }),
    );
    const autoJson = await autoDewarpRes.json();
    assert.notEqual(
      autoJson.code,
      "DEWARP_UNAVAILABLE",
      "Default automatic dewarp=true MUST gracefully fall back instead of returning 400 DEWARP_UNAVAILABLE!",
    );
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
  }

  // 6. Security: Account-level login rate limit catches spoofed X-Forwarded-For rotation
  const acctKey = `acct:spoof_target_${Date.now()}`;
  for (let i = 0; i < 20; i += 1) recordLoginFailure(acctKey);
  assert.equal(checkLoginRateLimit(acctKey, 20).allowed, false);
  clearLoginFailures(acctKey);
});

test("True A4 Print-Ready Pagination (v1.4.2): multi-page Thai splitting, page numbers, zero text loss, intact signatures", async () => {
  const {
    A4_LINE_HEIGHT_PX,
    A4_USABLE_FLOW_HEIGHT,
    buildInitialFlowItems,
    paginateFlowItems,
    segmentThaiForPagination,
  } = await import("../src/lib/a4Pagination");

  // 1. Thai word segmentation never detaches closing parens/punctuation onto a new page
  const segs = segmentThaiForPagination(
    "คณะกรรมการข้าราชการตำรวจ (ก.ตร.) มีมติเห็นชอบตามมาตรา ๘๒ ฯลฯ",
  );
  assert.ok(segs.length >= 6);
  assert.equal(
    segs.some((s) => /^[\s)\]ฯๆ.,]+$/.test(s)),
    false,
    "Sticky closing punctuation must stay attached to preceding Thai token",
  );

  // 2. Build a realistic long single-paragraph Thai complaint (~50 lines) + 7 commissioners
  const longComplaintSentence =
    "ผู้ร้องทุกข์ดำรงตำแหน่งรองผู้บัญชาการสำนักงานตรวจสอบภายในมีอาวุโสลำดับที่ ๗๖ ตามประกาศสำนักงานตำรวจแห่งชาติ พ.ศ. ๒๕๖๙ แต่ไม่ได้รับการพิจารณาคัดเลือกแต่งตั้งให้ดำรงตำแหน่งผู้บัญชาการ ";
  const hugeParagraph = Array.from({ length: 24 }, (_, i) => `(${i + 1}) ${longComplaintSentence}`).join(
    "",
  );
  const sampleCase = makeSampleCase("case_a4_pages", {
    draftBlocks: [
      {
        id: "blk_long",
        documentId: "doc_1",
        blockType: "doc_section",
        title: "ส่วนที่ ๑ · คำร้องทุกข์",
        content: hugeParagraph,
        isLocked: false,
        updatedBy: "tester",
        createdAt: "2026-12-22T00:00:00Z",
        updatedAt: "2026-12-22T00:00:00Z",
      },
    ],
  });
  const preview = assembleFullPreviewModel(sampleCase);
  const flowItems = buildInitialFlowItems(preview);

  // Deterministic line-height measurer simulating 598px width (~62 chars/line, first-line indent costs ~5 chars)
  const charsPerLine = 62;
  const measureText = (text: string, opts: { continued: boolean; pending?: boolean }): number => {
    const lineH = opts.pending ? 28 : A4_LINE_HEIGHT_PX;
    const effectiveChars = text.length + (opts.continued ? 0 : 5);
    const lines = Math.max(1, Math.ceil(effectiveChars / charsPerLine));
    return lines * lineH;
  };
  const measurer = {
    measureItemHeight(item: (typeof flowItems)[number]): number {
      if (item.kind === "header") return 440;
      if (item.kind === "verdictBox") return 210;
      if (item.kind === "signature") return 62;
      if (item.kind === "paragraph") return measureText(item.text, { continued: item.continued });
      if (item.kind === "pendingParagraph") {
        return measureText(item.text, { continued: item.continued, pending: true });
      }
      return 48;
    },
    measureTextHeight: measureText,
  };

  const pages = paginateFlowItems(flowItems, measurer, A4_USABLE_FLOW_HEIGHT);

  assert.ok(pages.length >= 3, `Expected >= 3 A4 pages for long complaint, got ${pages.length}`);
  // Page 1 has NO header page number (titlePage), Page 2+ have Thai numerals
  assert.equal(pages[0].pageNumber, 1);
  assert.equal(pages[0].pageNumberThai, "");
  assert.equal(pages[1].pageNumber, 2);
  assert.equal(pages[1].pageNumberThai, "๒");
  assert.equal(pages[2].pageNumberThai, "๓");

  // Page 1 starts with official header AND fits first chunk of complaint right below เรื่อง
  assert.equal(pages[0].items[0].kind, "header");
  const firstPageParas = pages[0].items.filter((it) => it.kind === "paragraph");
  assert.ok(firstPageParas.length >= 1, "Page 1 must flow opening complaint lines below เรื่อง");
  assert.equal(firstPageParas[0].continued, false);
  assert.equal(firstPageParas[0].splitAfter, true);

  // Page 2 starts with flush-left continuation (continued=true, marginTopPx=0)
  const page2First = pages[1].items[0];
  assert.equal(page2First.kind, "paragraph");
  assert.equal(page2First.continued, true);
  assert.equal(page2First.marginTopPx, 0);

  // Zero text loss across all split fragments of blk_long
  const allLongFrags = pages
    .flatMap((p) => p.items)
    .filter((it) => it.kind === "paragraph" && it.key.startsWith("blk_long_p_0"))
    .map((it) => (it.kind === "paragraph" ? it.text : ""));
  assert.ok(allLongFrags.length >= 2, "Huge single paragraph must split across multiple A4 pages");
  const normalizedOriginal = preview.narrativeBlocks[0].paragraphs[0].replace(/\s+/g, "");
  const normalizedJoined = allLongFrags.join("").replace(/\s+/g, "");
  assert.equal(normalizedJoined, normalizedOriginal, "Pagination split must never drop or duplicate words");

  // Every page collapses marginTopPx to 0 on its first item, and all 7 signatures appear intact
  for (const pg of pages) {
    assert.equal(pg.items[0].marginTopPx, 0, `Page ${pg.pageNumber} first item must collapse top margin`);
  }
  const allSigs = pages.flatMap((p) => p.items).filter((it) => it.kind === "signature");
  assert.equal(allSigs.length, 7, "All 7 commissioner signatures must be preserved intact");
});

test("Direct Open Access (v1.8.0): /login redirects to /, passwordless OFFICER session, sync token stays protected", async () => {
  const { NextRequest } = await import("next/server");
  const { default: proxy } = await import("../src/proxy");
  const { getActiveSession } = await import("../src/lib/sessionServer");
  const { GET: syncInfoGet } = await import("../src/app/api/sync/info/route");
  const { GET: usersGet } = await import("../src/app/api/users/route");
  const { POST: syncPushPost } = await import("../src/app/api/sync/push/route");

  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;

  try {
    process.env.PORTAL_SYNC_TOKEN = "super-secret-v180-sync-token";

    // 1. Legacy Vercel Portal Mode (VERCEL=1, LOCAL_OFFICER_MODE=0): browser routes redirect 307 to unified Master /drafter,
    //    while /api/* stays live (200) so already-distributed officer desktop `.exe` keep syncing uninterrupted!
    process.env.VERCEL = "1";
    process.env.LOCAL_OFFICER_MODE = "0";

    const loginRes = proxy(new NextRequest("https://gpc-drafter-web.vercel.app/login?expired=1"));
    assert.equal(loginRes.status, 307);
    assert.equal(loginRes.headers.get("location"), "https://pmspc-pol-gen-wichean.vercel.app/drafter");

    const homeRes = proxy(new NextRequest("https://gpc-drafter-web.vercel.app/"));
    assert.equal(homeRes.status, 307);
    assert.equal(homeRes.headers.get("location"), "https://pmspc-pol-gen-wichean.vercel.app/drafter");

    const apiCasesRes = proxy(new NextRequest("https://gpc-drafter-web.vercel.app/api/cases"));
    assert.equal(apiCasesRes.status, 200);

    const apiSyncRes = proxy(new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/push"));
    assert.equal(apiSyncRes.status, 200);

    // 1b. Local Officer Desktop Mode (non-Vercel): /login -> / (302) and / stays local (200)
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    const localLoginRes = proxy(new NextRequest("http://127.0.0.1:3010/login"));
    assert.equal(localLoginRes.status, 302);
    assert.equal(new URL(localLoginRes.headers.get("location") || "").pathname, "/");
    const localHomeRes = proxy(new NextRequest("http://127.0.0.1:3010/"));
    assert.equal(localHomeRes.status, 200);

    // Restore Vercel mode for subsequent web security assertions
    process.env.VERCEL = "1";
    process.env.LOCAL_OFFICER_MODE = "0";

    const webSession = await getActiveSession(new NextRequest("https://gpc-drafter-web.vercel.app/"));
    assert.equal(webSession.role, "OFFICER", "Web portal open session must be non-ADMIN");
    assert.equal(webSession.uid, "portal_user");

    // Security: /api/sync/info NEVER leaks PORTAL_SYNC_TOKEN even on web portal
    const webSyncInfo = await syncInfoGet(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/info"),
    );
    assert.equal(webSyncInfo.status, 403);
    assert.equal(webSyncInfo.headers.get("cache-control"), "no-store");
    const webSyncText = await webSyncInfo.text();
    assert.equal(webSyncText.includes("super-secret-v180-sync-token"), false);

    // Security: Admin-only /api/users remains blocked (403)
    const usersRes = await usersGet(new NextRequest("https://gpc-drafter-web.vercel.app/api/users"));
    assert.equal(usersRes.status, 403);

    // Security: /api/sync/push still requires valid x-sync-token
    const badPushRes = await syncPushPost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/push", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": "wrong-token" },
        body: JSON.stringify({ case: { id: "c1" } }),
      }),
    );
    assert.equal(badPushRes.status, 401);

    // 2. Local Desktop Officer Mode (LOCAL_OFFICER_MODE=1, no VERCEL)
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    const localSession = await getActiveSession(new NextRequest("http://127.0.0.1:3010/"));
    assert.equal(localSession.role, "OFFICER");
    assert.equal(localSession.uid, "local_officer");

    const localSyncInfo = await syncInfoGet(new NextRequest("http://127.0.0.1:3010/api/sync/info"));
    assert.equal(localSyncInfo.status, 403);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
  }
});

test("Per-Officer 10-Seat Access Keys (v1.9.0): offline vault crypto, unforgeable seat tokens, revocation 403 & activation guard", async () => {
  const { NextRequest } = await import("next/server");
  const {
    deriveSeatSyncToken,
    generateAccessKeyBatch,
    sealAccessVault,
    unlockAccessVault,
  } = await import("../src/lib/accessKey");
  const { verifySyncToken } = await import("../src/lib/localMode");
  const { POST: activatePost } = await import("../src/app/api/local/activate/route");
  const { GET: casesGet } = await import("../src/app/api/cases/route");
  const { POST: syncPushPost } = await import("../src/app/api/sync/push/route");
  const { GET: syncPingGet } = await import("../src/app/api/sync/ping/route");

  const masterToken = "master-secret-v190-portal-sync-token";
  const batch = generateAccessKeyBatch(10);
  assert.equal(batch.length, 10);
  assert.equal(batch[0].keyId, "GPC-01");
  assert.equal(batch[9].keyId, "GPC-10");
  assert.equal(new Set(batch.map((b) => b.accessKey)).size, 10);

  // 1. Seal vault with 10k iterations for fast test & verify zero plaintext leakage
  const vault = sealAccessVault(batch, masterToken, "https://gpc-drafter-web.vercel.app", 10_000);
  const vaultStr = JSON.stringify(vault);
  assert.equal(vaultStr.includes(masterToken), false, "Vault MUST NEVER contain master PORTAL_SYNC_TOKEN");
  for (const rec of batch) {
    assert.equal(vaultStr.includes(rec.accessKey), false, "Vault MUST NEVER contain plaintext Access Keys");
  }

  // 2. Valid key unlocks exact seat token; wrong key & tampered MAC fail
  const unlocked3 = unlockAccessVault(vault, batch[2].accessKey.toLowerCase());
  assert.ok(unlocked3);
  assert.equal(unlocked3.keyId, "GPC-03");
  assert.equal(unlocked3.syncToken, deriveSeatSyncToken(masterToken, "GPC-03"));
  assert.equal(unlockAccessVault(vault, "GPC-03-XXXX-YYYY"), null);

  const tamperedVault = structuredClone(vault);
  tamperedVault.entries[2].mac = "0".repeat(64);
  assert.equal(unlockAccessVault(tamperedVault, batch[2].accessKey), null);

  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevReqAct = process.env.GPC_REQUIRE_ACTIVATION;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  const prevRevoked = process.env.REVOKED_ACCESS_KEYS;
  const prevVaultPath = process.env.GPC_ACCESS_VAULT_PATH;
  const prevCfgPath = process.env.GPC_OFFICER_CONFIG_PATH;

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gpc-v190-keys-"));
  const tmpVaultFile = path.join(tmpDir, "access-vault.json");
  const tmpCfgFile = path.join(tmpDir, "officer-config.json");
  await fs.promises.writeFile(tmpVaultFile, JSON.stringify(vault), "utf8");

  try {
    process.env.PORTAL_SYNC_TOKEN = masterToken;
    delete process.env.REVOKED_ACCESS_KEYS;

    // 3. Server verifies unforgeable per-seat token and blocks forged cross-seat token
    const seat3Token = deriveSeatSyncToken(masterToken, "GPC-03");
    const seat4Token = deriveSeatSyncToken(masterToken, "GPC-04");
    const forgedSeat4 = `v2.GPC-04.${seat3Token.split(".")[2]}`;

    const check3 = verifySyncToken(seat3Token);
    assert.equal(check3.ok, true);
    assert.equal(check3.keyId, "GPC-03");
    assert.equal(check3.revoked, false);
    assert.equal(verifySyncToken(forgedSeat4).ok, false, "Seat 3 MUST NOT be able to forge Seat 4 token");

    // 4. Instant per-seat revocation via REVOKED_ACCESS_KEYS
    process.env.REVOKED_ACCESS_KEYS = "gpc-03, GPC-09";
    const revokedCheck = verifySyncToken(seat3Token);
    assert.equal(revokedCheck.ok, false);
    assert.equal(revokedCheck.revoked, true);
    assert.equal(revokedCheck.keyId, "GPC-03");
    assert.equal(verifySyncToken(seat4Token).ok, true, "Unrevoked Seat 4 must continue working");

    const revokedPing = await syncPingGet(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/ping", {
        headers: { "x-sync-token": seat3Token },
      }),
    );
    assert.equal(revokedPing.status, 403);
    const revokedPingJson = await revokedPing.json();
    assert.equal(revokedPingJson.code, "ACCESS_KEY_REVOKED");

    const revokedPush = await syncPushPost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/push", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": seat3Token },
        body: JSON.stringify({ case: { id: "c_rev", petitionerName: "ทดสอบ", documents: [], draftBlocks: [] } }),
      }),
    );
    assert.equal(revokedPush.status, 403);

    // Unrevoked Seat 4 push succeeds and records syncedByKeyId = GPC-04
    await withIsolatedStore(async () => {
      const okPush = await syncPushPost(
        new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/push", {
          method: "POST",
          headers: { "content-type": "application/json", "x-sync-token": seat4Token },
          body: JSON.stringify({
            officerName: "พ.ต.ท. ทดสอบ",
            case: makeSampleCase("case_seat4_sync"),
          }),
        }),
      );
      assert.equal(okPush.status, 200);
      const okJson = await okPush.json();
      assert.equal(okJson.syncedByKeyId, "GPC-04");
    });

    // 5. Desktop activation gate (GPC_REQUIRE_ACTIVATION=1)
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    process.env.GPC_REQUIRE_ACTIVATION = "1";
    process.env.GPC_ACCESS_VAULT_PATH = tmpVaultFile;
    process.env.GPC_OFFICER_CONFIG_PATH = tmpCfgFile;
    delete process.env.PORTAL_SYNC_TOKEN; // Packaged desktop .env.local does NOT have master token!

    await withIsolatedStore(async () => {
      const blockedCases = await casesGet(new NextRequest("http://127.0.0.1:3010/api/cases"));
      assert.equal(blockedCases.status, 403);
      assert.equal((await blockedCases.json()).code, "ACTIVATION_REQUIRED");

      const badAct = await activatePost(
        new NextRequest("http://127.0.0.1:3010/api/local/activate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accessKey: "GPC-02-WRONG-KEY1", officerName: "นิติกรทดสอบ" }),
        }),
      );
      assert.equal(badAct.status, 401);

      const goodAct = await activatePost(
        new NextRequest("http://127.0.0.1:3010/api/local/activate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accessKey: batch[1].accessKey, officerName: "พ.ต.ท. สมชาย ใจดี" }),
        }),
      );
      assert.equal(goodAct.status, 200);
      const actJson = await goodAct.json();
      assert.equal(actJson.accessKeyId, "GPC-02");
      assert.equal(actJson.officerConfig.syncConfigured, true);

      const unlockedCases = await casesGet(new NextRequest("http://127.0.0.1:3010/api/cases"));
      assert.equal(unlockedCases.status, 200);
    });

    // 6. Web Portal mode (VERCEL=1) stays completely open without activation screen
    process.env.VERCEL = "1";
    process.env.LOCAL_OFFICER_MODE = "0";
    const webActBlocked = await activatePost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/local/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessKey: batch[0].accessKey }),
      }),
    );
    assert.equal(webActBlocked.status, 403);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevReqAct === undefined) delete process.env.GPC_REQUIRE_ACTIVATION;
    else process.env.GPC_REQUIRE_ACTIVATION = prevReqAct;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
    if (prevRevoked === undefined) delete process.env.REVOKED_ACCESS_KEYS;
    else process.env.REVOKED_ACCESS_KEYS = prevRevoked;
    if (prevVaultPath === undefined) delete process.env.GPC_ACCESS_VAULT_PATH;
    else process.env.GPC_ACCESS_VAULT_PATH = prevVaultPath;
    if (prevCfgPath === undefined) delete process.env.GPC_OFFICER_CONFIG_PATH;
    else process.env.GPC_OFFICER_CONFIG_PATH = prevCfgPath;
  }
});

test("Document Reordering Synced to Draft & Word (v2.0.0): reorder_documents updates documents, draftBlocks & DOCX output order while preserving locked edits", async () => {
  const baseCase = makeSampleCase("case_reorder_v2");
  const now = "2026-12-23T05:00:00Z";
  const mkDoc = (id: string, slotType: "complaint" | "response_1" | "rebuttal_1", text: string) => ({
    id,
    slotType,
    respondentIndex: 1,
    respondentName: "ผู้บัญชาการตำรวจแห่งชาติ",
    representativeName: "",
    roundNo: 1,
    docDateText: "",
    docDateSort: "",
    docNumber: "",
    verbStyle: "โต้แย้ง" as const,
    originalFilename: `${id}.pdf`,
    pageCount: 1,
    ocrEngine: "OpenThai 2.2.1",
    avgConfidence: 0.98,
    trimBoilerplate: true,
    rawText: text,
    cleanedText: text,
    editedText: text,
    isInDraft: true,
    pages: [],
    numericAudits: [],
    uploadedBy: "tester",
    createdAt: now,
    updatedAt: now,
  });

  const c0 = {
    ...baseCase,
    documents: [
      mkDoc("doc_A", "complaint", "MARKER_ALPHA_COMPLAINT"),
      mkDoc("doc_B", "response_1", "MARKER_BETA_RESPONSE"),
      mkDoc("doc_C", "rebuttal_1", "MARKER_GAMMA_REBUTTAL"),
    ],
    draftBlocks: [
      {
        id: "blk_A",
        documentId: "doc_A",
        blockType: "doc_section" as const,
        title: "คำร้องทุกข์",
        content: "MARKER_ALPHA_COMPLAINT_LOCKED_EDIT",
        isLocked: true,
        updatedBy: "officer",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "blk_trans",
        documentId: null,
        blockType: "transition" as const,
        title: "กระบวนพิจารณา",
        content: "MARKER_MIDDLE_TRANSITION",
        isLocked: true,
        pendingConfirmation: false,
        updatedBy: "officer",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "blk_B",
        documentId: "doc_B",
        blockType: "doc_section" as const,
        title: "คำแก้",
        content: "MARKER_BETA_RESPONSE",
        isLocked: false,
        updatedBy: "officer",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "blk_C",
        documentId: "doc_C",
        blockType: "doc_section" as const,
        title: "คำโต้แย้ง",
        content: "MARKER_GAMMA_REBUTTAL",
        isLocked: true,
        updatedBy: "officer",
        createdAt: now,
        updatedAt: now,
      },
    ],
  };

  // Drag doc_C ahead of doc_B -> ["doc_A", "doc_C", "doc_B"]
  const { updated, extra } = applyCaseAction(
    c0,
    { action: "reorder_documents", docIds: ["doc_A", "doc_C", "doc_B"] },
    "นิติกรทดสอบ",
  );

  assert.deepEqual(
    updated.documents.map((d) => d.id),
    ["doc_A", "doc_C", "doc_B"],
  );
  // Linked doc_section slots reorder to [blk_A, blk_C, blk_B], while blk_trans stays intact at index 1!
  assert.deepEqual(
    updated.draftBlocks.map((b) => b.id),
    ["blk_A", "blk_trans", "blk_C", "blk_B"],
  );
  assert.equal(updated.draftBlocks[0].content, "MARKER_ALPHA_COMPLAINT_LOCKED_EDIT");
  assert.equal(updated.draftBlocks[0].isLocked, true);
  assert.equal(updated.draftBlocks[2].isLocked, true);
  assert.equal(extra.reorderedBlockCount, 3);

  // Verify exported Word (.docx) XML reflects the EXACT new order: ALPHA -> TRANSITION -> GAMMA -> BETA!
  const docxRes = await buildOfficialDecisionDocxBuffer(updated);
  const xml = new PizZip(docxRes.buffer).file("word/document.xml")?.asText() || "";
  const idxAlpha = xml.indexOf("MARKER_ALPHA_COMPLAINT_LOCKED_EDIT");
  const idxTrans = xml.indexOf("MARKER_MIDDLE_TRANSITION");
  const idxGamma = xml.indexOf("MARKER_GAMMA_REBUTTAL");
  const idxBeta = xml.indexOf("MARKER_BETA_RESPONSE");
  assert.ok(idxAlpha > 0 && idxTrans > idxAlpha && idxGamma > idxTrans && idxBeta > idxGamma, "DOCX must preserve exact reordered sequence");
});

test("Delete Sync & Offline Tombstones (v2.0.1): /api/sync/delete deletes idempotently, respects revocation 403, and flushes queued offline deletes", async () => {
  const { NextRequest } = await import("next/server");
  const { deriveSeatSyncToken } = await import("../src/lib/accessKey");
  const { POST: syncDeletePost } = await import("../src/app/api/sync/delete/route");
  const {
    enqueueCaseDeleteSync,
    readPendingDeletes,
    syncAllPendingCases,
  } = await import("../src/lib/autoSync");

  const masterToken = "master-secret-v201-delete-sync";
  const seat2Token = deriveSeatSyncToken(masterToken, "GPC-02");
  const seat3Token = deriveSeatSyncToken(masterToken, "GPC-03");

  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  const prevRevoked = process.env.REVOKED_ACCESS_KEYS;
  const prevUrl = process.env.PORTAL_SYNC_URL;
  const prevCfgPath = process.env.GPC_OFFICER_CONFIG_PATH;
  const prevFetch = globalThis.fetch;

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gpc-v201-del-"));
  const tmpCfgFile = path.join(tmpDir, "officer-config.json");

  try {
    process.env.PORTAL_SYNC_TOKEN = masterToken;
    process.env.REVOKED_ACCESS_KEYS = "GPC-03";

    // 1. Server /api/sync/delete rejects bad token (401), revoked seat (403), unsafe caseId (400)
    const badTokRes = await syncDeletePost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/delete", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": "wrong-token" },
        body: JSON.stringify({ caseId: "case_del_1" }),
      }),
    );
    assert.equal(badTokRes.status, 401);

    const revokedRes = await syncDeletePost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/delete", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": seat3Token },
        body: JSON.stringify({ caseId: "case_del_1" }),
      }),
    );
    assert.equal(revokedRes.status, 403);
    assert.equal((await revokedRes.json()).code, "ACCESS_KEY_REVOKED");

    const badIdRes = await syncDeletePost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/delete", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": seat2Token },
        body: JSON.stringify({ caseId: "../evil" }),
      }),
    );
    assert.equal(badIdRes.status, 400);

    // 2. Server /api/sync/delete deletes existing case AND returns idempotent 200 if already deleted
    await withIsolatedStore(async () => {
      await saveCase(makeSampleCase("case_del_sync_1"));
      assert.ok(await getCaseById("case_del_sync_1"));

      const delRes = await syncDeletePost(
        new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/delete", {
          method: "POST",
          headers: { "content-type": "application/json", "x-sync-token": seat2Token },
          body: JSON.stringify({ caseId: "case_del_sync_1", officerName: "พ.ต.ท. ทดสอบ" }),
        }),
      );
      assert.equal(delRes.status, 200);
      const delJson = await delRes.json();
      assert.equal(delJson.ok, true);
      assert.equal(delJson.deleted, true);
      assert.equal(delJson.syncedByKeyId, "GPC-02");
      assert.equal(await getCaseById("case_del_sync_1"), null);

      const repeatRes = await syncDeletePost(
        new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/delete", {
          method: "POST",
          headers: { "content-type": "application/json", "x-sync-token": seat2Token },
          body: JSON.stringify({ caseId: "case_del_sync_1" }),
        }),
      );
      assert.equal(repeatRes.status, 200);
      assert.equal((await repeatRes.json()).alreadyAbsent, true);
    });

    // 3. Offline tombstone persistence + automatic flush when internet reconnects!
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    process.env.GPC_OFFICER_CONFIG_PATH = tmpCfgFile;
    await fs.promises.writeFile(
      tmpCfgFile,
      JSON.stringify({
        officerName: "นิติกรทดสอบ",
        portalUrl: "https://gpc-drafter-web.vercel.app",
        syncToken: seat2Token,
        accessKeyId: "GPC-02",
        autoSyncOnDraft: true,
      }),
      "utf8",
    );

    await withIsolatedStore(async () => {
      await enqueueCaseDeleteSync("case_offline_del_9", "ผู้ร้องทดสอบ");
      assert.equal((await readPendingDeletes()).length, 1);

      // Simulate offline -> tombstone MUST stay queued!
      globalThis.fetch = (async () => {
        const err = new Error("fetch failed") as Error & { code?: string };
        err.code = "ENOTFOUND";
        throw err;
      }) as typeof fetch;

      const offlineStatus = await syncAllPendingCases({ timeoutMs: 2000 });
      assert.equal(offlineStatus.state, "offline");
      assert.equal(offlineStatus.pendingCount, 1);
      assert.equal((await readPendingDeletes()).length, 1);

      // Simulate online reconnect -> tombstone flushes to /api/sync/delete and clears to 0!
      const calledUrls: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        calledUrls.push(String(input));
        return new Response(
          JSON.stringify({ ok: true, caseId: "case_offline_del_9", deleted: true, deletedAt: new Date().toISOString() }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;

      const onlineStatus = await syncAllPendingCases({ timeoutMs: 2000 });
      assert.equal(onlineStatus.state, "synced");
      assert.equal(onlineStatus.pendingCount, 0);
      assert.equal((await readPendingDeletes()).length, 0);
      assert.ok(calledUrls.some((u) => u.endsWith("/api/sync/delete")));
    });
  } finally {
    globalThis.fetch = prevFetch;
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
    if (prevRevoked === undefined) delete process.env.REVOKED_ACCESS_KEYS;
    else process.env.REVOKED_ACCESS_KEYS = prevRevoked;
    if (prevUrl === undefined) delete process.env.PORTAL_SYNC_URL;
    else process.env.PORTAL_SYNC_URL = prevUrl;
    if (prevCfgPath === undefined) delete process.env.GPC_OFFICER_CONFIG_PATH;
    else process.env.GPC_OFFICER_CONFIG_PATH = prevCfgPath;
  }
});

test("1-Click Online OTA Auto-Update (v2.1.0): manifest validation, master-only publish, seat auth, standalone job dispatch", async () => {
  const { deriveSeatSyncToken } = await import("../src/lib/accessKey");
  const { verifyMasterSyncTokenOnly } = await import("../src/lib/localMode");
  const {
    buildOtaBundleBlobPath,
    isSafeOtaBlobPath,
    validateOtaManifest,
  } = await import("../src/lib/otaRelease");
  const { GET: syncReleaseGet, POST: syncReleasePost } = await import(
    "../src/app/api/sync/release/route"
  );
  const { GET: localUpdateGet, POST: localUpdatePost } = await import(
    "../src/app/api/local/update/route"
  );

  const masterToken = "master-secret-v210-ota-test";
  const seat1Token = deriveSeatSyncToken(masterToken, "GPC-01");
  const seat4Token = deriveSeatSyncToken(masterToken, "GPC-04");
  const fakeSha = "a".repeat(64);

  const prevVercel = process.env.VERCEL;
  const prevLocal = process.env.LOCAL_OFFICER_MODE;
  const prevTok = process.env.PORTAL_SYNC_TOKEN;
  const prevRevoked = process.env.REVOKED_ACCESS_KEYS;
  const prevDisableCloud = process.env.GPC_DRAFTER_DISABLE_CLOUD;
  const prevCfgPath = process.env.GPC_OFFICER_CONFIG_PATH;
  const prevStorePath = process.env.GPC_DRAFTER_STORE_PATH;
  const prevOtaScript = process.env.GPC_OTA_SCRIPT_PATH;
  const prevOtaSkip = process.env.GPC_OTA_SKIP_SPAWN;
  const prevFetch = globalThis.fetch;

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gpc-v210-ota-"));
  const tmpCfgFile = path.join(tmpDir, "officer-config.json");
  const tmpStoreFile = path.join(tmpDir, "data", "drafter-store.json");
  const tmpScriptFile = path.join(tmpDir, "apply-ota-update.ps1");

  try {
    process.env.PORTAL_SYNC_TOKEN = masterToken;
    process.env.REVOKED_ACCESS_KEYS = "GPC-04";
    process.env.GPC_DRAFTER_DISABLE_CLOUD = "1";

    // 1. Master-only token verification strictly rejects officer seat tokens
    assert.equal(verifyMasterSyncTokenOnly(masterToken).ok, true);
    assert.equal(verifyMasterSyncTokenOnly(seat1Token).ok, false);
    assert.equal(verifyMasterSyncTokenOnly("wrong").ok, false);

    // 2. Manifest & Blob path safety validation
    assert.equal(buildOtaBundleBlobPath("2.1.0"), "gpc-drafter/releases/app-v2.1.0.zip");
    assert.equal(isSafeOtaBlobPath("gpc-drafter/releases/app-v2.1.0.zip"), true);
    assert.equal(isSafeOtaBlobPath("gpc-drafter/releases/../evil.zip"), false);
    assert.equal(isSafeOtaBlobPath("other/app-v2.1.0.zip"), false);

    const validManifest = validateOtaManifest({
      version: "2.2.0",
      commitSha: "abcdef1",
      sha256: fakeSha,
      sizeBytes: 18_500_000,
      blobPathname: "gpc-drafter/releases/app-v2.2.0.zip",
      notes: "ปรับปรุงความเร็ว OCR",
      publishedAt: "2026-12-23T12:00:00.000Z",
    });
    assert.ok(validManifest);
    assert.equal(validManifest?.version, "2.2.0");
    assert.equal(validateOtaManifest({ ...validManifest, sha256: "short" }), null);
    assert.equal(validateOtaManifest({ ...validManifest, version: "bad" }), null);
    assert.equal(validateOtaManifest({ ...validManifest, blobPathname: "../etc/passwd" }), null);
    assert.equal(validateOtaManifest({ ...validManifest, sizeBytes: 999_999_999 }), null);

    // 3. /api/sync/release enforces seat auth on GET and master-only auth on POST
    const badGet = await syncReleaseGet(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/release", {
        headers: { "x-sync-token": "wrong" },
      }),
    );
    assert.equal(badGet.status, 401);

    const revokedGet = await syncReleaseGet(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/release", {
        headers: { "x-sync-token": seat4Token },
      }),
    );
    assert.equal(revokedGet.status, 403);
    assert.equal((await revokedGet.json()).code, "ACCESS_KEY_REVOKED");

    const okGetNoBlob = await syncReleaseGet(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/release", {
        headers: { "x-sync-token": seat1Token },
      }),
    );
    assert.equal(okGetNoBlob.status, 200);
    assert.equal((await okGetNoBlob.json()).available, false);

    const seatPostForbidden = await syncReleasePost(
      new NextRequest("https://gpc-drafter-web.vercel.app/api/sync/release", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sync-token": seat1Token },
        body: JSON.stringify({ action: "prepare_upload", version: "2.2.0", sizeBytes: 1000 }),
      }),
    );
    assert.equal(seatPostForbidden.status, 403);

    // 4. Local /api/local/update GET & POST in standalone mode writes verified ota-pending-job.json
    delete process.env.VERCEL;
    process.env.LOCAL_OFFICER_MODE = "1";
    process.env.GPC_OFFICER_CONFIG_PATH = tmpCfgFile;
    process.env.GPC_DRAFTER_STORE_PATH = tmpStoreFile;
    process.env.GPC_OTA_SCRIPT_PATH = tmpScriptFile;
    process.env.GPC_OTA_SKIP_SPAWN = "1";

    await fs.promises.mkdir(path.dirname(tmpStoreFile), { recursive: true });
    await fs.promises.writeFile(tmpScriptFile, "# mock ota script\n", "utf8");
    await fs.promises.writeFile(
      tmpCfgFile,
      JSON.stringify({
        officerName: "นิติกรทดสอบ OTA",
        portalUrl: "https://gpc-drafter-web.vercel.app",
        syncToken: seat1Token,
        accessKeyId: "GPC-01",
        autoSyncOnDraft: true,
      }),
      "utf8",
    );

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/health")) {
        return new Response(
          JSON.stringify({ ok: true, appVersion: "2.2.0", commitSha: "abcdef1" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/sync/release")) {
        const wantPresign = url.includes("presign=1");
        return new Response(
          JSON.stringify({
            ok: true,
            available: true,
            manifest: validManifest,
            ...(wantPresign
              ? { downloadUrl: "https://mock.blob.vercel-storage.com/app-v2.2.0.zip?sig=ok" }
              : {}),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const updGetRes = await localUpdateGet();
    assert.equal(updGetRes.status, 200);
    const updGetJson = await updGetRes.json();
    assert.equal(updGetJson.online, true);
    assert.equal(updGetJson.installMode, "standalone");
    assert.equal(updGetJson.otaAvailable, true);
    assert.equal(updGetJson.otaVersion, "2.2.0");
    assert.equal(updGetJson.updateAvailable, true);
    assert.equal(updGetJson.canAutoUpdate, true);

    const updPostRes = await localUpdatePost();
    assert.equal(updPostRes.status, 200);
    const updPostJson = await updPostRes.json();
    assert.equal(updPostJson.ok, true);
    assert.equal(updPostJson.mode, "ota");
    assert.equal(updPostJson.targetVersion, "2.2.0");

    const writtenJob = JSON.parse(
      await fs.promises.readFile(path.join(tmpDir, "data", "ota-pending-job.json"), "utf8"),
    );
    assert.equal(writtenJob.version, "2.2.0");
    assert.equal(writtenJob.sha256, fakeSha);
    assert.equal(
      writtenJob.downloadUrl,
      "https://mock.blob.vercel-storage.com/app-v2.2.0.zip?sig=ok",
    );
  } finally {
    globalThis.fetch = prevFetch;
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevLocal === undefined) delete process.env.LOCAL_OFFICER_MODE;
    else process.env.LOCAL_OFFICER_MODE = prevLocal;
    if (prevTok === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevTok;
    if (prevRevoked === undefined) delete process.env.REVOKED_ACCESS_KEYS;
    else process.env.REVOKED_ACCESS_KEYS = prevRevoked;
    if (prevDisableCloud === undefined) delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    else process.env.GPC_DRAFTER_DISABLE_CLOUD = prevDisableCloud;
    if (prevCfgPath === undefined) delete process.env.GPC_OFFICER_CONFIG_PATH;
    else process.env.GPC_OFFICER_CONFIG_PATH = prevCfgPath;
    if (prevStorePath === undefined) delete process.env.GPC_DRAFTER_STORE_PATH;
    else process.env.GPC_DRAFTER_STORE_PATH = prevStorePath;
    if (prevOtaScript === undefined) delete process.env.GPC_OTA_SCRIPT_PATH;
    else process.env.GPC_OTA_SCRIPT_PATH = prevOtaScript;
    if (prevOtaSkip === undefined) delete process.env.GPC_OTA_SKIP_SPAWN;
    else process.env.GPC_OTA_SKIP_SPAWN = prevOtaSkip;
  }
});

test("Native Thai Word OOXML, 8-Stage Official Decision Skeleton & Legal Proofreader Upgrades (v2.1.1)", async () => {
  // 1. New legal typo rules catch ดุลยพินิจ / เจตนารมย์ / ประสิทธิ์ภาพ / กฏบัตร / คำนินิจฉัย
  const typoSample =
    "การใช้ดุลยพินิจขัดเจตนารมย์และประสิทธิ์ภาพตามกฏบัตรในคำนินิจฉัยและคำวิจฉัย";
  const pr = proofreadText(typoSample);
  assert.ok(pr.issues.some((i) => i.found === "ดุลยพินิจ" && i.suggestion === "ดุลพินิจ"));
  assert.ok(pr.issues.some((i) => i.found === "เจตนารมย์" && i.suggestion === "เจตนารมณ์"));
  assert.ok(pr.issues.some((i) => i.found === "ประสิทธิ์ภาพ" && i.suggestion === "ประสิทธิภาพ"));
  assert.ok(pr.issues.some((i) => i.found === "กฏบัตร" && i.suggestion === "กฎบัตร"));
  const fixed = applySafeFixes(typoSample, false);
  assert.equal(fixed.text, "การใช้ดุลพินิจขัดเจตนารมณ์และประสิทธิภาพตามกฎบัตรในคำวินิจฉัยและคำวินิจฉัย");

  // 1b. Judicial neutrality & court-grade tone proofreader flags colloquial/adversarial wording without mutating verbatim quotes
  const nonNeutralSample =
    "ไม่มีประวัติด่างพร้อย มีเหตุผลหักล้างได้ดังนี้ การใช้ดุลพินิจโดยอำเภอใจเพื่อเอื้อประโยชน์แก่พวกพ้อง";
  const tonePr = proofreadText(nonNeutralSample);
  assert.equal(tonePr.summary.judicial_tone, 4);
  assert.ok(tonePr.issues.some((i) => i.type === "judicial_tone" && i.found === "ด่างพร้อย"));
  assert.ok(tonePr.issues.some((i) => i.type === "judicial_tone" && i.found === "หักล้างได้ดังนี้"));
  assert.ok(tonePr.issues.some((i) => i.type === "judicial_tone" && i.found === "โดยอำเภอใจ"));
  assert.ok(
    tonePr.issues.some((i) => i.type === "judicial_tone" && i.found === "เอื้อประโยชน์แก่พวกพ้อง"),
  );
  // applySafeFixes must NOT silently rewrite quoted party allegations
  assert.equal(applySafeFixes(nonNeutralSample, false).text, nonNeutralSample);

  // 2. Official 8-stage closing skeleton includes ข้อเท็จจริงรับฟังได้ว่า before meetingLine
  const sampleCase = makeSampleCase("case_native_thai_ooxml", {
    draftBlocks: [
      {
        id: "blk_thai_ooxml",
        documentId: null,
        blockType: "doc_section",
        title: "คำร้องทุกข์",
        content:
          "ผู้ร้องทุกข์มีหนังสือลงวันที่ ๒ ตุลาคม ๒๕๖๙ อ้างวุฒิบัตร CGIA และ พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๖๐ (๒) แต่งตั้งจำนวน ๒๘๑ ราย ต่อคู่กรณี ที่ ๑ และ ที่ ๒",
        isLocked: false,
        updatedBy: "tester",
        createdAt: "",
        updatedAt: "",
      },
    ],
  });
  const preview = assembleFullPreviewModel(sampleCase);
  assert.ok(preview.closingSkeleton.establishedFactsPlaceholder.startsWith("ข้อเท็จจริงรับฟังได้ว่า"));
  assert.ok(preview.closingSkeleton.issuesPlaceholder.includes("มาตรา ๔"));
  assert.ok(preview.closingSkeleton.lawPlaceholder.startsWith("พิเคราะห์แล้วเห็นว่า"));
  assert.ok(preview.closingSkeleton.factPlaceholder.startsWith("พิจารณาแล้วเห็นว่า"));

  // 3. Exported Word .docx carries native Microsoft Word Thai Complex Script, breaking rules & ECMA-376 order
  const out = await buildOfficialDecisionDocxBuffer(sampleCase);
  const zip = new PizZip(out.buffer);
  const stylesXml = zip.file("word/styles.xml")?.asText() || "";
  const settingsXml = zip.file("word/settings.xml")?.asText() || "";
  const docXml = zip.file("word/document.xml")?.asText() || "";

  assert.ok(stylesXml.includes('w:bidi="th-TH"'), "styles.xml must declare bidi th-TH");
  assert.ok(stylesXml.includes('w:cs="TH SarabunPSK"'), "styles.xml must set CS font to TH SarabunPSK");
  assert.ok(settingsXml.includes("<w:applyBreakingRules/>"), "settings.xml must enable applyBreakingRules");
  assert.ok(
    settingsXml.includes('<w:characterSpacingControl w:val="doNotCompress"/>'),
    "settings.xml must set doNotCompress",
  );
  assert.ok(settingsXml.includes('w:bidi="th-TH"'), "settings.xml must set themeFontLang bidi th-TH");
  assert.ok(settingsXml.includes('w:name="enableOpenTypeFeatures"'), "settings.xml must enable OpenType");

  // Thai runs have <w:cs/> & w:hint="cs" & w:bidi="th-TH", while Latin run CGIA does NOT carry <w:cs/>
  const cgiaRun = docXml.match(/<w:r>(?:(?!<\/w:r>).)*CGIA(?:(?!<\/w:r>).)*<\/w:r>/);
  assert.ok(cgiaRun, "Expected split Latin run for CGIA");
  assert.equal(cgiaRun[0].includes("<w:cs/>"), false, "Latin run CGIA must not carry <w:cs/>");

  const thaiRun = docXml.match(/<w:r>(?:(?!<\/w:r>).)*ข้อเท็จจริงรับฟังได้ว่า(?:(?!<\/w:r>).)*<\/w:r>/);
  assert.ok(thaiRun, "Expected Thai run for ข้อเท็จจริงรับฟังได้ว่า");
  assert.ok(thaiRun[0].includes("<w:cs/>"));
  assert.ok(thaiRun[0].includes('w:hint="cs"'));
  assert.ok(thaiRun[0].includes('w:bidi="th-TH"'));
  assert.ok(
    thaiRun[0].indexOf("<w:cs/>") < thaiRun[0].indexOf("<w:lang "),
    "<w:cs/> must precede <w:lang/> in <w:rPr>",
  );

  // Strict ECMA-376 <w:widowControl/> precedes <w:jc w:val="thaiDistribute"/>
  const pPrWithDistribute = docXml.match(/<w:pPr>(?:(?!<\/w:pPr>).)*thaiDistribute(?:(?!<\/w:pPr>).)*<\/w:pPr>/);
  assert.ok(pPrWithDistribute, "Expected paragraph with thaiDistribute");
  assert.ok(pPrWithDistribute[0].includes("<w:widowControl/>"));
  assert.ok(
    pPrWithDistribute[0].indexOf("<w:widowControl/>") < pPrWithDistribute[0].indexOf("thaiDistribute"),
    "<w:widowControl/> must precede <w:jc/> in <w:pPr>",
  );

  // Atomic NBSP inside date/statute/unit without gluing ลงวันที่ to day
  assert.ok(docXml.includes("ลงวันที่ ๒\u00A0ตุลาคม\u00A0๒๕๖๙"));
  assert.equal(docXml.includes("ลงวันที่\u00A0๒"), false);
  assert.ok(docXml.includes("พ.ศ.\u00A0๒๕๖๕"));
  assert.ok(docXml.includes("มาตรา\u00A0๖๐\u00A0(๒)"));
  assert.ok(docXml.includes("๒๘๑\u00A0ราย"));
  assert.ok(docXml.includes('w:fmt="thaiNumbers"'));
  assert.equal(docXml.includes("\u200B"), false);
});
