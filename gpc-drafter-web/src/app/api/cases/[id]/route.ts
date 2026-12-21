import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  CloudDbOfflineError,
  deleteCaseById,
  getCaseById,
  recordAudit,
  saveCase,
  VersionConflictError,
} from "@/lib/db";
import { appendDocumentToDraftPure, assembleFullPreviewModel } from "@/lib/draftComposer";
import {
  applySafeFixes,
  cleanDocumentBody,
  detectCrossDocDiscrepancies,
  extractDocMetadata,
  extractNumericAudits,
  parseThaiDateToIso,
  proofreadText,
  toArabicDigits,
} from "@/lib/proofreader";
import { getActiveSession } from "@/lib/sessionServer";
import {
  INTAKE_SLOT_CATALOG,
  type IntakeCase,
  type IntakeDocument,
  type IntakePageRecord,
  type IntakeSlotType,
  type RespondentEntry,
} from "@/lib/types";

export const dynamic = "force-dynamic";

function expectedCaseYearBe(c: IntakeCase): number {
  const m = toArabicDigits(c.decisionYearBe || "2569").match(/(\d{4})/);
  return m ? Number(m[1]) : 2569;
}

function buildBundle(c: IntakeCase) {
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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await context.params;
  const found = await getCaseById(id);
  if (!found) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
  return NextResponse.json(buildBundle(found));
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await context.params;
  try {
    const existing = await getCaseById(id);
    const ok = await deleteCaseById(id);
    if (ok) {
      await recordAudit({
        username: session.username,
        displayName: session.displayName,
        action: "CASE_DELETE",
        targetId: id,
        detail: `ลบงานสำนวน ${existing?.petitionerName || id}`,
      });
    }
    return NextResponse.json({ deleted: ok }, { status: ok ? 200 : 404 });
  } catch (err) {
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message, code: "CLOUD_DB_OFFLINE" }, { status: 503 });
    }
    return NextResponse.json({ error: "ลบสำนวนไม่สำเร็จ" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const { id } = await context.params;
  const current = await getCaseById(id);
  if (!current) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });

  try {
    const body = await req.json();
    const action = String(body?.action || "update_meta");
    const expectedVersion =
      typeof body?.expectedVersion === "number" ? body.expectedVersion : undefined;
    const now = new Date().toISOString();
    const actor = `${session.displayName} (${session.username})`;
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
        respondents,
        updatedBy: actor,
      };
      auditDetail = `แก้ไขข้อมูลหัวเรื่องสำนวน ${updated.petitionerName}`;
    } else if (action === "add_document") {
      const slotType = String(body.slotType || "complaint") as IntakeSlotType;
      if (!INTAKE_SLOT_CATALOG[slotType]) {
        return NextResponse.json({ error: "ประเภทกล่องเอกสารไม่ถูกต้อง" }, { status: 400 });
      }
      const docId = `doc_${crypto.randomBytes(6).toString("hex")}`;
      const pages: IntakePageRecord[] = Array.isArray(body.pages) ? body.pages : [];
      const rawText = String(body.rawText || pages.map((p) => p.text).filter(Boolean).join("\n\n"));
      const trimBoilerplate = body.trimBoilerplate !== false;
      const cleanedText = cleanDocumentBody(rawText, trimBoilerplate);
      const meta = extractDocMetadata(rawText);
      const docDateText = String(body.docDateText || meta.docDateText || "").trim();
      const docNumber = String(body.docNumber || meta.docNumber || "").trim();
      const numericAudits = extractNumericAudits(docId, pages, expectedCaseYearBe(current));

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
      const docId = String(body.docId || "");
      const target = current.documents.find((d) => d.id === docId);
      if (!target) return NextResponse.json({ error: "ไม่พบเอกสารนี้" }, { status: 404 });
      const editedText = body.editedText !== undefined ? String(body.editedText) : target.editedText;
      const docDateText = body.docDateText !== undefined ? String(body.docDateText).trim() : target.docDateText;
      const numericAudits =
        body.editedText !== undefined
          ? extractNumericAudits(
              docId,
              [{ pageNo: 1, extractionMode: "manual", avgConfidence: target.avgConfidence, text: editedText, lines: [] }],
              expectedCaseYearBe(current),
              target.numericAudits,
            ).map((a) => {
              const arVal = toArabicDigits(a.rawValue);
              const matchPg = target.pages.find(
                (p) => p.text.includes(a.rawValue) || toArabicDigits(p.text).includes(arVal),
              );
              return matchPg ? { ...a, pageNo: matchPg.pageNo } : a;
            })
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
      updated = {
        ...current,
        documents: current.documents.map((d) => (d.id === docId ? nextDoc : d)),
        updatedBy: actor,
      };
      extra = { document: nextDoc, proofread: proofreadText(nextDoc.editedText) };
    } else if (action === "autofix_document") {
      const docId = String(body.docId || "");
      const target = current.documents.find((d) => d.id === docId);
      if (!target) return NextResponse.json({ error: "ไม่พบเอกสารนี้" }, { status: 404 });
      const sourceTxt = body.text !== undefined ? String(body.text) : target.editedText;
      const fixed = applySafeFixes(sourceTxt, body.convertThaiDigits !== false);
      const numericAudits = extractNumericAudits(
        docId,
        [{ pageNo: 1, extractionMode: "manual", avgConfidence: target.avgConfidence, text: fixed.text, lines: [] }],
        expectedCaseYearBe(current),
        target.numericAudits,
      );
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
      const docId = String(body.docId || "");
      updated = {
        ...current,
        documents: current.documents.filter((d) => d.id !== docId),
        updatedBy: actor,
      };
      auditDetail = `ลบเอกสาร ${docId}`;
    } else if (action === "append_to_draft") {
      const res = appendDocumentToDraftPure(
        current,
        String(body.docId || ""),
        Boolean(body.replaceExisting),
        actor,
      );
      updated = res.caseData;
      extra = { appendAction: res.action, message: res.message };
      auditDetail = `นำเอกสารต่อท้ายฉบับร่าง (${res.action})`;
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
            id: `blk_${crypto.randomBytes(6).toString("hex")}`,
            documentId: null,
            blockType: "transition",
            title: String(body.title || "ข้อความกระบวนพิจารณา"),
            content: String(body.content || ""),
            isLocked: true,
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
    } else if (action === "reorder_blocks") {
      const ids: string[] = Array.isArray(body.blockIds) ? body.blockIds.map(String) : [];
      const byId = new Map(current.draftBlocks.map((b) => [b.id, b]));
      const ordered = ids.map((bid) => byId.get(bid)).filter((b): b is NonNullable<typeof b> => Boolean(b));
      const remaining = current.draftBlocks.filter((b) => !ids.includes(b.id));
      updated = { ...current, draftBlocks: [...ordered, ...remaining], updatedBy: actor };
    } else {
      return NextResponse.json({ error: `ไม่รองรับคำสั่ง ${action}` }, { status: 400 });
    }

    const saved = await saveCase(updated, expectedVersion);
    if (auditDetail) {
      await recordAudit({
        username: session.username,
        displayName: session.displayName,
        action: action.toUpperCase(),
        targetId: saved.id,
        detail: auditDetail,
      });
    }
    return NextResponse.json({ ...buildBundle(saved), ...extra });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return NextResponse.json({ error: err.message, code: "VERSION_CONFLICT" }, { status: 409 });
    }
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message, code: "CLOUD_DB_OFFLINE", storage: "browser_local" }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
