import prisma from "@/lib/db";
import { searchChunks, SearchMode, RetrievalResultItem, SearchFilters } from "@/lib/rag/retrieval/searchChunks";
import { searchPoliceLaws } from "@/lib/thai-law/search";
import { searchDeepReasoningKnowledge } from "@/lib/analysis/deepReasoningData.mjs";
import { auditLog } from "@/lib/audit";
import { createAiHarness, getAiHarnessStatus, pseudonymizeText } from '../../../shared/ai-harness.mjs';
import {
  assertChunkRevisionUnchanged,
  assertDraftRevisionUnchanged,
  captureChunkRevisionSnapshot,
  captureDraftRevisionSnapshot,
  DraftRevisionExpectation,
  DraftRevisionSnapshot,
} from "./revisionGuard";

export interface GenerateQaOptions extends DraftRevisionExpectation {
  query: string;
  mode?: SearchMode;
  filters?: SearchFilters;
  userId?: string;
  topK?: number;
  caseId?: string;
  draftId?: string;
  sectionId?: string;
}

export interface QaResponse {
  answer: string;
  citations: RetrievalResultItem[];
  modelUsed: string;
  revision?: DraftRevisionSnapshot | null;
}

export interface LegalQaDeps {
  db?: any;
  searchChunksFn?: typeof searchChunks;
  harness?: ReturnType<typeof createAiHarness>;
  auditLogFn?: (...args: Parameters<typeof auditLog>) => Promise<unknown>;
}

