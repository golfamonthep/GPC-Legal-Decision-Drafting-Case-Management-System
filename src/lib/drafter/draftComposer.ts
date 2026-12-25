import {
  DECISION_STAGE_ORDER,
  DEFAULT_COMMITTEE_MEMBERS,
  INTAKE_SLOT_CATALOG,
  type CommitteeMemberEntry,
  type DecisionStageBlockType,
  type DraftBlock,
  type IntakeCase,
  type IntakeDocument,
} from "./types";
import { normalizeThaiText, toThaiDigits } from "./proofreader";

function newBlockId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `blk_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const COURT_RIGHT_STANDARD_TEXT =
  "ทั้งนี้ หากผู้ร้องทุกข์ไม่พอใจในผลการพิจารณาของ ก.พ.ค.ตร. ให้มีสิทธิอุทธรณ์ต่อศาลปกครองสูงสุด " +
  "โดยวิธีการยื่นฟ้องต่อพนักงานเจ้าหน้าที่ของศาลหรือยื่นฟ้องโดยส่งทางไปรษณีย์ลงทะเบียน" +
  "ภายในเก้าสิบวันนับแต่วันที่ได้รับแจ้งผลการพิจารณาของ ก.พ.ค.ตร.";

function splitParagraphs(text: string): string[] {
  const clean = normalizeThaiText(text);
  if (!clean) return [];
  const parts = clean
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 1 && parts[0].includes("\n")) {
    const lines = parts[0]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const merged: string[] = [];
    const numStartRe = /^(?:[\d๐-๙]+[.)]\s*|\([\d๐-๙]+\)\s*|ข้อ\s*[\d๐-๙]+|จึง(?:ขอ|มีความประสงค์)|ขอให้)/;
    for (const ln of lines) {
      if (!merged.length || numStartRe.test(ln)) {
        merged.push(ln);
      } else {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${ln}`;
      }
    }
    return merged;
  }
  return parts;
}

function joinWithLeadIn(leadIn: string, bodyText: string): string {
  const paras = splitParagraphs(bodyText);
  if (!paras.length) return leadIn.trim();
  let first = paras[0];
  if (first.startsWith("สรุปความได้ว่า")) {
    first = first.slice("สรุปความได้ว่า".length).trim();
  }
  return [`${leadIn.trimEnd()} ${first}`.trim(), ...paras.slice(1)].join("\n\n");
}

function resolveRespondentLabel(caseData: IntakeCase, doc: IntakeDocument): string {
  const multi = caseData.respondents.length > 1;
  const idx = doc.respondentIndex || 1;
  let name = (doc.respondentName || "").trim();
  if (!name && idx >= 1 && idx <= caseData.respondents.length) {
    name = (caseData.respondents[idx - 1]?.name || "").trim();
  }
  const suffix = multi ? `คู่กรณีในการร้องทุกข์ที่ ${toThaiDigits(String(idx))}` : "คู่กรณีในการร้องทุกข์";
  if (!name) return suffix;
  return name.includes("คู่กรณีในการร้องทุกข์") ? name : `${name} ${suffix}`;
}

function resolveRepresentative(caseData: IntakeCase, doc: IntakeDocument): string {
  const direct = (doc.representativeName || "").trim();
  if (direct) return direct;
  const idx = doc.respondentIndex || 1;
  if (idx >= 1 && idx <= caseData.respondents.length) {
    return (caseData.respondents[idx - 1]?.representative || "").trim();
  }
  return "";
}

