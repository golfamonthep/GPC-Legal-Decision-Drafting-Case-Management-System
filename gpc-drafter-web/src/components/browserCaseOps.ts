"use client";

import { appendDocumentToDraftPure, assembleFullPreviewModel } from "@/lib/draftComposer";
import {
  applySafeFixes,
  cleanDocumentBody,
  detectCrossDocDiscrepancies,
  extractDocMetadata,
  extractNumericAudits,
  parseThaiDateToIso,
  toArabicDigits,
} from "@/lib/proofreader";
import {
  DEFAULT_COMMITTEE_MEMBERS,
  INTAKE_SLOT_CATALOG,
  type CrossDocDiscrepancy,
  type IntakeCase,
  type IntakeCaseSummary,
  type IntakeDocument,
  type IntakePageRecord,
  type IntakeSlotType,
  type RespondentEntry,
} from "@/lib/types";
import type { OfficialPreviewModel } from "@/lib/draftComposer";
import {
  deleteBrowserCase,
  getBrowserCase,
  listBrowserCases,
  saveBrowserCase,
} from "./pdfClientProcessor";

function makeClientId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function summarizeBrowserCase(c: IntakeCase): IntakeCaseSummary {
  const pendingAlerts = (c.documents || []).reduce(
    (sum, d) =>
      sum +
      (d.numericAudits || []).filter(
        (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
      ).length,
    0,
  );
  return {
    id: c.id,
    version: c.version || 1,
    petitionerName: c.petitionerName,
    blackNumber: c.blackNumber,
    subject: c.subject,
    docCount: (c.documents || []).length,
    draftedDocCount: (c.documents || []).filter((d) => d.isInDraft).length,
    blockCount: (c.draftBlocks || []).length,
    pendingAlerts,
    createdBy: c.createdBy || "",
    updatedBy: c.updatedBy || "",
    updatedAt: c.updatedAt,
  };
}

export function buildBrowserBundle(c: IntakeCase): {
  case: IntakeCase;
  discrepancies: CrossDocDiscrepancy[];
  preview: OfficialPreviewModel;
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
  };
}

export async function listBrowserCaseSummaries(q = ""): Promise<IntakeCaseSummary[]> {
  const all = await listBrowserCases();
  const needle = q.trim().toLowerCase();
  const filtered = needle
    ? all.filter(
        (c) =>
          c.petitionerName.toLowerCase().includes(needle) ||
          c.blackNumber.toLowerCase().includes(needle) ||
          c.subject.toLowerCase().includes(needle),
      )
    : all;
  return filtered.map(summarizeBrowserCase);
}

export async function createBrowserCase(payload: {
  petitionerName: string;
  title?: string;
  petitionerPosition?: string;
  blackNumber?: string;
  redNumber?: string;
  subject?: string;
  decisionMonthText?: string;
  decisionYearBe?: string;
  meetingNo?: string;
  meetingDateText?: string;
  respondents?: Array<{ name: string; representative?: string }>;
}): Promise<IntakeCase> {
  const now = new Date().toISOString();
  const respondents: RespondentEntry[] = (payload.respondents || [])
    .map((r, i) => ({
      index: i + 1,
      name: (r.name || "").trim(),
      representative: (r.representative || "").trim(),
    }))
    .filter((r) => Boolean(r.name));
  const item: IntakeCase = {
    id: makeClientId("case"),
    version: 1,
    title: (payload.title || payload.petitionerName).trim(),
    petitionerName: payload.petitionerName.trim(),
    petitionerPosition: (payload.petitionerPosition || "").trim(),
    blackNumber: (payload.blackNumber || "").trim(),
    redNumber: (payload.redNumber || "").trim(),
    subject: (payload.subject || "").trim(),
    decisionMonthText: (payload.decisionMonthText || "").trim(),
    decisionYearBe: (payload.decisionYearBe || "๒๕๖๙").trim(),
    meetingNo: (payload.meetingNo || "").trim(),
    meetingDateText: (payload.meetingDateText || "").trim(),
    respondents,
    committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
    documents: [],
    draftBlocks: [],
    exports: [],
    createdBy: "local",
    updatedBy: "local",
    createdAt: now,
    updatedAt: now,
  };
  return saveBrowserCase(item);
}

