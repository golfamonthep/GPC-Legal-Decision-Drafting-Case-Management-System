/**
 * Shared pure case-mutation logic used identically by both the server API route
 * (`src/app/api/cases/[id]/route.ts`) and browser IndexedDB fallback (`src/components/browserCaseOps.ts`).
 * Eliminates dual-implementation drift (GPC-27) and enforces all domain safety invariants:
 * - GPC-04: Locked block protection + explicit unlock_block
 * - GPC-05: Atomic save_and_append_document (single version check, zero 409 self-conflict)
 * - GPC-10: Non-destructive numeric audit reconciliation preserving pages, OCR confidence & verified flags
 * - GPC-12: Document deletion handles linked draft blocks cleanly (delete or detach, respecting locks)
 * - GPC-13: Explicit confirm_block for officer verification of suggested procedural transitions
 */

import { appendDocumentToDraftPure, assembleFullPreviewModel } from "./draftComposer";
import {
  applySafeFixes,
  cleanDocumentBody,
  detectCrossDocDiscrepancies,
  extractDocMetadata,
  extractNumericAudits,
  parseThaiDateToIso,
  proofreadText,
  reconcileAuditsAfterEdit,
  toArabicDigits,
} from "./proofreader";
import {
  DECISION_STAGE_LABELS,
  DECISION_STAGE_ORDER,
  INTAKE_SLOT_CATALOG,
  type CrossDocDiscrepancy,
  type DecisionStageBlockType,
  type IntakeCase,
  type IntakeDocument,
  type IntakePageRecord,
  type IntakeSlotType,
  type RespondentEntry,
  type SynthesisMode,
  type SynthesisSummaryMetadata,
  type VerdictDirection,
} from "./types";
import type { OfficialPreviewModel } from "./draftComposer";

export class CaseActionError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.name = "CaseActionError";
    this.status = status;
    this.code = code;
  }
}

function makeId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function expectedCaseYearBe(c: IntakeCase): number {
  const m = toArabicDigits(c.decisionYearBe || "2569").match(/(\d{4})/);
  return m ? Number(m[1]) : 2569;
}

export function buildCaseBundle(c: IntakeCase): {
  case: IntakeCase;
  discrepancies: CrossDocDiscrepancy[];
  preview: OfficialPreviewModel;
  slotCatalog: typeof INTAKE_SLOT_CATALOG;
} {
  const allAudits = c.documents.flatMap((d) => d.numericAudits || []);
  const docTitles: Record<string, string> = {};
  for (const d of c.documents) {
    docTitles[d.id] = `${INTAKE_SLOT_CATALOG[d.slotType]?.short || d.slotType} (${d.originalFilename})`;
  }
  return {
    case: c,
    discrepancies: detectCrossDocDiscrepancies(allAudits, docTitles),
    preview: assembleFullPreviewModel(c),
    slotCatalog: INTAKE_SLOT_CATALOG,
  };
}

function applyDocumentUpdate(
  current: IntakeCase,
  body: Record<string, unknown>,
  now: string,
): { nextCase: IntakeCase; nextDoc: IntakeDocument } {
  const docId = String(body.docId || "");
  const target = current.documents.find((d) => d.id === docId);
  if (!target) throw new CaseActionError("ไม่พบเอกสารนี้", 404, "DOC_NOT_FOUND");

  const editedText = body.editedText !== undefined ? String(body.editedText) : target.editedText;
  const docDateText = body.docDateText !== undefined ? String(body.docDateText).trim() : target.docDateText;
  const numericAudits =
    body.editedText !== undefined
      ? reconcileAuditsAfterEdit(target, editedText, expectedCaseYearBe(current))
      : target.numericAudits;

  const nextDoc: IntakeDocument = {
    ...target,
    slotType: (body.slotType || target.slotType) as IntakeSlotType,
    respondentIndex:
      body.respondentIndex !== undefined ? Math.max(1, Number(body.respondentIndex)) : target.respondentIndex,
    respondentName:
      body.respondentName !== undefined ? String(body.respondentName).trim() : target.respondentName,
    representativeName:
      body.representativeName !== undefined ? String(body.representativeName).trim() : target.representativeName,
    roundNo: body.roundNo !== undefined ? Math.max(1, Number(body.roundNo)) : target.roundNo,
    docDateText,
    docDateSort: parseThaiDateToIso(docDateText),
    docNumber: body.docNumber !== undefined ? String(body.docNumber).trim() : target.docNumber,
    verbStyle: body.verbStyle === "คัดค้าน" ? "คัดค้าน" : body.verbStyle === "โต้แย้ง" ? "โต้แย้ง" : target.verbStyle,
    editedText,
    numericAudits,
    updatedAt: now,
  };

  return {
    nextDoc,
    nextCase: {
      ...current,
      documents: current.documents.map((d) => (d.id === docId ? nextDoc : d)),
    },
  };
}

