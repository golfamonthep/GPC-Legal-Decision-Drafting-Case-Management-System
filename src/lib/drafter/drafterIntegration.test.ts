import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { deriveSeatSyncToken } from "./accessKey";
import { applyCaseAction, buildCaseBundle } from "./caseActions";
import { deleteCaseById, getCaseById, getStorageBackend, listCases, saveCase } from "./db";
import { buildOfficialDecisionDocxBuffer } from "./docxExporter";
import { DEFAULT_PORTAL_URL, verifyMasterSyncTokenOnly, verifySyncToken } from "./localMode";
import { DEFAULT_COMMITTEE_MEMBERS, type IntakeCase } from "./types";

test("Master Drafter uses unified Master portal URL and ignores Master Prisma DATABASE_URL", async () => {
  assert.equal(DEFAULT_PORTAL_URL, "https://pmspc-pol-gen-wichean.vercel.app");

  const prevDb = process.env.DATABASE_URL;
  const prevDrafterDb = process.env.DRAFTER_DATABASE_URL;
  const prevBlob = process.env.BLOB_READ_WRITE_TOKEN;
  const prevDisable = process.env.GPC_DRAFTER_DISABLE_CLOUD;
  const prevVercel = process.env.VERCEL;
  try {
    process.env.DATABASE_URL = "postgresql://user:pass@db.example.com:5432/master";
    delete process.env.DRAFTER_DATABASE_URL;
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    delete process.env.VERCEL;

    // Critical anti-split-brain invariant: Master's Prisma DATABASE_URL must NOT override shared Vercel Blob
    const backend = await getStorageBackend();
    assert.equal(backend, "vercel_blob");
  } finally {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevDrafterDb === undefined) delete process.env.DRAFTER_DATABASE_URL;
    else process.env.DRAFTER_DATABASE_URL = prevDrafterDb;
    if (prevBlob === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = prevBlob;
    if (prevDisable === undefined) delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    else process.env.GPC_DRAFTER_DISABLE_CLOUD = prevDisable;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test("Seat token v2.GPC-XX verification, revocation, and master-only OTA guard work identically on Master", () => {
  const prevToken = process.env.PORTAL_SYNC_TOKEN;
  const prevRevoked = process.env.REVOKED_ACCESS_KEYS;
  try {
    process.env.PORTAL_SYNC_TOKEN = "master-secret-token-for-test-123456";
    process.env.REVOKED_ACCESS_KEYS = "GPC-07";

    const seat01 = deriveSeatSyncToken(process.env.PORTAL_SYNC_TOKEN, "GPC-01");
    const seat07 = deriveSeatSyncToken(process.env.PORTAL_SYNC_TOKEN, "GPC-07");

    const okSeat = verifySyncToken(seat01);
    assert.equal(okSeat.ok, true);
    assert.equal(okSeat.keyId, "GPC-01");

    const revokedSeat = verifySyncToken(seat07);
    assert.equal(revokedSeat.ok, false);
    assert.equal(revokedSeat.revoked, true);
    assert.equal(revokedSeat.keyId, "GPC-07");

    // Seat token must NEVER pass master-only OTA publish gate
    assert.equal(verifyMasterSyncTokenOnly(seat01).ok, false);
    assert.equal(verifyMasterSyncTokenOnly(process.env.PORTAL_SYNC_TOKEN).ok, true);
  } finally {
    if (prevToken === undefined) delete process.env.PORTAL_SYNC_TOKEN;
    else process.env.PORTAL_SYNC_TOKEN = prevToken;
    if (prevRevoked === undefined) delete process.env.REVOKED_ACCESS_KEYS;
    else process.env.REVOKED_ACCESS_KEYS = prevRevoked;
  }
});

test("Local Drafter store CRUD, masterCaseId cross-link, and native Thai Word (.docx) export work end-to-end", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "gpc-master-drafter-"));
  const prevStore = process.env.GPC_DRAFTER_STORE_PATH;
  const prevDisable = process.env.GPC_DRAFTER_DISABLE_CLOUD;
  try {
    process.env.GPC_DRAFTER_STORE_PATH = path.join(tmpDir, "drafter-store.json");
    process.env.GPC_DRAFTER_DISABLE_CLOUD = "1";

    const now = new Date().toISOString();
    const draftCase: IntakeCase = {
      id: "case_master_merge_01",
      version: 0,
      title: "พันตำรวจโท ทดสอบ รวมเว็บ",
      petitionerName: "พันตำรวจโท ทดสอบ รวมเว็บ",
      petitionerPosition: "สว.",
      blackNumber: "รท. 99/2569",
      redNumber: "",
      subject: "ร้องทุกข์คำสั่งแต่งตั้งข้าราชการตำรวจ",
      decisionMonthText: "ธันวาคม",
      decisionYearBe: "๒๕๖๙",
      meetingNo: "๑๐/๒๕๖๙",
      meetingDateText: "๒๕ ธันวาคม ๒๕๖๙",
      respondents: [{ index: 1, name: "ผู้บัญชาการตำรวจแห่งชาติ" }],
      committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
      documents: [],
      draftBlocks: [],
      exports: [],
      masterCaseId: "master_prisma_case_123",
      createdBy: "test",
      updatedBy: "test",
      syncSource: "portal",
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveCase(draftCase);
    assert.equal(saved.version, 1);
    assert.equal(saved.masterCaseId, "master_prisma_case_123");

    const listed = await listCases("ทดสอบ");
    assert.equal(listed.cases.length, 1);
    assert.equal(listed.cases[0].masterCaseId, "master_prisma_case_123");

    const patched = applyCaseAction(
      saved,
      {
        action: "add_block",
        title: "คำร้องทุกข์",
        content: "ผู้ร้องทุกข์ร้องทุกข์ว่าไม่ได้รับความเป็นธรรมในการแต่งตั้งตามมาตรา ๘๒ แห่ง พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕",
      },
      "tester",
    );
    const saved2 = await saveCase(patched.updated, saved.version);
    assert.equal(saved2.draftBlocks.length, 1);

    const bundle = buildCaseBundle(saved2);
    assert.ok(bundle.preview.closingSkeleton.establishedFactsPlaceholder.includes("ข้อเท็จจริงรับฟังได้ว่า"));

    const docx = await buildOfficialDecisionDocxBuffer(saved2);
    assert.ok(docx.buffer.length > 5_000);
    assert.ok(docx.filename.endsWith(".docx"));

    assert.equal(await deleteCaseById(saved2.id), true);
    assert.equal(await getCaseById(saved2.id), null);
  } finally {
    if (prevStore === undefined) delete process.env.GPC_DRAFTER_STORE_PATH;
    else process.env.GPC_DRAFTER_STORE_PATH = prevStore;
    if (prevDisable === undefined) delete process.env.GPC_DRAFTER_DISABLE_CLOUD;
    else process.env.GPC_DRAFTER_DISABLE_CLOUD = prevDisable;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