export async function patchBrowserCase(
  caseId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const current = await getBrowserCase(caseId);
  if (!current) throw new Error("ไม่พบงานสำนวนนี้ในหน่วยความจำเครื่อง");
  const action = String(body.action || "update_meta");
  const now = new Date().toISOString();
  const yrMatch = toArabicDigits(current.decisionYearBe || "2569").match(/(\d{4})/);
  const expectedYr = yrMatch ? Number(yrMatch[1]) : 2569;

  let updated: IntakeCase = current;
  let extra: Record<string, unknown> = {};

  if (action === "update_meta") {
    const rawR = Array.isArray(body.respondents) ? body.respondents : null;
    const respondents: RespondentEntry[] = rawR
      ? rawR
          .map((r: unknown, i: number) => {
            const obj = typeof r === "string" ? { name: r } : (r as { name?: string; representative?: string });
            return {
              index: i + 1,
              name: String(obj?.name || "").trim(),
              representative: String(obj?.representative || "").trim(),
            };
          })
          .filter((r) => Boolean(r.name))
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
      respondents,
    };
  } else if (action === "add_document") {
    const slotType = String(body.slotType || "complaint") as IntakeSlotType;
    const docId = makeClientId("doc");
    const pages = (Array.isArray(body.pages) ? body.pages : []) as IntakePageRecord[];
    const rawText = String(body.rawText || pages.map((p) => p.text).filter(Boolean).join("\n\n"));
    const trimBoilerplate = body.trimBoilerplate !== false;
    const cleanedText = cleanDocumentBody(rawText, trimBoilerplate);
    const meta = extractDocMetadata(rawText);
    const docDateText = String(body.docDateText || meta.docDateText || "").trim();
    const docNumber = String(body.docNumber || meta.docNumber || "").trim();
    const numericAudits = extractNumericAudits(docId, pages, expectedYr);
    const compactPages: IntakePageRecord[] = pages.map((p) => ({
      pageNo: p.pageNo,
      extractionMode: p.extractionMode,
      avgConfidence: p.avgConfidence,
      text: pages.length <= 20 ? p.text : "",
      lines: [],
    }));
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
      avgConfidence: Number(body.avgConfidence ?? 1),
      trimBoilerplate,
      rawText,
      cleanedText,
      editedText: cleanedText,
      isInDraft: false,
      pages: compactPages,
      numericAudits,
      uploadedBy: "local",
      createdAt: now,
      updatedAt: now,
    };
    updated = {
      ...current,
      subject: current.subject || (slotType === "complaint" ? meta.subject : ""),
      petitionerPosition:
        current.petitionerPosition || (slotType === "complaint" ? meta.petitionerPosition : ""),
      documents: [...current.documents, newDoc],
    };
    extra = { document: newDoc };
  } else if (action === "update_document") {
    const docId = String(body.docId || "");
    const target = current.documents.find((d) => d.id === docId);
    if (!target) throw new Error("ไม่พบเอกสารนี้");
    const editedText = body.editedText !== undefined ? String(body.editedText) : target.editedText;
    const docDateText = body.docDateText !== undefined ? String(body.docDateText).trim() : target.docDateText;
    const numericAudits =
      body.editedText !== undefined
        ? extractNumericAudits(
            docId,
            [{ pageNo: 1, extractionMode: "manual", avgConfidence: target.avgConfidence, text: editedText, lines: [] }],
            expectedYr,
            target.numericAudits,
          )
        : target.numericAudits;
    const nextDoc: IntakeDocument = {
      ...target,
      slotType: (body.slotType || target.slotType) as IntakeSlotType,
      respondentName: body.respondentName !== undefined ? String(body.respondentName).trim() : target.respondentName,
      representativeName:
        body.representativeName !== undefined ? String(body.representativeName).trim() : target.representativeName,
      roundNo: body.roundNo !== undefined ? Math.max(1, Number(body.roundNo)) : target.roundNo,
      docDateText,
      docDateSort: parseThaiDateToIso(docDateText),
      docNumber: body.docNumber !== undefined ? String(body.docNumber).trim() : target.docNumber,
      editedText,
      numericAudits,
      updatedAt: now,
    };
    updated = {
      ...current,
      documents: current.documents.map((d) => (d.id === docId ? nextDoc : d)),
    };
    extra = { document: nextDoc };
  } else if (action === "autofix_document") {
    const docId = String(body.docId || "");
    const target = current.documents.find((d) => d.id === docId);
    if (!target) throw new Error("ไม่พบเอกสารนี้");
    const sourceTxt = body.text !== undefined ? String(body.text) : target.editedText;
    const fixed = applySafeFixes(sourceTxt, body.convertThaiDigits !== false);
    const numericAudits = extractNumericAudits(
      docId,
      [{ pageNo: 1, extractionMode: "manual", avgConfidence: target.avgConfidence, text: fixed.text, lines: [] }],
      expectedYr,
      target.numericAudits,
    );
    const nextDoc: IntakeDocument = { ...target, editedText: fixed.text, numericAudits, updatedAt: now };
    updated = {
      ...current,
      documents: current.documents.map((d) => (d.id === docId ? nextDoc : d)),
    };
    extra = { document: nextDoc, changes: fixed.changes };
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
    };
  } else if (action === "verify_all_audits") {
    const docId = String(body.docId || "");
    const verified = body.verified !== false;
    updated = {
      ...current,
      documents: current.documents.map((d) =>
        d.id === docId ? { ...d, numericAudits: d.numericAudits.map((a) => ({ ...a, verified })) } : d,
      ),
    };
  } else if (action === "delete_document") {
    const docId = String(body.docId || "");
    updated = { ...current, documents: current.documents.filter((d) => d.id !== docId) };
  } else if (action === "append_to_draft") {
    const res = appendDocumentToDraftPure(current, String(body.docId || ""), Boolean(body.replaceExisting));
    updated = res.caseData;
    extra = { appendAction: res.action, message: res.message };
  } else if (action === "update_block") {
    const blockId = String(body.blockId || "");
    updated = {
      ...current,
      draftBlocks: current.draftBlocks.map((b) =>
        b.id === blockId
          ? { ...b, content: String(body.content ?? b.content), isLocked: true, updatedAt: now }
          : b,
      ),
    };
  } else if (action === "add_block") {
    updated = {
      ...current,
      draftBlocks: [
        ...current.draftBlocks,
        {
          id: makeClientId("blk"),
          documentId: null,
          blockType: "transition",
          title: String(body.title || "ข้อความกระบวนพิจารณา"),
          content: String(body.content || ""),
          isLocked: true,
          updatedBy: "local",
          createdAt: now,
          updatedAt: now,
        },
      ],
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
    updated = { ...current, documents: nextDocs, draftBlocks: nextBlocks };
  } else if (action === "reorder_blocks") {
    const ids: string[] = Array.isArray(body.blockIds) ? body.blockIds.map(String) : [];
    const byId = new Map(current.draftBlocks.map((b) => [b.id, b]));
    const ordered = ids.map((bid) => byId.get(bid)).filter((b): b is NonNullable<typeof b> => Boolean(b));
    const remaining = current.draftBlocks.filter((b) => !ids.includes(b.id));
    updated = { ...current, draftBlocks: [...ordered, ...remaining] };
  }

  const saved = await saveBrowserCase(updated);
  return { ...buildBrowserBundle(saved), ...extra };
}

export { deleteBrowserCase, getBrowserCase, saveBrowserCase };