export function formatDocumentBlockText(caseData: IntakeCase, doc: IntakeDocument): {
  title: string;
  content: string;
} {
  const roundNo = Math.max(1, Number(doc.roundNo || 1));
  const roundTh = toThaiDigits(String(roundNo));
  const docDate = toThaiDigits((doc.docDateText || "").trim());
  const docNo = toThaiDigits((doc.docNumber || "").trim());
  const verb = doc.verbStyle === "คัดค้าน" ? "คัดค้าน" : "โต้แย้ง";
  // GPC-11: Use nullish coalescing so an intentionally cleared editedText ("") is NOT silently replaced by old cleanedText!
  const effectiveText = doc.editedText ?? doc.cleanedText ?? doc.rawText ?? "";
  const body = toThaiDigits(effectiveText.trim());

  let dateClause = docDate ? `มีหนังสือลงวันที่ ${docDate} ` : "";
  if (docNo && docDate) {
    dateClause = `มีหนังสือที่ ${docNo} ลงวันที่ ${docDate} `;
  } else if (docNo) {
    dateClause = `มีหนังสือที่ ${docNo} `;
  }

  if (doc.slotType === "complaint") {
    const pos = toThaiDigits((caseData.petitionerPosition || "").trim());
    if (roundNo <= 1) {
      const startsWithPos =
        body.startsWith("ผู้ร้องทุกข์ดำรงตำแหน่ง") || body.startsWith("ผู้ร้องทุกข์ ดำรงตำแหน่ง");
      const posClause = !startsWithPos && pos ? `ดำรงตำแหน่ง ${pos} ` : "";
      const middle = `${posClause}${dateClause}`;
      const sep = middle ? "" : " ";
      const lead = `ผู้ร้องทุกข์${middle}${sep}ร้องทุกข์สรุปความได้ว่า`;
      return { title: "คำร้องทุกข์", content: joinWithLeadIn(lead, body) };
    }
    const lead = `ผู้ร้องทุกข์${dateClause ? ` ${dateClause.trim()}` : ""} ร้องทุกข์เพิ่มเติม (ครั้งที่ ${roundTh}) สรุปความได้ว่า`;
    return { title: `คำร้องทุกข์เพิ่มเติม (ครั้งที่ ${roundTh})`, content: joinWithLeadIn(lead, body) };
  }

  const rLabel = toThaiDigits(resolveRespondentLabel(caseData, doc));
  const rep = toThaiDigits(resolveRepresentative(caseData, doc));
  const repClause = rep ? `โดย${rep} ` : "";

  if (doc.slotType === "response_1") {
    const lead = `${rLabel} ${repClause}${dateClause}แก้คำร้องทุกข์สรุปความได้ว่า`;
    return {
      title: `คำแก้คำร้องทุกข์ — ${rLabel} (ครั้งที่ ๑)`,
      content: joinWithLeadIn(lead, body),
    };
  }

  if (doc.slotType === "explanation") {
    const extra = roundNo > 1 ? `เพิ่มเติม (ครั้งที่ ${roundTh})` : "";
    const lead = `${rLabel} ${repClause}${dateClause}ชี้แจงคำร้องทุกข์${extra} สรุปความได้ว่า`;
    return {
      title: `คำชี้แจงคำร้องทุกข์ — ${rLabel}${roundNo > 1 ? ` (ครั้งที่ ${roundTh})` : ""}`,
      content: joinWithLeadIn(lead, body),
    };
  }

  if (doc.slotType === "rebuttal_1") {
    const lead = `ผู้ร้องทุกข์${dateClause}${verb}คำแก้คำร้องทุกข์ของ${rLabel} สรุปความได้ว่า`;
    return {
      title: `คำ${verb}คำแก้คำร้องทุกข์ของ${rLabel}`,
      content: joinWithLeadIn(lead, body),
    };
  }

  if (doc.slotType === "response_next") {
    const lead = `${rLabel} ${repClause}${dateClause}แก้คำร้องทุกข์เพิ่มเติม (ครั้งที่ ${roundTh}) สรุปความได้ว่า`;
    return {
      title: `คำแก้คำร้องทุกข์เพิ่มเติม — ${rLabel} (ครั้งที่ ${roundTh})`,
      content: joinWithLeadIn(lead, body),
    };
  }

  const lead = `ผู้ร้องทุกข์${dateClause}${verb}คำแก้คำร้องทุกข์เพิ่มเติมของ${rLabel} (ครั้งที่ ${roundTh}) สรุปความได้ว่า`;
  return {
    title: `คำ${verb}คำแก้คำร้องทุกข์เพิ่มเติมของ${rLabel} (ครั้งที่ ${roundTh})`,
    content: joinWithLeadIn(lead, body),
  };
}