export function applyCaseAction(
  current: IntakeCase,
  body: Record<string, unknown>,
  actor: string,
): {
  updated: IntakeCase;
  extra: Record<string, unknown>;
  auditDetail: string;
} {
  const action = String(body?.action || "update_meta");
  const now = new Date().toISOString();
  let updated: IntakeCase = current;
  let extra: Record<string, unknown> = {};
  let auditDetail = "";

  if (action === "update_meta") {
    const rawR = Array.isArray(body.respondents) ? body.respondents : null;
    const respondents: RespondentEntry[] = rawR
      ? rawR
          .map((r: unknown, idx: number) => {
            const obj = typeof r === "string" ? { name: r } : (r as { name?: string; representative?: string });
            return {
              index: idx + 1,
              name: String(obj?.name || "").trim(),
              representative: String(obj?.representative || "").trim(),
            };
          })
          .filter((r: RespondentEntry) => Boolean(r.name))
      : current.respondents;

    updated = {
      ...current,
      title: body.title !== undefined ? String(body.title).trim() : current.title,
      petitionerName:
        body.petitionerName !== undefined ? String(body.petitionerName).trim() : current.petitionerName,
      petitionerPosition:
        body.petitionerPosition !== undefined ? String(body.petitionerPosition).trim() : current.petitionerPosition,
      blackNumber: body.blackNumber !== undefined ? String(body.blackNumber).trim() : current.blackNumber,
      redNumber: body.redNumber !== undefined ? String(body.redNumber).trim() : current.redNumber,
      subject: body.subject !== undefined ? String(body.subject).trim() : current.subject,
      decisionMonthText:
        body.decisionMonthText !== undefined ? String(body.decisionMonthText).trim() : current.decisionMonthText,
      decisionYearBe:
        body.decisionYearBe !== undefined ? String(body.decisionYearBe).trim() : current.decisionYearBe,
      meetingNo: body.meetingNo !== undefined ? String(body.meetingNo).trim() : current.meetingNo,
      meetingDateText:
        body.meetingDateText !== undefined ? String(body.meetingDateText).trim() : current.meetingDateText,
      masterCaseId:
        body.masterCaseId !== undefined ? String(body.masterCaseId).trim() || undefined : current.masterCaseId,
      analysisJobId:
        body.analysisJobId !== undefined ? String(body.analysisJobId).trim() || undefined : current.analysisJobId,
      respondents,
      updatedBy: actor,
    };
    auditDetail = `แก้ไขข้อมูลหัวเรื่องสำนวน ${updated.petitionerName}`;
  } else if (action === "add_document") {
    const slotType = String(body.slotType || "complaint") as IntakeSlotType;
    if (!INTAKE_SLOT_CATALOG[slotType]) {
      throw new CaseActionError("ประเภทกล่องเอกสารไม่ถูกต้อง", 400);
    }
    const docId = makeId("doc");
    const pages: IntakePageRecord[] = Array.isArray(body.pages) ? (body.pages as IntakePageRecord[]) : [];
    const rawText = String(body.rawText ?? pages.map((p) => p.text).filter(Boolean).join("\n\n"));
    const trimBoilerplate = body.trimBoilerplate !== false;
    const cleanedText = cleanDocumentBody(rawText, trimBoilerplate);
    const meta = extractDocMetadata(rawText);
    const docDateText = String(body.docDateText || meta.docDateText || "").trim();
    const docNumber = String(body.docNumber || meta.docNumber || "").trim();
    const numericAudits = extractNumericAudits(docId, pages, expectedCaseYearBe(current));
    const droppedCount = pages.reduce((sum, p) => sum + Number(p.droppedCount || 0), 0);
    const blankPageCount = pages.filter((p) => p.blankPage || !String(p.text || "").trim()).length;
    const rawConf = body.avgConfidence;
    const avgConfidence =
      rawConf === null || rawConf === undefined || !Number.isFinite(Number(rawConf))
        ? null
        : Number(rawConf);

    const newDoc: IntakeDocument = {
      id: docId,
      slotType,
      respondentIndex: Math.max(1, Number(body.respondentIndex || 1)),
      respondentName: String(body.respondentName || "").trim(),
      representativeName: String(body.representativeName || "").trim(),
      roundNo: Math.max(1, Number(body.roundNo || INTAKE_SLOT_CATALOG[slotType].defaultRound)),
      docDateText,
      docDateSort: parseThaiDateToIso(docDateText),
      docNumber,
      verbStyle: body.verbStyle === "คัดค้าน" ? "คัดค้าน" : "โต้แย้ง",
      originalFilename: String(body.originalFilename || "document.pdf"),
      pageCount: Math.max(1, pages.length || Number(body.pageCount || 1)),
      ocrEngine: String(body.ocrEngine || "OpenThai 2.2 OCR"),
      avgConfidence,
      confidenceUnknown: Boolean(body.confidenceUnknown) || avgConfidence === null,
      droppedCount,
      blankPageCount,
      trimBoilerplate,
      rawText,
      cleanedText,
      editedText: cleanedText,
      isInDraft: false,
      pages,
      numericAudits,
      uploadedBy: actor,
      createdAt: now,
      updatedAt: now,
    };
    updated = {
      ...current,
      subject: current.subject || (slotType === "complaint" ? meta.subject : ""),
      petitionerPosition:
        current.petitionerPosition || (slotType === "complaint" ? meta.petitionerPosition : ""),
      documents: [...current.documents, newDoc],
      updatedBy: actor,
    };
    extra = { document: newDoc, proofread: proofreadText(cleanedText) };
    auditDetail = `อัปโหลด ${INTAKE_SLOT_CATALOG[slotType].short}: ${newDoc.originalFilename} (${newDoc.pageCount} หน้า)`;
  } else if (action === "update_document") {
    const { nextCase, nextDoc } = applyDocumentUpdate(current, body, now);
    updated = { ...nextCase, updatedBy: actor };
    extra = { document: nextDoc, proofread: proofreadText(nextDoc.editedText) };
  } else if (action === "save_and_append_document") {
    // GPC-05: Atomic save + audit recalculation + append under a single version!
    const { nextCase, nextDoc } = applyDocumentUpdate(current, body, now);
    const ignoreAlerts = Boolean(body.ignoreAlerts);
    const unverifiedAlerts = nextDoc.numericAudits.filter(
      (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
    ).length;
    if (unverifiedAlerts > 0 && !ignoreAlerts) {
      // Save the review edits cleanly and return `needs_alert_confirm` so client shows Safety Guard on fresh text!
      updated = { ...nextCase, updatedBy: actor };
      extra = {
        document: nextDoc,
        proofread: proofreadText(nextDoc.editedText),
        appendAction: "needs_alert_confirm",
        alertCount: unverifiedAlerts,
        message: `บันทึกข้อความแล้ว แต่พบจุดตัวเลขที่ยังไม่ยืนยัน ${unverifiedAlerts} จุด กรุณาตรวจก่อนนำเข้า`,
      };
      auditDetail = `บันทึกข้อความตรวจทาน (พบตัวเลขแจ้งเตือน ${unverifiedAlerts} จุด)`;
    } else {
      const res = appendDocumentToDraftPure(
        { ...nextCase, updatedBy: actor },
        nextDoc.id,
        Boolean(body.replaceExisting),
        actor,
      );
      if (res.action === "locked_block") {
        throw new CaseActionError(res.message, 409, "BLOCK_LOCKED");
      }
      updated = res.caseData;
      extra = {
        document: nextDoc,
        proofread: proofreadText(nextDoc.editedText),
        appendAction: res.action,
        message: res.message,
      };
      auditDetail = `บันทึกและนำเอกสารเข้าฉบับร่าง (${res.action})`;
    }
  } else if (action === "autofix_document") {
    const docId = String(body.docId || "");
    const target = current.documents.find((d) => d.id === docId);
    if (!target) throw new CaseActionError("ไม่พบเอกสารนี้", 404, "DOC_NOT_FOUND");
    const sourceTxt = body.text !== undefined ? String(body.text) : target.editedText;
    const fixed = applySafeFixes(sourceTxt, body.convertThaiDigits !== false);
    const numericAudits = reconcileAuditsAfterEdit(target, fixed.text, expectedCaseYearBe(current));
    const nextDoc: IntakeDocument = { ...target, editedText: fixed.text, numericAudits, updatedAt: now };
    updated = {
      ...current,
      documents: current.documents.map((d) => (d.id === docId ? nextDoc : d)),
      updatedBy: actor,
    };
    extra = { document: nextDoc, changes: fixed.changes, proofread: proofreadText(fixed.text) };
  } else if (action === "verify_audit") {
    const docId = String(body.docId || "");
    const auditId = String(body.auditId || "");
    const verified = Boolean(body.verified);
    updated = {
      ...current,
      documents: current.documents.map((d) =>
        d.id === docId
          ? { ...d, numericAudits: d.numericAudits.map((a) => (a.id === auditId ? { ...a, verified } : a)) }
          : d,
      ),
      updatedBy: actor,
    };
  } else if (action === "verify_all_audits") {
    const docId = String(body.docId || "");
    const verified = body.verified !== false;
    updated = {
      ...current,
      documents: current.documents.map((d) =>
        d.id === docId ? { ...d, numericAudits: d.numericAudits.map((a) => ({ ...a, verified })) } : d,
      ),
      updatedBy: actor,
    };
  } else if (action === "delete_document") {
    // GPC-12: Never leave stale deleted-document text silently in draft/Word!
    const docId = String(body.docId || "");
    const target = current.documents.find((d) => d.id === docId);
    if (!target) throw new CaseActionError("ไม่พบเอกสารนี้", 404, "DOC_NOT_FOUND");

    const blockMode = body.blockMode === "detach_blocks" ? "detach_blocks" : "delete_blocks";
    const forceDeleteLocked = Boolean(body.forceDeleteLocked);
    const linkedBlocks = current.draftBlocks.filter((b) => b.documentId === docId);
    const hasLockedLinked = linkedBlocks.some((b) => b.isLocked);

    if (blockMode === "delete_blocks" && hasLockedLinked && !forceDeleteLocked) {
      throw new CaseActionError(
        "เอกสารนี้มีบล็อกที่นิติกรแก้ไขและล็อกไว้ในฉบับร่าง กรุณายืนยันว่าจะลบบล็อกที่ล็อกด้วย หรือแยกเก็บเป็นข้อความอิสระ",
        409,
        "LINKED_BLOCK_LOCKED",
      );
    }

    const nextBlocks =
      blockMode === "detach_blocks"
        ? current.draftBlocks.map((b) =>
            b.documentId === docId
              ? {
                  ...b,
                  documentId: null,
                  title: b.title.includes("(แยกจากเอกสารที่ลบ)") ? b.title : `${b.title} (แยกจากเอกสารที่ลบ)`,
                  updatedBy: actor,
                  updatedAt: now,
                }
              : b,
          )
        : current.draftBlocks.filter((b) => b.documentId !== docId);

    updated = {
      ...current,
      documents: current.documents.filter((d) => d.id !== docId),
      draftBlocks: nextBlocks,
      updatedBy: actor,
    };
    extra = {
      deletedDocId: docId,
      affectedBlocks: linkedBlocks.length,
      blockMode,
    };
    auditDetail = `ลบเอกสาร ${target.originalFilename} (${blockMode === "detach_blocks" ? "แยกเก็บบล็อกอิสระ" : `ลบบล็อกเชื่อม ${linkedBlocks.length} ส่วน`})`;
  } else if (action === "append_to_draft") {
    const res = appendDocumentToDraftPure(
      current,
      String(body.docId || ""),
      Boolean(body.replaceExisting),
      actor,
    );
    if (res.action === "locked_block") {
      throw new CaseActionError(res.message, 409, "BLOCK_LOCKED");
    }
    updated = res.caseData;
    extra = { appendAction: res.action, message: res.message };
    auditDetail = `นำเอกสารต่อท้ายฉบับร่าง (${res.action})`;
  } else if (action === "unlock_block") {
    const blockId = String(body.blockId || "");
    const target = current.draftBlocks.find((b) => b.id === blockId);
    if (!target) throw new CaseActionError("ไม่พบบล็อกนี้ในฉบับร่าง", 404);
    updated = {
      ...current,
      draftBlocks: current.draftBlocks.map((b) =>
        b.id === blockId ? { ...b, isLocked: false, updatedBy: actor, updatedAt: now } : b,
      ),
      updatedBy: actor,
    };
    auditDetail = `ปลดล็อกบล็อก ${target.title}`;
  } else if (action === "confirm_block") {
    // GPC-13: Officer explicitly confirms a suggested procedural transition block
    const blockId = String(body.blockId || "");
    const target = current.draftBlocks.find((b) => b.id === blockId);
    if (!target) throw new CaseActionError("ไม่พบบล็อกนี้ในฉบับร่าง", 404);
    updated = {
      ...current,
      draftBlocks: current.draftBlocks.map((b) =>
        b.id === blockId
          ? {
              ...b,
              pendingConfirmation: false,
              title: b.title.replace(/^ข้อเสนอข้อความเชื่อม:\s*/, "กระบวนพิจารณา: ").replace(/\s*\(รอยืนยัน\)$/, ""),
              content: body.content !== undefined ? String(body.content) : b.content,
              isLocked: true,
              updatedBy: actor,
              updatedAt: now,
            }
          : b,
      ),
      updatedBy: actor,
    };
    auditDetail = `ยืนยันข้อความกระบวนพิจารณา ${blockId}`;
  } else if (action === "update_block") {
    const blockId = String(body.blockId || "");
    updated = {
      ...current,
      draftBlocks: current.draftBlocks.map((b) =>
        b.id === blockId
          ? {
              ...b,
              content: body.content !== undefined ? String(body.content) : b.content,
              title: body.title !== undefined ? String(body.title) : b.title,
              isLocked: body.isLocked !== undefined ? Boolean(body.isLocked) : true,
              pendingConfirmation:
                body.pendingConfirmation !== undefined ? Boolean(body.pendingConfirmation) : false,
              updatedBy: actor,
              updatedAt: now,
            }
          : b,
      ),
      updatedBy: actor,
    };
    auditDetail = `แก้ไขและล็อกบล็อก ${blockId}`;
  } else if (action === "add_block") {
    updated = {
      ...current,
      draftBlocks: [
        ...current.draftBlocks,
        {
          id: makeId("blk"),
          documentId: null,
          blockType: "transition",
          title: String(body.title || "ข้อความกระบวนพิจารณา"),
          content: String(body.content || ""),
          isLocked: true,
          pendingConfirmation: false,
          updatedBy: actor,
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedBy: actor,
    };
  } else if (action === "delete_block") {
    const blockId = String(body.blockId || "");
    const target = current.draftBlocks.find((b) => b.id === blockId);
    const nextBlocks = current.draftBlocks.filter((b) => b.id !== blockId);
    const nextDocs = target?.documentId
      ? current.documents.map((d) =>
          d.id === target.documentId &&
          !nextBlocks.some((b) => b.documentId === d.id && b.blockType === "doc_section")
            ? { ...d, isInDraft: false }
            : d,
        )
      : current.documents;
    updated = { ...current, documents: nextDocs, draftBlocks: nextBlocks, updatedBy: actor };
  } else if (action === "reorder_documents") {
    const rawIds: string[] = Array.isArray(body.docIds) ? body.docIds.map(String) : [];
    const seen = new Set<string>();
    const uniqueIds: string[] = [];
    for (const did of rawIds) {
      if (!seen.has(did)) {
        seen.add(did);
        uniqueIds.push(did);
      }
    }
    const byDocId = new Map(current.documents.map((d) => [d.id, d]));
    const orderedDocs = uniqueIds
      .map((did) => byDocId.get(did))
      .filter((d): d is IntakeDocument => Boolean(d));
    const remainingDocs = current.documents.filter((d) => !seen.has(d.id));
    const nextDocs = [...orderedDocs, ...remainingDocs];

    // Reorder linked doc_section blocks in-place across their draft slot positions so A4 Preview & Word (.docx)
    // automatically match the new document order while preserving locked edits and manual/transition blocks!
    const docOrderMap = new Map(nextDocs.map((d, idx) => [d.id, idx]));
    const linkedIndices: number[] = [];
    const linkedBlocks: typeof current.draftBlocks = [];
    current.draftBlocks.forEach((b, idx) => {
      if (b.blockType === "doc_section" && b.documentId && docOrderMap.has(b.documentId)) {
        linkedIndices.push(idx);
        linkedBlocks.push(b);
      }
    });
    const sortedLinkedBlocks = [...linkedBlocks].sort((a, b) => {
      const oa = a.documentId ? (docOrderMap.get(a.documentId) ?? 9999) : 9999;
      const ob = b.documentId ? (docOrderMap.get(b.documentId) ?? 9999) : 9999;
      return oa - ob;
    });
    const nextBlocks = [...current.draftBlocks];
    linkedIndices.forEach((slotIdx, i) => {
      nextBlocks[slotIdx] = sortedLinkedBlocks[i];
    });

    updated = {
      ...current,
      documents: nextDocs,
      draftBlocks: nextBlocks,
      updatedBy: actor,
    };
    extra = { reorderedDocCount: nextDocs.length, reorderedBlockCount: sortedLinkedBlocks.length };
    auditDetail = `จัดลำดับเอกสารในสำนวนใหม่ (${nextDocs.length} ฉบับ · อัปเดตลำดับฉบับร่างและ Word ${sortedLinkedBlocks.length} ส่วน)`;
  } else if (action === "apply_synthesis_blocks") {
    const incomingStages = Array.isArray(body.stages)
      ? (body.stages as Array<{
          blockType: DecisionStageBlockType;
          title?: string;
          content: string;
        }>)
      : [];
    if (!incomingStages.length) {
      throw new CaseActionError("ไม่พบข้อมูลส่วนคำวินิจฉัยที่จะบันทึก", 400);
    }
    const mode = (body.mode as SynthesisMode) || "rule_free";
    const verdictDirection = body.verdictDirection as VerdictDirection | undefined;
    const summary = body.summary as SynthesisSummaryMetadata | undefined;

    const stageSet = new Set<string>(DECISION_STAGE_ORDER);
    const nextBlocks = [...current.draftBlocks];
    const skippedLocked: string[] = [];
    let appliedCount = 0;

    for (const item of incomingStages) {
      if (!stageSet.has(item.blockType)) continue;
      const content = String(item.content || "").trim();
      if (!content) continue;
      const title =
        String(item.title || "").trim() || DECISION_STAGE_LABELS[item.blockType] || item.blockType;

      const existingIdx = nextBlocks.findIndex((b) => b.blockType === item.blockType);
      if (existingIdx >= 0) {
        const existing = nextBlocks[existingIdx];
        if (existing.isLocked) {
          skippedLocked.push(title);
          continue;
        }
        nextBlocks[existingIdx] = {
          ...existing,
          title,
          previousContent: existing.content,
          previousUpdatedAt: existing.updatedAt,
          content,
          synthesizedByEngine: true,
          synthesisMode: mode,
          updatedBy: actor,
          updatedAt: now,
        };
        appliedCount += 1;
      } else {
        nextBlocks.push({
          id: makeId("blk"),
          documentId: null,
          blockType: item.blockType,
          title,
          content,
          isLocked: false,
          synthesizedByEngine: true,
          synthesisMode: mode,
          updatedBy: actor,
          createdAt: now,
          updatedAt: now,
        });
        appliedCount += 1;
      }
    }

    // Keep decision stage blocks neatly grouped after narrative blocks in canonical 8-stage order
    const narrative = nextBlocks.filter((b) => !stageSet.has(b.blockType));
    const orderedDecision = DECISION_STAGE_ORDER.flatMap((st) =>
      nextBlocks.filter((b) => b.blockType === st),
    );

    updated = {
      ...current,
      draftBlocks: [...narrative, ...orderedDecision],
      verdictDirection: verdictDirection || current.verdictDirection,
      lastSynthesisSummary: summary || current.lastSynthesisSummary,
      updatedBy: actor,
    };
    extra = { appliedCount, skippedLocked };
    auditDetail = `สังเคราะห์ร่างคำวินิจฉัย ๘ ขั้นตอน (${appliedCount} ส่วน${skippedLocked.length ? ` · ข้ามบล็อกที่ล็อกไว้ ${skippedLocked.length} ส่วน` : ""})`;
  } else if (action === "reorder_blocks") {
    const ids: string[] = Array.isArray(body.blockIds) ? body.blockIds.map(String) : [];
    const byId = new Map(current.draftBlocks.map((b) => [b.id, b]));
    const ordered = ids.map((bid) => byId.get(bid)).filter((b): b is NonNullable<typeof b> => Boolean(b));
    const remaining = current.draftBlocks.filter((b) => !ids.includes(b.id));
    updated = { ...current, draftBlocks: [...ordered, ...remaining], updatedBy: actor };
  } else {
    throw new CaseActionError(`ไม่รองรับคำสั่ง ${action}`, 400);
  }

  return { updated, extra, auditDetail };
}