export async function generateLegalAnswer(
  options: GenerateQaOptions,
  deps: LegalQaDeps = {},
): Promise<QaResponse> {
  const {
    query,
    mode = "hybrid",
    filters,
    userId,
    topK = 5,
    caseId,
    draftId,
    sectionId,
    expectedCaseUpdatedAt,
    expectedDraftUpdatedAt,
    expectedSectionUpdatedAt,
    expectedSectionContent,
  } = options;
  const db = deps.db ?? prisma;
  const searchChunksFn = deps.searchChunksFn ?? searchChunks;
  const harness = deps.harness ?? createAiHarness();
  const auditLogFn = deps.auditLogFn ?? auditLog;

  let draftRevisionSnapshot: DraftRevisionSnapshot | null = null;
  let sensitiveValues: Array<{ kind: 'PERSON' | 'CASE' | 'ID'; value: string }> = [];

  if (caseId) {
    const captured = await captureDraftRevisionSnapshot(
      {
        caseId,
        draftId,
        sectionId,
        expected: {
          expectedCaseUpdatedAt,
          expectedDraftUpdatedAt,
          expectedSectionUpdatedAt,
          expectedSectionContent,
        },
      },
      db,
    );
    draftRevisionSnapshot = captured.snapshot;
    sensitiveValues = [
      { kind: 'PERSON', value: captured.caseData.petitionerName || '' },
      { kind: 'PERSON', value: captured.caseData.respondentName || '' },
      { kind: 'PERSON', value: captured.caseData.legalOfficerName || '' },
      { kind: 'PERSON', value: captured.caseData.committeeOwnerName || '' },
      { kind: 'CASE', value: captured.caseData.blackNumber || '' },
      { kind: 'CASE', value: captured.caseData.redNumber || '' },
    ];
  }

  // 1. Create RetrievalQuery explicitly to capture its ID (store redacted query text)
  const redactedQueryText = pseudonymizeText(query, sensitiveValues).text;
  const retrievalQuery = await db.retrievalQuery.create({
    data: {
      queryText: redactedQueryText,
      userId: userId || null,
    }
  });

  // 2. Search chunks (with verified local statutory catalog fallback when DB returns empty in runtime)
  let searchResults = await searchChunksFn({
    query,
    mode,
    filters,
    userId,
    topK,
    queryId: retrievalQuery.id, // pass the explicitly created queryId
  });

  if (searchResults.length === 0 && !deps.searchChunksFn) {
    const deepHits = searchDeepReasoningKnowledge(query, Math.min(4, topK));
    const deepMapped = deepHits.map((item, idx) => ({
      chunkId: `deep:${item.id}`,
      sourceId: item.document_id,
      sourceTitle: item.label,
      sourceType: item.kind === "precedent" ? "ฐานคิดวิเคราะห์เชิงลึก ก.พ.ค.ตร." : "กฎหมายฉบับจริงคัดหน้า",
      sourceStatus: "ใช้งาน",
      reliabilityLevel: item.role === "reference_only" ? "internal" : "official",
      content: item.text,
      score: Math.max(0.65, 1 - idx * 0.04),
      citationMetadata: {
        referenceNumber: item.section_num,
        sectionName: item.label,
        sourceUrl: item.public_url || "",
      },
    }));
    const localHits = searchPoliceLaws({ q: query, hideRepealed: true, pageSize: topK });
    const lawMapped = localHits.items.map((item, idx) => ({
      chunkId: `lawcat:${item.id}`,
      sourceId: item.actId,
      sourceTitle: item.actTitle,
      sourceType: item.category,
      sourceStatus: "ใช้งาน",
      reliabilityLevel: "official",
      content: `${item.sectionLabel}\n${item.content}`,
      score: Math.max(0.5, 0.95 - idx * 0.05),
      citationMetadata: {
        referenceNumber: item.sectionLabel,
        sectionName: item.sectionLabel,
        sourceUrl: item.sourceUrl,
      },
    }));
    searchResults = [...deepMapped, ...lawMapped].slice(0, Math.max(topK, 6));
  }

  const configuredModel = harness.status?.model || getAiHarnessStatus().model;

  // If no chunks found, fallback
  if (searchResults.length === 0) {
    if (draftRevisionSnapshot) {
      await assertDraftRevisionUnchanged(draftRevisionSnapshot, db);
    }
    const fallbackAnswer = "ไม่พบข้อมูลที่เพียงพอในฐานข้อมูลที่ได้รับอนุมัติ";
    await saveAnswerToDb(db, retrievalQuery.id, fallbackAnswer, configuredModel, []);
    await logAudit(auditLogFn, userId, retrievalQuery.id);
    return {
      answer: fallbackAnswer,
      citations: [],
      modelUsed: configuredModel,
      revision: draftRevisionSnapshot,
    };
  }

  const chunkIds = searchResults.map(result => result.chunkId);
  const dbChunkIds = chunkIds.filter(id => !id.startsWith("lawcat:") && !id.startsWith("deep:"));
  const chunkSnapshot = dbChunkIds.length > 0 ? await captureChunkRevisionSnapshot(dbChunkIds, db) : null;

  // 3. Format context
  const contextText = searchResults.map((chunk) => {
    return `[Source ID: ${chunk.chunkId}]
หัวข้อ: ${chunk.sourceTitle}
ประเภท: ${chunk.sourceType}
อ้างอิง: ${chunk.citationMetadata?.referenceNumber || "ไม่มี"}
ข้อมูล: ${chunk.content}`;
  }).join("\n\n");

  // 4. Construct system prompt
  const systemPrompt = `คุณคือผู้ช่วย AI ด้านกฎหมายสำหรับ ก.พ.ค.ตร. (ระบบพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ)
หน้าที่ของคุณคือการตอบคำถามทางกฎหมายโดยอ้างอิงจากข้อมูลที่ให้ไว้ใน "บริบท (Context)" ด้านล่างนี้เท่านั้น

กฎการตอบ (Rules):
1. หากข้อมูลในบริบทไม่เพียงพอต่อการตอบคำถาม ห้ามแต่งเติมข้อมูลเด็ดขาด ให้ตอบเพียงว่า "ไม่พบข้อมูลที่เพียงพอในฐานข้อมูลที่ได้รับอนุมัติ"
2. ห้ามใช้ความรู้ทั่วไปนอกเหนือจากบริบทที่กำหนดให้
3. รูปแบบการตอบต้องเป็นภาษาทางการ กฎหมาย (Thai legal/government style) และแยกเขตอำนาจให้แม่นยำตามตัวบทในบริบท (เช่น โทษปลดออก/ไล่ออก/สั่งให้ออกจากราชการอุทธรณ์ ก.พ.ค.ตร. ตาม ม.๑๔๑ วรรคสอง ส่วนโทษวินัยไม่ร้ายแรง ม.๑๒๔ อุทธรณ์ผู้บังคับบัญชาเหนือขึ้นไปหรือ ก.ตร. ตาม ม.๑๔๑ วรรคหนึ่ง, คำสั่งพักราชการเป็นเรื่องร้องทุกข์ ม.๑๔๗ ส่วนสั่งให้ออกจากราชการไว้ก่อนเป็นเรื่องอุทธรณ์ ก.พ.ค.ตร.)
4. แยกหัวข้อในการตอบดังนี้:
   - ข้อกฎหมาย (หลักกฎหมายที่เกี่ยวข้อง)
   - แนวคำวินิจฉัย/แนวคำพิพากษา (ถ้ามีในบริบท)
   - ข้อสังเกต (สรุปหรือข้อควรระวัง)
5. ทุกประเด็นสำคัญต้องอ้าง Source ID ที่ให้ไว้ในรูป [source_id] และส่งรหัสที่ใช้จริงใน citations ห้ามอ้างรหัสขึ้นมาเอง
6. ห้ามสร้าง มาตรา วันที่ หมายเลขคดี หรือชื่อบุคคล ที่ไม่มีในบริบท
7. ห้ามร่างคำวินิจฉัยฉบับเต็ม และไม่ใช่การทดแทนการตรวจสอบโดยนักกฎหมาย

บริบท (Context):
${contextText}

ส่งผลลัพธ์เป็น JSON ที่มี answer และ citations เท่านั้น`;

  // 5. Call Model
  const aiResult = await harness.generateStructured<{answer: string; citations: string[]}>({
    instructions: systemPrompt,
    input: query,
    schemaName: 'legal_qa',
    schema: {
      type: 'object',
      properties: {answer: {type: 'string'}, citations: {type: 'array', items: {type: 'string'}}},
      required: ['answer', 'citations'],
      additionalProperties: false,
    },
    approvedSourceIds: chunkIds,
    sensitiveValues,
    userId,
  });

  // 5b. Re-verify revision after AI completes; abort with 409 if case/draft/section or retrieved chunks changed
  if (draftRevisionSnapshot) {
    await assertDraftRevisionUnchanged(draftRevisionSnapshot, db);
  }
  if (chunkSnapshot) {
    await assertChunkRevisionUnchanged(chunkSnapshot, db);
  }

  const generatedAnswer = aiResult.data.answer || "ไม่พบข้อมูลที่เพียงพอในฐานข้อมูลที่ได้รับอนุมัติ";
  const citedIds = aiResult.data.citations;
  const citedResults = searchResults.filter(result => citedIds.includes(result.chunkId));
  const citedDbIds = citedIds.filter(id => !id.startsWith("lawcat:") && !id.startsWith("deep:"));

  // 6. Save Answer (persist only DB-backed chunk citations to respect FK constraints)
  await saveAnswerToDb(db, retrievalQuery.id, generatedAnswer, aiResult.meta.model, citedDbIds);
  
  // 7. Log audit
  await logAudit(auditLogFn, userId, retrievalQuery.id, aiResult.meta);

  return {
    answer: generatedAnswer,
    citations: citedResults,
    modelUsed: aiResult.meta.model,
    revision: draftRevisionSnapshot,
  };
}

async function saveAnswerToDb(db: any, queryId: string, answerText: string, modelUsed: string, chunkIds: string[]) {
  const answer = await db.legalAnswer.create({
    data: {
      queryId,
      answerText,
      modelUsed,
    }
  });

  if (chunkIds.length > 0) {
    await db.legalAnswerCitation.createMany({
      data: chunkIds.map(chunkId => ({
        answerId: answer.id,
        chunkId,
      }))
    });
  }
}

async function logAudit(
  auditLogFn: (...args: Parameters<typeof auditLog>) => Promise<unknown>,
  userId: string | undefined,
  queryId: string,
  meta?: {provider: string; model: string; usage: unknown; inputHash: string; redactedCount: number},
) {
  if (userId) {
    await auditLogFn({
      userId,
      action: "LEGAL_QA_GENERATED",
      entityType: "RetrievalQuery",
      entityId: queryId,
      afterValue: meta ? JSON.stringify(meta) : undefined,
    });
  }
}