/**
 * GPC-04: Enforces locked-block protection inside the pure domain function so neither API nor IndexedDB
 * can ever overwrite an officer-edited locked block without explicit unlock first.
 * GPC-13: Auto-generated procedural transition lines are marked `pendingConfirmation: true` and are
 * excluded from Word export until explicitly confirmed by the legal officer.
 */
export function appendDocumentToDraftPure(
  caseData: IntakeCase,
  docId: string,
  replaceExisting = false,
  actorName = "",
  options?: { allowOverwriteLocked?: boolean },
): {
  action: "appended" | "updated" | "already_in_draft" | "locked_block";
  caseData: IntakeCase;
  message: string;
} {
  const doc = caseData.documents.find((d) => d.id === docId);
  if (!doc) throw new Error("ไม่พบเอกสารนี้ในสำนวน");

  const now = new Date().toISOString();
  const formatted = formatDocumentBlockText(caseData, doc);
  const existingIdx = caseData.draftBlocks.findIndex(
    (b) => b.documentId === docId && b.blockType === "doc_section",
  );

  if (existingIdx >= 0) {
    const existingBlock = caseData.draftBlocks[existingIdx];
    // GPC-04: Never overwrite a locked block unless explicitly unlocked first
    if (existingBlock.isLocked && !options?.allowOverwriteLocked) {
      return {
        action: "locked_block",
        caseData,
        message:
          "บล็อกของเอกสารนี้ถูกล็อกไว้เพราะนิติกรแก้ไขข้อความเองแล้ว กรุณาปลดล็อกบล็อกในแท็บ ๓ ก่อนหากต้องการนำข้อความจากเอกสารมาแทนที่",
      };
    }

    if (!replaceExisting) {
      return {
        action: "already_in_draft",
        caseData,
        message: "เอกสารนี้อยู่ในฉบับร่างแล้ว (กดอัปเดตเฉพาะเอกสารนี้หากต้องการแทนที่)",
      };
    }

    const nextBlocks = caseData.draftBlocks.map((b, i) =>
      i === existingIdx
        ? {
            ...b,
            title: formatted.title,
            previousContent: b.content,
            previousUpdatedAt: b.updatedAt,
            content: formatted.content,
            isLocked: false,
            updatedBy: actorName || b.updatedBy,
            updatedAt: now,
          }
        : b,
    );
    const nextDocs = caseData.documents.map((d) =>
      d.id === docId ? { ...d, isInDraft: true, updatedAt: now } : d,
    );
    return {
      action: "updated",
      caseData: {
        ...caseData,
        documents: nextDocs,
        draftBlocks: nextBlocks,
        updatedBy: actorName || caseData.updatedBy,
        updatedAt: now,
      },
      message: "อัปเดตข้อความของเอกสารนี้ในฉบับร่างแล้ว (เก็บสำเนาข้อความเดิมไว้ในประวัติบล็อก)",
    };
  }

  const nextBlocks: DraftBlock[] = [...caseData.draftBlocks];
  const lastBlock = nextBlocks[nextBlocks.length - 1];
  const lastDocBlock = [...nextBlocks].reverse().find((b) => b.blockType === "doc_section" && b.documentId);

  // 1. Multi-respondent intro before first response_1
  if (
    doc.slotType === "response_1" &&
    caseData.respondents.length > 1 &&
    !nextBlocks.some((b) => b.blockType === "multi_respondent_intro")
  ) {
    nextBlocks.push({
      id: newBlockId(),
      documentId: null,
      blockType: "multi_respondent_intro",
      title: "ข้อความนำคำแก้คำร้องทุกข์ (หลายคู่กรณี)",
      content: "คู่กรณีในการร้องทุกข์ ทำคำแก้คำร้องทุกข์ ดังนี้",
      isLocked: false,
      updatedBy: actorName,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 2. GPC-13: Procedural notice suggestion between opposing actors — marked pendingConfirmation=true
  // so it is NOT exported into Word until the legal officer verifies and clicks confirm!
  if (lastDocBlock?.documentId && (!lastBlock || lastBlock.blockType !== "transition")) {
    const prevDoc = caseData.documents.find((d) => d.id === lastDocBlock.documentId);
    if (prevDoc) {
      const prevActor = INTAKE_SLOT_CATALOG[prevDoc.slotType]?.actor;
      const currActor = INTAKE_SLOT_CATALOG[doc.slotType]?.actor;
      if (prevActor === "คู่กรณี" && currActor === "ผู้ร้องทุกข์") {
        const transText =
          prevDoc.slotType === "explanation"
            ? "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำชี้แจงคำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ"
            : prevDoc.slotType === "response_next"
              ? "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์เพิ่มเติมให้ผู้ร้องทุกข์ทราบ"
              : "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ";
        nextBlocks.push({
          id: newBlockId(),
          documentId: null,
          blockType: "transition",
          title: "ข้อเสนอข้อความเชื่อม: ส่งสำเนาให้ผู้ร้องทุกข์ทราบ (รอยืนยัน)",
          content: transText,
          isLocked: false,
          pendingConfirmation: true,
          updatedBy: actorName,
          createdAt: now,
          updatedAt: now,
        });
      } else if (
        prevActor === "ผู้ร้องทุกข์" &&
        currActor === "คู่กรณี" &&
        (prevDoc.slotType === "rebuttal_1" || prevDoc.slotType === "rebuttal_next")
      ) {
        const vPrev = prevDoc.verbStyle === "คัดค้าน" ? "คัดค้าน" : "โต้แย้ง";
        nextBlocks.push({
          id: newBlockId(),
          documentId: null,
          blockType: "transition",
          title: "ข้อเสนอข้อความเชื่อม: ส่งสำเนาให้คู่กรณีทราบ (รอยืนยัน)",
          content: `กรรมการเจ้าของสำนวนได้ส่งสำเนาคำ${vPrev}คำแก้คำร้องทุกข์ให้คู่กรณีในการร้องทุกข์ทราบ`,
          isLocked: false,
          pendingConfirmation: true,
          updatedBy: actorName,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  nextBlocks.push({
    id: newBlockId(),
    documentId: docId,
    blockType: "doc_section",
    title: formatted.title,
    content: formatted.content,
    isLocked: false,
    updatedBy: actorName,
    createdAt: now,
    updatedAt: now,
  });

  const nextDocs = caseData.documents.map((d) =>
    d.id === docId ? { ...d, isInDraft: true, updatedAt: now } : d,
  );

  return {
    action: "appended",
    caseData: {
      ...caseData,
      documents: nextDocs,
      draftBlocks: nextBlocks,
      updatedBy: actorName || caseData.updatedBy,
      updatedAt: now,
    },
    message: "นำเอกสารต่อท้ายฉบับร่างเรียบร้อยแล้ว (ข้อมูลเดิมที่จัดทำไว้ยังคงอยู่ครบ)",
  };
}

const DECISION_STAGE_SET = new Set<string>(DECISION_STAGE_ORDER);

export function isDecisionStageBlock(blockType: DraftBlock["blockType"]): blockType is DecisionStageBlockType {
  return DECISION_STAGE_SET.has(blockType);
}

export interface PreviewBlockItem {
  id: string;
  blockType: DraftBlock["blockType"];
  title: string;
  isLocked: boolean;
  pendingConfirmation: boolean;
  synthesizedByEngine?: boolean;
  paragraphs: string[];
}

export interface OfficialPreviewModel {
  header: {
    heading: string;
    blackDisplay: string;
    redDisplay: string;
    committeeTitle: string;
    dateLine: string;
    petitionerName: string;
    petitionerRole: string;
    respondents: Array<{ name: string; orderLabel: string; role: string }>;
    subject: string;
  };
  narrativeBlocks: PreviewBlockItem[];
  /** Stage 2: real `ข้อเท็จจริงรับฟังได้ว่า` block(s) placed right before the meeting line */
  establishedFactsBlocks: PreviewBlockItem[];
  /** Stages 4–7: real decision analysis & verdict blocks placed after the meeting line */
  decisionStageBlocks: PreviewBlockItem[];
  closingSkeleton: {
    establishedFactsPlaceholder: string;
    meetingConfirmed: boolean;
    meetingLine: string;
    issuesLeadIn: string;
    issuesPlaceholder: string;
    lawPlaceholder: string;
    factPlaceholder: string;
    verdictPlaceholder: string;
    courtRight: string;
    committeeMembers: CommitteeMemberEntry[];
  };
}

export function assembleFullPreviewModel(caseData: IntakeCase): OfficialPreviewModel {
  const yearBe = toThaiDigits((caseData.decisionYearBe || "").trim());
  const yearDisplay = yearBe || "........";

  // GPC-23: Never guess black-number year as hardcoded "๒๕๖๙" when blackNumber is blank!
  const rawBlack = toThaiDigits((caseData.blackNumber || "").trim());
  const blackDisplay = rawBlack
    ? rawBlack.startsWith("รท.")
      ? `เรื่องดำที่ ${rawBlack.replace(/^รท\.\s*/, "รท. ")}`
      : `เรื่องดำที่ รท. ${rawBlack}`
    : "เรื่องดำที่ รท. ......../........";

  const rawRed = toThaiDigits((caseData.redNumber || "").trim());
  const redDisplay = rawRed
    ? rawRed.startsWith("รท.")
      ? `เรื่องแดงที่ ${rawRed.replace(/^รท\.\s*/, "รท. ")}`
      : `เรื่องแดงที่ รท. ${rawRed}`
    : `เรื่องแดงที่ รท. ......./${yearDisplay}`;

  const monthTxt = (caseData.decisionMonthText || "....................").trim();
  const dateLine = `วันที่ ........ เดือน ${monthTxt} พุทธศักราช ${yearDisplay}`;

  const respondents = caseData.respondents || [];
  const respondentLines =
    respondents.length > 1
      ? respondents.map((r, i) => ({
          name: toThaiDigits(r.name.trim()),
          orderLabel: `ที่ ${toThaiDigits(String(i + 1))}`,
          role: i === respondents.length - 1 ? "คู่กรณีในการร้องทุกข์" : "",
        }))
      : respondents.length === 1
        ? [{ name: toThaiDigits(respondents[0].name.trim()), orderLabel: "", role: "คู่กรณีในการร้องทุกข์" }]
        : [{ name: "[ระบุคู่กรณีในการร้องทุกข์]", orderLabel: "", role: "คู่กรณีในการร้องทุกข์" }];

  // GPC-13: Do not fabricate settled meeting prose when neither meetingNo nor meetingDateText is supplied
  const hasMeetingInfo = Boolean((caseData.meetingNo || "").trim() || (caseData.meetingDateText || "").trim());
  const meetingNo = toThaiDigits((caseData.meetingNo || `......../${yearDisplay}`).trim());
  const meetingDate = toThaiDigits(
    (caseData.meetingDateText || "........................................").trim(),
  );
  const meetingLine = hasMeetingInfo
    ? `คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ (ก.พ.ค.ตร.) ได้พิจารณาวินิจฉัยเรื่องร้องทุกข์นี้ ในการประชุมครั้งที่ ${meetingNo} เมื่อวันที่ ${meetingDate}`
    : "[เว้นไว้ให้นิติกรระบุครั้งที่ประชุมและวันที่ประชุม ก.พ.ค.ตร. ในหน้าแก้ไขหัวเรื่อง]";

  const mapBlock = (b: DraftBlock): PreviewBlockItem => ({
    id: b.id,
    blockType: b.blockType,
    title: b.title,
    isLocked: b.isLocked,
    pendingConfirmation: Boolean(b.pendingConfirmation),
    synthesizedByEngine: Boolean(b.synthesizedByEngine),
    paragraphs: splitParagraphs(b.content).map((p) => toThaiDigits(p)),
  });

  const allBlocks = caseData.draftBlocks || [];
  const narrativeBlocks = allBlocks.filter((b) => !isDecisionStageBlock(b.blockType)).map(mapBlock);
  const establishedFactsBlocks = allBlocks
    .filter((b) => b.blockType === "established_facts")
    .map(mapBlock);
  const postMeetingOrder: DecisionStageBlockType[] = [
    "admissibility",
    "merit_procedure",
    "merit_discretion",
    "verdict",
  ];
  const decisionStageBlocks = postMeetingOrder.flatMap((stage) =>
    allBlocks.filter((b) => b.blockType === stage).map(mapBlock),
  );

  return {
    header: {
      heading: "คำวินิจฉัย",
      blackDisplay,
      redDisplay,
      committeeTitle: "คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ",
      dateLine,
      petitionerName: toThaiDigits((caseData.petitionerName || "").trim()),
      petitionerRole: "ผู้ร้องทุกข์",
      respondents: respondentLines,
      subject: toThaiDigits((caseData.subject || "[ระบุเรื่องที่ร้องทุกข์]").trim()),
    },
    narrativeBlocks,
    establishedFactsBlocks,
    decisionStageBlocks,
    closingSkeleton: {
      establishedFactsPlaceholder:
        "ข้อเท็จจริงรับฟังได้ว่า [เว้นไว้ให้นิติกรสรุปข้อเท็จจริงยุติเรียงตามลำดับเวลา จากคำร้องทุกข์ คำแก้คำร้องทุกข์ และคำชี้แจงของต้นสังกัด]",
      meetingConfirmed: hasMeetingInfo,
      meetingLine,
      issuesLeadIn:
        "มีประเด็นที่จะต้องวินิจฉัยพร้อมด้วยเหตุผลในการวินิจฉัย ในประเด็นอำนาจของ ก.พ.ค.ตร. เกี่ยวกับเงื่อนไขในการร้องทุกข์ และประเด็นที่เป็นเนื้อหาของเรื่องร้องทุกข์ตามลำดับ ดังนี้",
      issuesPlaceholder:
        "มีประเด็นที่จะต้องวินิจฉัยพร้อมด้วยเหตุผลในการวินิจฉัย ในประเด็นอำนาจของ ก.พ.ค.ตร. เกี่ยวกับเงื่อนไขในการร้องทุกข์ (มาตรา ๔, มาตรา ๘๗ วรรคหนึ่ง, กฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗ ข้อ ๘ วรรคสอง และข้อ ๔๘) และประเด็นที่เป็นเนื้อหาของเรื่องร้องทุกข์ (๑. ความชอบด้วยขั้นตอนกฎหมาย และ ๒. การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม) ตามลำดับ ดังนี้",
      lawPlaceholder:
        "พิเคราะห์แล้วเห็นว่า [เว้นไว้ให้นิติกร/กรรมการวางหลักกฎหมายและหลักเกณฑ์ที่เกี่ยวข้องล้วน เรียงตามลำดับศักดิ์ของกฎหมายและมาตราจากน้อยไปมาก]",
      factPlaceholder:
        "พิจารณาแล้วเห็นว่า [เว้นไว้ให้นิติกร/กรรมการปรับข้อเท็จจริงเข้ากับหลักกฎหมาย วิเคราะห์เปรียบเทียบคุณสมบัติ อธิบายเหตุผลประกอบข้อชี้แจงของแต่ละฝ่ายด้วยถ้อยคำราชการที่เป็นกลางทางศาล และพิจารณาการใช้ดุลพินิจตามระบบคุณธรรมอย่างกระชับตรงประเด็น]",
      verdictPlaceholder:
        "จึงวินิจฉัย [เว้นไว้ให้นิติกร/กรรมการระบุผลคำวินิจฉัยและแนวทางเยียวยา (รวมถึงการพิจารณาย้อนหลังหากใกล้เกษียณ)]",
      courtRight: COURT_RIGHT_STANDARD_TEXT,
      committeeMembers:
        caseData.committeeMembers?.length ? caseData.committeeMembers : DEFAULT_COMMITTEE_MEMBERS,
    },
  };
}
