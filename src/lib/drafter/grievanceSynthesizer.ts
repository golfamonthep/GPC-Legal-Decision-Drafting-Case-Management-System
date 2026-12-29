import {
  SHARED_POLISHING_SYSTEM_PROMPT,
} from "../../../shared/gpc-drafting-policy.mjs";
import {
  DEEP_REASONING_KB,
  matchDeepReasoningDoctrines,
} from "@/lib/analysis/deepReasoningData.mjs";
import {
  buildCaseSensitiveValues,
  inspectAndRedactForAi,
  protectVerbatimQuotes,
  restorePseudonyms,
  restoreVerbatimQuotes,
  verifyPolishedTextIntegrity,
} from "./aiGuard";
import { condenseLegalDocument } from "./legalCondenser";
import {
  normalizeThaiText,
  parseThaiDateToIso,
  proofreadText,
  toArabicDigits,
  toThaiDigits,
} from "./proofreader";
import {
  checkDecisionStructure,
  detectCaseKind,
  resolveVerbatimStatute,
  type VerbatimStatuteEntry,
} from "./statuteRegistry";
import {
  evaluateGrievanceTimeliness,
  formatIsoToThaiDate,
  type TimelinessEvaluation,
  type TimelinessOptions,
} from "./timeliness";
import {
  DECISION_STAGE_LABELS,
  DECISION_STAGE_ORDER,
  INTAKE_SLOT_CATALOG,
  type DecisionStageBlockType,
  type DraftReviewNote,
  type IntakeCase,
  type IntakeDocument,
  type SynthesisMode,
  type SynthesisSummaryMetadata,
  type VerdictDirection,
} from "./types";

export interface SynthesizeGrievanceOptions {
  verdictDirection: VerdictDirection;
  nearRetirement?: boolean;
  customGuidance?: string;
  targetStages?: DecisionStageBlockType[];
  mode?: SynthesisMode;
  geminiApiKey?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  actorName?: string;
  timelinessOptions?: TimelinessOptions;
  fetchImpl?: typeof fetch;
}

export interface SynthesizedStageOutput {
  blockType: DecisionStageBlockType;
  title: string;
  content: string;
  toneWarnings: string[];
  styleWarnings: string[];
  reviewNotes: DraftReviewNote[];
  statuteCitations: VerbatimStatuteEntry[];
  aiCallStatus: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
}

export interface SynthesizeGrievanceResult {
  stages: SynthesizedStageOutput[];
  summary: SynthesisSummaryMetadata;
  timeliness: TimelinessEvaluation;
  modeUsed: SynthesisMode;
  aiCallStatus: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
  fallbackNotice?: string;
}

interface DeepDoctrine {
  id: string;
  code: string;
  title: string;
  shortTitle?: string;
  coreThesis?: string;
  statutoryHierarchy?: Array<{
    rank: number;
    hierarchyLevel: string;
    actTitle: string;
    sections?: Array<{ section: string; summary: string }>;
  }>;
  decisionTemplates?: {
    paragraph1_law?: string;
    paragraph2_analysis?: string;
  };
  riskChecks?: Array<{ id: string; severity: string; title: string; detail: string }>;
}

interface JudicialPhrasebook {
  establishedFactsLeadIn: string;
  issuesLeadIn: string;
  admissibilityHeading: string;
  procedureHeading: string;
  discretionHeading: string;
  verdictRemedy: string;
  verdictRemedyNearRetirement: string;
  verdictDismiss: string;
  verdictInadmissible: string;
  verdictNeutralPending: string;
}

const DEFAULT_PHRASEBOOK: JudicialPhrasebook = {
  establishedFactsLeadIn: "ข้อเท็จจริงจากการแสวงหาและเอกสารในสำนวนปรากฏว่า",
  issuesLeadIn:
    "มีประเด็นที่จะต้องวินิจฉัยพร้อมด้วยเหตุผลในการวินิจฉัย ในประเด็นอำนาจของ ก.พ.ค.ตร. เกี่ยวกับเงื่อนไขในการร้องทุกข์ และประเด็นที่เป็นเนื้อหาของเรื่องร้องทุกข์ตามลำดับ ดังนี้",
  admissibilityHeading: "ประเด็นอำนาจของ ก.พ.ค.ตร. และเงื่อนไขในการร้องทุกข์",
  procedureHeading: "ประเด็นที่ ๑ ความชอบด้วยขั้นตอนและกระบวนการตามกฎหมาย",
  discretionHeading: "ประเด็นที่ ๒ การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม",
  verdictRemedy:
    "จึงวินิจฉัยให้คู่กรณีในการร้องทุกข์ดำเนินการแก้ไขหรือทบทวนการพิจารณาแต่งตั้งในส่วนที่เกี่ยวกับผู้ร้องทุกข์ให้ถูกต้องตามกฎหมาย หลักเกณฑ์ และระบบคุณธรรมตามมาตรา ๖๐ และมาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และแจ้งผลการดำเนินการให้ ก.พ.ค.ตร. ทราบภายในกำหนดเวลาตามกฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗",
  verdictRemedyNearRetirement:
    "ทั้งนี้ เนื่องจากผู้ร้องทุกข์ใกล้เกษียณอายุราชการและอาจไม่อาจแต่งตั้งในวาระปกติรอบถัดไปได้ทัน จึงให้คู่กรณีในการร้องทุกข์พิจารณาดำเนินการเยียวยาในส่วนสิทธิประโยชน์หรือการพิจารณาแต่งตั้งที่มีผลย้อนหลังตามความเหมาะสมและภายใต้กรอบกฎหมายต่อไป",
  verdictDismiss: "จึงวินิจฉัยให้ยกคำร้องทุกข์",
  verdictInadmissible: "จึงวินิจฉัยไม่รับคำร้องทุกข์นี้ไว้พิจารณา",
  verdictNeutralPending:
    "จึงเห็นควรเสนอคณะกรรมการ ก.พ.ค.ตร. พิจารณาชั่งน้ำหนักพยานหลักฐานและข้อกฎหมายตามประเด็นข้างต้นเพื่อมีมติวินิจฉัยต่อไป",
};

function getPhrasebook(): JudicialPhrasebook {
  const kb = DEEP_REASONING_KB as { methodology?: { judicialPhrasebook?: Partial<JudicialPhrasebook> } };
  return {
    ...DEFAULT_PHRASEBOOK,
    ...(kb?.methodology?.judicialPhrasebook || {}),
  };
}

export function getFreeAiCapabilities(env: NodeJS.ProcessEnv = process.env): {
  geminiEnvConfigured: boolean;
  ollamaConfigured: boolean;
  geminiModel: string;
  ollamaModel: string;
} {
  return {
    geminiEnvConfigured: Boolean((env.GEMINI_API_KEY || "").trim()),
    ollamaConfigured: Boolean((env.OLLAMA_BASE_URL || "").trim()),
    geminiModel: (env.GEMINI_FREE_MODEL || "gemini-2.5-flash").trim(),
    ollamaModel: (env.OLLAMA_MODEL || "qwen2.5:7b").trim(),
  };
}

function getDocText(doc: IntakeDocument): string {
  return normalizeThaiText(doc.editedText ?? doc.cleanedText ?? doc.rawText ?? "");
}

function condenseExcerpt(doc: IntakeDocument, maxChars = 650): string {
  const text = getDocText(doc);
  if (!text) return "";
  try {
    const res = condenseLegalDocument({
      text,
      slotType: doc.slotType,
      level: "standard",
      respondentName: doc.respondentName,
    });
    const out = normalizeThaiText(res.condensedText || text).replace(/\n+/g, " ");
    if (out.length <= maxChars) return out;
    return `${out.slice(0, maxChars).trim()}...`;
  } catch {
    const flat = text.replace(/\n+/g, " ");
    return flat.length <= maxChars ? flat : `${flat.slice(0, maxChars).trim()}...`;
  }
}

const THAI_DATE_INLINE_RE =
  /([๐-๙0-9]{1,2}\s+(?:มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s+(?:พ\.ศ\.\s*)?[๐-๙0-9]{2,4})/g;

interface DatedFactItem {
  iso: string;
  dateThai: string;
  sentence: string;
  sourceLabel: string;
}

function extractDatedFacts(caseData: IntakeCase): DatedFactItem[] {
  const items: DatedFactItem[] = [];
  const seenKey = new Set<string>();

  const pushFact = (dateRaw: string, sentence: string, sourceLabel: string) => {
    const iso = parseThaiDateToIso(dateRaw);
    if (!iso) return;
    const cleaned = normalizeThaiText(sentence)
      .replace(/\s+/g, " ")
      .replace(/^[\-•*–—\s]+/, "")
      .trim();
    if (cleaned.length < 18) return;
    const clipped = cleaned.length > 260 ? `${cleaned.slice(0, 260).trim()}...` : cleaned;
    const dedup = `${iso}:${toArabicDigits(clipped).slice(0, 48)}`;
    if (seenKey.has(dedup)) return;
    seenKey.add(dedup);
    items.push({ iso, dateThai: toThaiDigits(dateRaw.trim()), sentence: clipped, sourceLabel });
  };

  for (const doc of caseData.documents || []) {
    const slotShort = INTAKE_SLOT_CATALOG[doc.slotType]?.short || doc.slotType;
    const text = getDocText(doc);
    if (!text) continue;
    const paragraphs = text
      .split(/\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 18);

    for (const para of paragraphs) {
      let m: RegExpExecArray | null;
      THAI_DATE_INLINE_RE.lastIndex = 0;
      while ((m = THAI_DATE_INLINE_RE.exec(para)) !== null) {
        const idx = m.index;
        const start = Math.max(0, idx - 85);
        const end = Math.min(para.length, idx + m[1].length + 140);
        const excerpt = para.slice(start, end).trim();
        pushFact(m[1], excerpt, slotShort);
        if (items.length >= 16) break;
      }
      if (items.length >= 16) break;
    }
  }

  items.sort((a, b) => a.iso.localeCompare(b.iso));
  return items.slice(0, 8);
}

function makeNoteId(blockType: string, idx: number): string {
  return `note_${blockType}_${idx}`;
}

/**
 * Formats verbatim Royal Gazette statutory paragraphs using `statuteRegistry.ts`.
 * Every quoted provision comes directly from the verified corpus; never invents text from memory.
 */
function buildVerbatimStatutoryParagraph(
  citationKeys: string[],
  blockType: DecisionStageBlockType,
  notes: DraftReviewNote[],
): { text: string; resolved: VerbatimStatuteEntry[] } {
  const resolved: VerbatimStatuteEntry[] = [];
  const clauses: string[] = [];

  for (const key of citationKeys) {
    const entry = resolveVerbatimStatute(key);
    if (!entry) {
      notes.push({
        id: makeNoteId(blockType, notes.length + 1),
        severity: "blocker",
        category: "unverified_statute",
        blockType,
        title: `ไม่พบตัวบทกฎหมาย (${key}) ในคลังต้นฉบับ`,
        detail: `กรุณาตรวจสอบตัวบท ${key} จากราชกิจจานุเบกษาด้วยตนเองก่อนอ้างอิง`,
      });
      continue;
    }
    resolved.push(entry);
    if (entry.verificationLevel === "needs_page_verification") {
      notes.push({
        id: makeNoteId(blockType, notes.length + 1),
        severity: "warning",
        category: "unverified_statute",
        blockType,
        title: `โปรดตรวจเลขหน้าราชกิจจานุเบกษาของ ${entry.actTitle} ${entry.sectionLabel}`,
        detail: `แหล่งข้อมูลในคลังระบุเพียง "${entry.source || "ไม่ระบุเลขหน้า"}" กรุณาเทียบต้นฉบับฉบับใช้บังคับก่อนลงนาม`,
        evidenceRef: entry.citationKey,
      });
    }
    const verb = entry.sectionLabel.startsWith("มาตรา") ? "บัญญัติว่า" : "กำหนดว่า";
    const quoteBody = entry.verbatimText.replace(/\s+/g, " ").trim();
    const compactQuote =
      quoteBody.length > 420
        ? `มีสาระสำคัญว่า ${quoteBody.slice(0, 400).trim()}...`
        : `${verb} “${quoteBody}”`;
    clauses.push(`${entry.actTitle} ${entry.sectionLabel} ${compactQuote}`);
  }

  if (clauses.length === 0) {
    return {
      text: "พิเคราะห์แล้วเห็นว่า ต้องตรวจสอบบทบัญญัติแห่งกฎหมายและกฎที่เกี่ยวข้องจากต้นฉบับราชกิจจานุเบกษาประกอบการพิจารณา",
      resolved: [],
    };
  }

  return {
    text: toThaiDigits(`พิเคราะห์แล้วเห็นว่า ${clauses.join(" ประกอบกับ ")}`),
    resolved,
  };
}

function selectStageCitationKeys(
  matchedDoctrines: DeepDoctrine[],
  stage: "admissibility" | "procedure" | "discretion",
  options: { includeClause67?: boolean; includeClause15Item3?: boolean; includeClause33?: boolean },
): string[] {
  if (stage === "admissibility") {
    const keys = [
      "police-act-2565:87:p1",
      "kpkt-grievance-2567:8:p2",
      "kpkt-grievance-2567:10",
      options.includeClause15Item3 ? "kpkt-grievance-2567:15:(3)" : "kpkt-grievance-2567:15:(1)",
    ];
    if (options.includeClause33) keys.push("kpkt-grievance-2567:33");
    keys.push("kpkt-grievance-2567:48:(4)");
    return keys;
  }

  const primary = matchedDoctrines.find((d) => d.id !== "gpc-deep-004") || matchedDoctrines[0];

  if (stage === "procedure") {
    if (primary?.id === "gpc-deep-002") {
      return [
        "police-act-2565:76",
        "police-act-2565:78",
        "police-act-2565:81",
        "ktr-appointment-2567:7",
        ...(options.includeClause67 ? ["kpkt-grievance-2567:67"] : []),
      ];
    }
    if (primary?.id === "gpc-deep-001") {
      return [
        "police-act-2565:77",
        "police-act-2565:78",
        ...(options.includeClause67 ? ["kpkt-grievance-2567:67"] : []),
      ];
    }
    if (primary?.id === "gpc-deep-003") {
      return [
        "police-act-2565:77",
        "police-act-2565:80",
        "police-act-2565:81",
        "ktr-appointment-2567:7",
        ...(options.includeClause67 ? ["kpkt-grievance-2567:67"] : []),
      ];
    }
    return [
      "police-act-2565:76",
      "police-act-2565:78",
      "police-act-2565:81",
      "ktr-appointment-2567:7",
      ...(options.includeClause67 ? ["kpkt-grievance-2567:67"] : []),
    ];
  }

  // Discretion stage
  if (primary?.id === "gpc-deep-002") {
    return ["police-act-2565:60", "police-act-2565:82", "police-act-2565:90", "ktr-appointment-2567:47"];
  }
  if (primary?.id === "gpc-deep-003") {
    return ["police-act-2565:60", "police-act-2565:82", "ktr-appointment-2567:47"];
  }
  return ["police-act-2565:60", "police-act-2565:82", "ktr-appointment-2567:47"];
}

function buildDeterministicStages(
  caseData: IntakeCase,
  options: SynthesizeGrievanceOptions,
): {
  stages: SynthesizedStageOutput[];
  matchedDoctrines: DeepDoctrine[];
  timeliness: TimelinessEvaluation;
  gaps: string[];
  allReviewNotes: DraftReviewNote[];
  allCitations: VerbatimStatuteEntry[];
} {
  const pb = getPhrasebook();
  const caseKind = detectCaseKind(caseData);
  const petitionerTerm = caseKind === "appeal" ? "ผู้อุทธรณ์" : "ผู้ร้องทุกข์";
  const respondentTerm = caseKind === "appeal" ? "คู่กรณีในอุทธรณ์" : "คู่กรณีในการร้องทุกข์";
  const petitioner = toThaiDigits((caseData.petitionerName || petitionerTerm).trim());
  const subject = toThaiDigits((caseData.subject || "").trim());
  const respondentsList = (caseData.respondents || []).map((r) => toThaiDigits(r.name.trim())).filter(Boolean);
  const respondentSummary = respondentsList.length ? respondentsList.join(" และ ") : respondentTerm;

  const docs = caseData.documents || [];
  const complaintDocs = docs.filter((d) => d.slotType === "complaint");
  const responseDocs = docs.filter(
    (d) => d.slotType === "response_1" || d.slotType === "explanation" || d.slotType === "response_next",
  );
  const rebuttalDocs = docs.filter((d) => d.slotType === "rebuttal_1" || d.slotType === "rebuttal_next");

  const combinedText = [
    caseData.subject,
    caseData.petitionerName,
    caseData.petitionerPosition,
    respondentsList.join(" "),
    ...docs.map((d) => getDocText(d)),
    ...(caseData.draftBlocks || [])
      .filter((b) => b.blockType === "doc_section")
      .map((b) => b.content),
  ]
    .filter(Boolean)
    .join("\n");

  const doctrineMatches = matchDeepReasoningDoctrines(combinedText) as Array<{
    doctrine: DeepDoctrine;
    score: number;
  }>;
  const matchedDoctrines = doctrineMatches.map((m) => m.doctrine);
  const primaryDoctrine = matchedDoctrines.find((d) => d.id !== "gpc-deep-004") || matchedDoctrines[0];

  const datedFacts = extractDatedFacts(caseData);
  const timeliness = evaluateGrievanceTimeliness(caseData, options.timelinessOptions);
  const structureReport = checkDecisionStructure(caseData);

  const gaps: string[] = [];
  const allReviewNotes: DraftReviewNote[] = [];
  const allCitations: VerbatimStatuteEntry[] = [];

  if (!complaintDocs.length && !(caseData.draftBlocks || []).some((b) => b.blockType === "doc_section")) {
    gaps.push("ยังไม่พบเอกสารคำร้องทุกข์ในสำนวน กรุณาอัปโหลดไฟล์ PDF คำร้องทุกข์เพื่อให้ระบบสกัดข้อเท็จจริงจากเอกสารต้นฉบับ");
  }
  if (!responseDocs.length) {
    gaps.push(
      options.verdictDirection === "remedy"
        ? "ยังไม่พบคำแก้คำร้องทุกข์หรือคำชี้แจงของคู่กรณี (ตามกฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗ ข้อ ๕๐, ข้อ ๖๓ และข้อ ๖๗ ก่อนวินิจฉัยว่าผู้บังคับบัญชาไม่ปฏิบัติตามหลักเกณฑ์ ต้องเปิดโอกาสให้ทราบข้อเท็จจริงและโต้แย้งแสดงเหตุผลก่อน)"
        : "ยังไม่พบคำแก้คำร้องทุกข์หรือคำชี้แจงของคู่กรณี/ต้นสังกัด (ข้อ ๕๐ / ข้อ ๖๓ กฎ ก.พ.ค.ตร. ๒๕๖๗)",
    );
  }
  for (const note of timeliness.reviewNotes) {
    gaps.push(note);
  }
  if (!(caseData.meetingNo || "").trim() || !(caseData.meetingDateText || "").trim()) {
    gaps.push("ยังไม่ได้ระบุครั้งที่ประชุมและวันที่ประชุม ก.พ.ค.ตร. ในข้อมูลหัวเรื่องสำนวน");
  }
  for (const wrongTerm of structureReport.wrongPartyTermHits) {
    gaps.push(`พบคำเรียกคู่กรณีไม่ตรงประเภทเรื่อง ("${wrongTerm}") — กรุณาตรวจตาม${structureReport.ruleRef}`);
  }
  for (const d of matchedDoctrines) {
    for (const rc of d.riskChecks || []) {
      if (rc.severity === "HIGH") {
        gaps.push(`[${d.code}] ${rc.title}`);
      }
    }
  }

  // --- Stage 1: ข้อเท็จจริงจากการแสวงหาและเอกสารในสำนวน (ข้อ ๑๘ (๕)) ---
  const factsNotes: DraftReviewNote[] = [];
  const factsParagraphs: string[] = [];
  if (complaintDocs.length > 0 || (caseData.draftBlocks || []).some((b) => b.blockType === "doc_section")) {
    factsParagraphs.push(
      `${pb.establishedFactsLeadIn} ${petitionerTerm} (${petitioner}${caseData.petitionerPosition ? ` ตำแหน่ง ${toThaiDigits(caseData.petitionerPosition)}` : ""}) ยื่นคำร้องทุกข์ต่อ ก.พ.ค.ตร.${subject ? ` เรื่อง ${subject}` : ""} โดยมี ${respondentSummary} เป็น${respondentTerm}`,
    );
    if (datedFacts.length > 0) {
      const timeline = datedFacts
        .map((f, idx) => `(${toThaiDigits(String(idx + 1))}) เมื่อวันที่ ${f.dateThai} ปรากฏข้อความในเอกสาร${f.sourceLabel} ว่า ${f.sentence}`)
        .join(" ");
      factsParagraphs.push(`จากเอกสารในสำนวนปรากฏลำดับวันที่และเหตุการณ์ที่คู่กรณียกขึ้นอ้าง ดังนี้ ${timeline}`);
    } else if (complaintDocs.length > 0) {
      factsParagraphs.push(`สาระสำคัญตามเอกสารคำร้องทุกข์ปรากฏว่า ${condenseExcerpt(complaintDocs[0], 420)}`);
    }
  } else {
    factsParagraphs.push(
      `${pb.establishedFactsLeadIn} ปรากฏชื่อ${petitionerTerm} (${petitioner}) และ${respondentTerm} (${respondentSummary}) ตามข้อมูลทะเบียนสำนวน`,
    );
    factsNotes.push({
      id: makeNoteId("established_facts", 1),
      severity: "blocker",
      category: "missing_evidence",
      blockType: "established_facts",
      title: "ยังไม่มีเอกสารคำร้องทุกข์ในสำนวน",
      detail: "กรุณานำเข้าคำร้องทุกข์ คำแก้คำร้องทุกข์ และเอกสารพยานหลักฐาน ก่อนสรุปข้อเท็จจริงจากการแสวงหาเพิ่มเติมตามข้อ ๑๘ (๕)",
    });
  }
  const establishedFactsContent = toThaiDigits(factsParagraphs.join("\n\n"));

  // --- Stage 2: ประเด็นอำนาจของ ก.พ.ค.ตร. และเงื่อนไขในการร้องทุกข์ ---
  const admNotes: DraftReviewNote[] = [];
  const admKeys = selectStageCitationKeys(matchedDoctrines, "admissibility", {
    includeClause15Item3: Boolean(timeliness.knownEvidence?.deemedOffsetDays),
    includeClause33: timeliness.extendedByClause33 || timeliness.status === "needs_holiday_check",
  });
  const admLaw = buildVerbatimStatutoryParagraph(admKeys, "admissibility", admNotes);
  allCitations.push(...admLaw.resolved);

  for (const tNote of timeliness.reviewNotes) {
    admNotes.push({
      id: makeNoteId("admissibility", admNotes.length + 1),
      severity: timeliness.status === "pass" ? "info" : "blocker",
      category: timeliness.status === "conflict" ? "date_conflict" : "missing_evidence",
      blockType: "admissibility",
      title:
        timeliness.status === "conflict"
          ? "พบข้อมูลวันที่ขัดแย้งกัน"
          : timeliness.status === "needs_holiday_check"
            ? "ต้องตรวจวันหยุดราชการและหลักฐานการยื่นตามข้อ ๑๐ และข้อ ๓๓"
            : timeliness.status === "needs_dates"
              ? "ยังไม่พบหลักฐานวันทราบคำสั่งหรือวันยื่นคำร้องทุกข์ครบถ้วน"
              : "ตรวจสอบหลักฐานวันที่ต้นฉบับประกอบ",
      detail: tNote,
    });
  }

  // Strictly separate timeliness evidence from verdictDirection — NEVER state within/late without dates!
  const admAnalysisParagraphs: string[] = [];
  if (timeliness.status === "pass" && timeliness.dayDelta !== null && timeliness.knownEvidence && timeliness.filingEvidence) {
    const clause33Suffix =
      timeliness.extendedByClause33 && timeliness.adjustedDeadlineIso
        ? ` ซึ่งวันครบกำหนดเดิมตรงกับวันหยุดราชการจึงเลื่อนวันสุดท้ายเป็นวันที่ ${formatIsoToThaiDate(timeliness.adjustedDeadlineIso)} ตามข้อ ๓๓`
        : "";
    admAnalysisParagraphs.push(
      `พิจารณาแล้วเห็นว่า จากเอกสารในสำนวนปรากฏหลักฐานวันทราบหรือถือว่าทราบเหตุเมื่อวันที่ ${timeliness.knownDateText} (อ้างอิง ${timeliness.knownEvidence.docLabel} · ${timeliness.knownEvidence.clauseRef}) และวันยื่นคำร้องทุกข์เมื่อวันที่ ${timeliness.filingDateText} (อ้างอิง ${timeliness.filingEvidence.docLabel} · ${timeliness.filingEvidence.clauseRef}) คิดเป็นระยะเวลา ${toThaiDigits(String(timeliness.dayDelta))} วัน${clause33Suffix} จึงเป็นการยื่นภายในกำหนดสามสิบวันตามข้อ ๘ วรรคสอง ทั้งนี้ เห็นควรตรวจยืนยันสถานะข้าราชการตำรวจ อำนาจตามข้อ ๔๘ (๑) และสิทธิร้องทุกข์ตามข้อ ๔๘ (๒) และ (๓) ประกอบก่อนมีมติรับเรื่องไว้พิจารณาวินิจฉัย`,
    );
  } else if (timeliness.status === "fail_late" && timeliness.dayDelta !== null && timeliness.knownEvidence && timeliness.filingEvidence) {
    admAnalysisParagraphs.push(
      `พิจารณาแล้วเห็นว่า จากเอกสารในสำนวนปรากฏหลักฐานวันทราบหรือถือว่าทราบเหตุเมื่อวันที่ ${timeliness.knownDateText} (อ้างอิง ${timeliness.knownEvidence.docLabel}) และวันยื่นคำร้องทุกข์เมื่อวันที่ ${timeliness.filingDateText} (อ้างอิง ${timeliness.filingEvidence.docLabel}) คิดเป็นระยะเวลา ${toThaiDigits(String(timeliness.dayDelta))} วัน ซึ่งล่วงเลยกำหนดระยะเวลาสามสิบวันตามข้อ ๘ วรรคสอง อันเข้าลักษณะต้องห้ามมิให้รับไว้พิจารณาตามข้อ ๔๘ (๔) ทั้งนี้ คณะกรรมการพึงตรวจสอบหลักฐานใบรับคำร้องทุกข์ ตราไปรษณีย์ต้นทางตามข้อ ๑๐ และข้อเท็จจริงเกี่ยวกับวันทราบคำสั่งตามข้อ ๑๕ ก่อนมีคำวินิจฉัย`,
    );
  } else {
    // needs_dates | conflict | needs_holiday_check -> NEVER assert within/late regardless of verdictDirection!
    admAnalysisParagraphs.push(
      `พิจารณาแล้วเห็นว่า ข้อมูลวันที่ในสำนวนขณะนี้ยังไม่เพียงพอหรือยังมีข้อเท็จจริงที่ต้องตรวจสอบยืนยันเพิ่มเติมเกี่ยวกับวันทราบหรือถือว่าทราบคำสั่งตามข้อ ๑๕ วันยื่นคำร้องทุกข์หรือวันประทับตราไปรษณีย์ต้นทางตามข้อ ๑๐ และการนับวันหยุดราชการตามข้อ ๓๓ จึงยังไม่อาจสรุปเงื่อนไขด้านกำหนดระยะเวลาตามข้อ ๘ วรรคสอง และข้อ ๔๘ (๔) ได้ในชั้นนี้`,
    );
  }

  const admissibilityContent = toThaiDigits(
    [pb.admissibilityHeading, admLaw.text, ...admAnalysisParagraphs].join("\n\n"),
  );

  // --- Stage 3: ประเด็นที่ ๑ ความชอบด้วยขั้นตอนและกระบวนการตามกฎหมาย ---
  const procNotes: DraftReviewNote[] = [];
  const procKeys = selectStageCitationKeys(matchedDoctrines, "procedure", {
    includeClause67: options.verdictDirection === "remedy",
  });
  const procLaw = buildVerbatimStatutoryParagraph(procKeys, "merit_procedure", procNotes);
  allCitations.push(...procLaw.resolved);

  const procParagraphs: string[] = [pb.procedureHeading, procLaw.text];
  if (responseDocs.length > 0) {
    // Separate paragraph for respondent statement — NEVER appended inline to adjudicator reasoning!
    const respLabel = responseDocs[0].respondentName
      ? toThaiDigits(responseDocs[0].respondentName)
      : respondentTerm;
    procParagraphs.push(
      `สำหรับคำชี้แจงของ${respLabel} (เอกสาร ${responseDocs[0].originalFilename || "คำแก้คำร้องทุกข์"}) ปรากฏสาระสำคัญว่า ${condenseExcerpt(responseDocs[0], 340)}`,
    );
  } else {
    procNotes.push({
      id: makeNoteId("merit_procedure", procNotes.length + 1),
      severity: "warning",
      category: "missing_evidence",
      blockType: "merit_procedure",
      title: "ยังไม่พบคำแก้คำร้องทุกข์หรือรายงานการประชุมคณะกรรมการแต่งตั้ง",
      detail: "กรุณาตรวจสอบรายงานการประชุมคณะกรรมการพิจารณาการแต่งตั้งและคำชี้แจงของคู่กรณีก่อนวินิจฉัยความชอบด้วยขั้นตอน",
    });
  }

  if (options.verdictDirection === "inadmissible" && timeliness.status === "fail_late") {
    procParagraphs.push(
      "พิจารณาแล้วเห็นว่า หากคณะกรรมการมีมติไม่รับคำร้องทุกข์ไว้พิจารณาในประเด็นเงื่อนไขเบื้องต้นแล้ว ย่อมไม่จำต้องพิจารณาวินิจฉัยประเด็นความชอบด้วยขั้นตอนตามกฎหมายอีกต่อไป",
    );
  } else {
    procParagraphs.push(
      "พิจารณาแล้วเห็นว่า ประเด็นนี้ต้องตรวจสอบอำนาจของผู้บังคับบัญชาผู้มีอำนาจสั่งหรือเสนอแต่งตั้ง องค์ประกอบคณะกรรมการพิจารณาการแต่งตั้ง และลำดับขั้นตอนตามบทบัญญัติข้างต้นเทียบกับเอกสารรายงานการประชุมและคำสั่งแต่งตั้งในสำนวนเพื่อวินิจฉัยต่อไป",
    );
    procNotes.push({
      id: makeNoteId("merit_procedure", procNotes.length + 1),
      severity: "info",
      category: "structure",
      blockType: "merit_procedure",
      title: "รอกรรมการวินิจฉัยเหตุผลเฉพาะคดีในประเด็นที่ ๑",
      detail: "กรรมการสามารถกรอกเหตุผลด้วยตนเองหรือใช้ผู้ช่วยเสนอเหตุผลที่อ้างอิงเอกสารและตัวบทจริงในสำนวน",
    });
  }
  const meritProcedureContent = toThaiDigits(procParagraphs.join("\n\n"));

  // --- Stage 4: ประเด็นที่ ๒ การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม ---
  const discNotes: DraftReviewNote[] = [];
  const discKeys = selectStageCitationKeys(matchedDoctrines, "discretion", {});
  const discLaw = buildVerbatimStatutoryParagraph(discKeys, "merit_discretion", discNotes);
  allCitations.push(...discLaw.resolved);

  const discParagraphs: string[] = [pb.discretionHeading, discLaw.text];

  if (complaintDocs.length > 0) {
    discParagraphs.push(
      `ในส่วนคำกล่าวอ้างของ${petitionerTerm} (เอกสาร ${complaintDocs[0].originalFilename || "คำร้องทุกข์"}) ปรากฏสาระสำคัญว่า ${condenseExcerpt(complaintDocs[0], 380)}`,
    );
  } else {
    // NEVER fabricate petitioner claims when no complaint exists!
    discNotes.push({
      id: makeNoteId("merit_discretion", discNotes.length + 1),
      severity: "blocker",
      category: "missing_evidence",
      blockType: "merit_discretion",
      title: "ไม่พบเอกสารคำร้องทุกข์จึงเว้นส่วนคำกล่าวอ้างไว้",
      detail: "ระบบไม่สร้างข้อกล่าวอ้างแทนผู้ร้องทุกข์ กรุณานำเข้าคำร้องทุกข์ต้นฉบับเพื่อสรุปประเด็นข้อโต้แย้งและคำขอ",
    });
  }

  for (const [idx, d] of responseDocs.entries()) {
    const label = d.respondentName
      ? toThaiDigits(d.respondentName)
      : `${respondentTerm}${responseDocs.length > 1 ? `ที่ ${toThaiDigits(String(idx + 1))}` : ""}`;
    discParagraphs.push(
      `สำหรับกรณีที่ ${label} ชี้แจง (เอกสาร ${d.originalFilename || "คำแก้คำร้องทุกข์"}) ปรากฏสาระสำคัญว่า ${condenseExcerpt(d, 320)}`,
    );
  }

  if (rebuttalDocs.length > 0) {
    discParagraphs.push(
      `ส่วนที่${petitionerTerm}ชี้แจงโต้แย้งเพิ่มเติม (เอกสาร ${rebuttalDocs[0].originalFilename || "คำโต้แย้ง"}) ปรากฏสาระสำคัญว่า ${condenseExcerpt(rebuttalDocs[0], 280)}`,
    );
  }

  // Neutral framing in rule engine — NO pre-baked reasoning supporting a verdict flag without evidence!
  if (options.verdictDirection === "inadmissible" && timeliness.status === "fail_late") {
    discParagraphs.push(
      "พิจารณาแล้วเห็นว่า หากคณะกรรมการมีมติไม่รับคำร้องทุกข์ไว้พิจารณาในประเด็นเงื่อนไขเบื้องต้นแล้ว ย่อมไม่จำต้องพิจารณาวินิจฉัยประเด็นการใช้ดุลพินิจอีกต่อไป",
    );
  } else {
    discParagraphs.push(
      `พิจารณาแล้วเห็นว่า ประเด็นนี้คณะกรรมการพึงชั่งน้ำหนักพยานหลักฐานและข้อเท็จจริงจากทั้งสองฝ่ายประกอบหลักเกณฑ์ตามระบบคุณธรรม ความเสมอภาค ความรู้ความสามารถ และลำดับอาวุโสตามบทบัญญัติข้างต้นเพื่อวินิจฉัยต่อไป`,
    );
    discNotes.push({
      id: makeNoteId("merit_discretion", discNotes.length + 1),
      severity: "info",
      category: "structure",
      blockType: "merit_discretion",
      title: "รอกรรมการชั่งน้ำหนักพยานหลักฐานและระบุเหตุผลในประเด็นที่ ๒",
      detail:
        complaintDocs.length === 0
          ? "ยังขาดคำร้องทุกข์และพยานหลักฐาน กรุณานำเข้าเอกสารก่อนกำหนดเหตุผล"
          : "สามารถบันทึกเหตุผลด้วยตนเอง หรือบันทึกแนวทางผลโดยกรรมการแล้วเรียกผู้ช่วยเสนอเหตุผลที่ผูกหลักฐานจริงในสำนวน",
    });
  }

  const meritDiscretionContent = toThaiDigits(discParagraphs.join("\n\n"));

  // --- Stage 5: จึงวินิจฉัย (ข้อ ๑๘ (๘)) ---
  const verdictNotes: DraftReviewNote[] = [];
  let verdictContent = "";
  if (options.verdictDirection === "remedy") {
    verdictContent = options.nearRetirement
      ? `${pb.verdictRemedy}\n\n${pb.verdictRemedyNearRetirement}`
      : pb.verdictRemedy;
  } else if (options.verdictDirection === "dismiss") {
    verdictContent = pb.verdictDismiss;
  } else if (options.verdictDirection === "inadmissible") {
    verdictContent = pb.verdictInadmissible;
    if (timeliness.status !== "fail_late") {
      verdictNotes.push({
        id: makeNoteId("verdict", 1),
        severity: "blocker",
        category: "missing_evidence",
        blockType: "verdict",
        title: "ตั้งแนวทางไม่รับคำร้องทุกข์แต่ยังไม่มีข้อยุติด้านเงื่อนไขรับเรื่อง",
        detail: "กรุณาระบุเหตุต้องห้ามรับไว้พิจารณาตามข้อ ๔๘ (๑)–(๖) และพยานหลักฐานประกอบให้ชัดก่อนลงนาม",
      });
    }
  } else {
    verdictContent = pb.verdictNeutralPending;
  }
  verdictContent = toThaiDigits(verdictContent);

  const stageContentMap: Record<DecisionStageBlockType, { content: string; notes: DraftReviewNote[]; citations: VerbatimStatuteEntry[] }> = {
    established_facts: { content: establishedFactsContent, notes: factsNotes, citations: [] },
    admissibility: { content: admissibilityContent, notes: admNotes, citations: admLaw.resolved },
    merit_procedure: { content: meritProcedureContent, notes: procNotes, citations: procLaw.resolved },
    merit_discretion: { content: meritDiscretionContent, notes: discNotes, citations: discLaw.resolved },
    verdict: { content: verdictContent, notes: verdictNotes, citations: [] },
  };

  const requested =
    options.targetStages && options.targetStages.length > 0
      ? DECISION_STAGE_ORDER.filter((s) => options.targetStages!.includes(s))
      : [...DECISION_STAGE_ORDER];

  const stages: SynthesizedStageOutput[] = requested.map((blockType) => {
    const entry = stageContentMap[blockType];
    const pr = proofreadText(entry.content, { caseKind });
    const toneWarnings = pr.issues
      .filter((i) => i.type === "judicial_tone")
      .map((i) => `"${i.found}" → ${i.suggestion}`);
    const styleWarnings = pr.issues
      .filter((i) => i.type === "style_wordiness" || i.type === "party_term_mismatch")
      .map((i) => `"${i.found}" → ${i.suggestion}`);
    allReviewNotes.push(...entry.notes);
    return {
      blockType,
      title: DECISION_STAGE_LABELS[blockType],
      content: entry.content,
      toneWarnings,
      styleWarnings,
      reviewNotes: entry.notes,
      statuteCitations: entry.citations,
      aiCallStatus: "not_applicable",
    };
  });

  // Deduplicate citations by citationKey
  const uniqueCitations = Array.from(
    new Map(allCitations.map((c) => [c.citationKey, c])).values(),
  );

  return {
    stages,
    matchedDoctrines,
    timeliness,
    gaps,
    allReviewNotes,
    allCitations: uniqueCitations,
  };
}

/**
 * Lane A — Pure Language & Paragraph Polishing (NO verdict direction, NO customGuidance,
 * NO verdict stage, NO whole-case dump, 2-layer PII & confidentiality gate, quote protection,
 * and post-AI meaning/citation/number/negation integrity guard).
 */
async function polishWithFreeAi(params: {
  caseData: IntakeCase;
  baseStages: SynthesizedStageOutput[];
  options: SynthesizeGrievanceOptions;
}): Promise<{
  stages: SynthesizedStageOutput[];
  modeUsed: SynthesisMode;
  aiCallStatus: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
  notices: string[];
}> {
  const { caseData, baseStages, options } = params;
  const mode = options.mode || "gemini_free";
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const notices: string[] = [];

  if (mode === "rule_free") {
    return { stages: baseStages, modeUsed: "rule_free", aiCallStatus: "not_applicable", notices };
  }

  // Lane A NEVER polishes the operative verdict stage and NEVER sends verdict direction or case-wide docs
  const polishableStages = baseStages.filter((s) => s.blockType !== "verdict" && s.content.trim().length > 0);
  if (polishableStages.length === 0) {
    notices.push("ไม่มีส่วนเนื้อหาที่อยู่ในขอบเขตการเกลาสำนวน (ส่วนสรุปคำวินิจฉัยไม่ส่งให้ AI เกลาภาษา)");
    return { stages: baseStages, modeUsed: "rule_free", aiCallStatus: "not_applicable", notices };
  }

  // Strictly FREE-ONLY providers (Gemini Free Tier or local Ollama). NEVER touches paid API keys!
  let endpoint = "";
  let apiKey = "";
  let model = "";
  if (mode === "gemini_free") {
    apiKey = String(options.geminiApiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error(
        "ยังไม่ได้ระบุ Google Gemini API Key (ฟรี 0 บาทจาก Google AI Studio) — กรุณากรอกคีย์ฟรีหรือใช้โหมดฐานคิดเชิงลึก 0 บาทออฟไลน์",
      );
    }
    endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    model = (process.env.GEMINI_FREE_MODEL || "gemini-2.5-flash").trim();
  } else {
    const base = String(
      options.ollamaBaseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
    )
      .trim()
      .replace(/\/+$/, "");
    endpoint = `${base}/chat/completions`;
    apiKey = "ollama";
    model = String(options.ollamaModel || process.env.OLLAMA_MODEL || "qwen2.5:7b").trim();
  }

  // Protect verbatim statutory quotes in each stage before PII masking
  const quoteMapsByStage = new Map<string, Array<{ token: string; original: string }>>();
  const protectedStages = polishableStages.map((s) => {
    const q = protectVerbatimQuotes(s.content);
    quoteMapsByStage.set(s.blockType, q.quoteMap);
    return {
      blockType: s.blockType,
      title: s.title,
      content: q.protectedText,
    };
  });

  // Minimal polishing payload: ONLY selected prose stages — NO verdict_direction, NO custom_guidance, NO whole-case dump!
  const payloadObj = {
    task: "polish_thai_administrative_decision_prose",
    stages: protectedStages,
  };

  // Run 2-layer PII & confidentiality gate over BOTH the payload AND all case documents/guidance
  const sensitiveValues = buildCaseSensitiveValues(caseData);
  const fullPiiScanText = [
    JSON.stringify(payloadObj),
    ...(caseData.documents || []).map((d) => getDocText(d)),
  ].join("\n");
  const fullScan = inspectAndRedactForAi(fullPiiScanText, sensitiveValues, {
    blockOnThirdPartyPerson: mode === "gemini_free",
  });

  const payloadGate = inspectAndRedactForAi(JSON.stringify(payloadObj), sensitiveValues, {
    blockOnThirdPartyPerson: mode === "gemini_free",
  });

  if (!payloadGate.allowed || !fullScan.allowed) {
    const combinedReasons = Array.from(
      new Set([...payloadGate.blockedReasons, ...fullScan.blockedReasons]),
    );
    notices.push(...combinedReasons);
    const blockedStages = baseStages.map((s) => ({
      ...s,
      aiCallStatus: "blocked_pii" as const,
      reviewNotes: [
        ...s.reviewNotes,
        ...(s.blockType === polishableStages[0]?.blockType
          ? [
              {
                id: makeNoteId(s.blockType, s.reviewNotes.length + 1),
                severity: "warning" as const,
                category: "pii_blocked" as const,
                blockType: s.blockType,
                title: "หยุดการส่งข้อมูลไปเกลาภาษาด้วย AI ตามแนวทางข้อ ๒",
                detail: combinedReasons.join(" | "),
              },
            ]
          : []),
      ],
    }));
    return {
      stages: blockedStages,
      modeUsed: "rule_free",
      aiCallStatus: "blocked_pii",
      notices,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SHARED_POLISHING_SYSTEM_PROMPT },
          { role: "user", content: payloadGate.maskedText },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        res.status === 401 || res.status === 403
          ? "Gemini API Key ไม่ถูกต้องหรือถูกจำกัดสิทธิ์"
          : res.status === 429
            ? "โควตาฟรีของ Gemini ถึงขีดจำกัดชั่วคราว กรุณารอสักครู่หรือใช้โหมดฐานคิดเชิงลึก 0 บาท"
            : `บริการเกลาภาษา AI ฟรีตอบกลับ HTTP ${res.status}${errText ? ` (${errText.slice(0, 120)})` : ""}`,
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = String(json?.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = JSON.parse(rawContent) as {
      stages?: Array<{ blockType?: string; content?: string }>;
    };
    const byType = new Map<string, string>();
    for (const s of parsed?.stages || []) {
      if (s?.blockType && typeof s?.content === "string" && s.content.trim()) {
        byType.set(s.blockType, s.content.trim());
      }
    }

    const caseKind = detectCaseKind(caseData);
    let anyAccepted = false;
    let anyRejected = false;

    const polished: SynthesizedStageOutput[] = baseStages.map((base) => {
      if (base.blockType === "verdict") {
        return { ...base, aiCallStatus: "not_applicable" };
      }

      const aiMaskedCandidate = byType.get(base.blockType);
      if (!aiMaskedCandidate) {
        return { ...base, aiCallStatus: "not_applicable" };
      }

      const quoteMap = quoteMapsByStage.get(base.blockType) || [];
      const quoteRestore = restoreVerbatimQuotes(aiMaskedCandidate, quoteMap);
      const restoredCandidate = toThaiDigits(restorePseudonyms(quoteRestore.text, payloadGate.mapping));

      const integrity = verifyPolishedTextIntegrity(base.content, restoredCandidate, {
        quoteTokens: quoteRestore.missingTokens.length > 0 ? quoteRestore.missingTokens : [],
      });

      if (quoteRestore.missingTokens.length > 0 || !integrity.accepted) {
        anyRejected = true;
        const rejectReasons = [
          ...(quoteRestore.missingTokens.length > 0
            ? [`คำตอบ AI ลบหรือแก้ไขข้อความตัวบทคัดตรง (${quoteRestore.missingTokens.join(", ")})`]
            : []),
          ...integrity.reasons,
        ];
        notices.push(`คงร่างเดิมส่วน "${base.title}": ${rejectReasons.join("; ")}`);
        return {
          ...base,
          aiCallStatus: "rejected_by_guard",
          reviewNotes: [
            ...base.reviewNotes,
            {
              id: makeNoteId(base.blockType, base.reviewNotes.length + 1),
              severity: "warning",
              category: "ai_diff_rejected",
              blockType: base.blockType,
              title: "ปฏิเสธข้อความเกลาภาษาจาก AI เพราะเปลี่ยนสาระหรือเพิ่มข้อกฎหมาย",
              detail: rejectReasons.join(" | "),
              originalSnippet: base.content.slice(0, 200),
              suggestedSnippet: restoredCandidate.slice(0, 200),
            },
          ],
        };
      }

      anyAccepted = true;
      const pr = proofreadText(restoredCandidate, { caseKind });
      const toneWarnings = pr.issues
        .filter((i) => i.type === "judicial_tone")
        .map((i) => `"${i.found}" → ${i.suggestion}`);
      const styleWarnings = pr.issues
        .filter((i) => i.type === "style_wordiness" || i.type === "party_term_mismatch")
        .map((i) => `"${i.found}" → ${i.suggestion}`);

      return {
        ...base,
        content: restoredCandidate,
        toneWarnings,
        styleWarnings,
        aiCallStatus: "applied",
      };
    });

    return {
      stages: polished,
      modeUsed: anyAccepted ? mode : "rule_free",
      aiCallStatus: anyAccepted ? "applied" : anyRejected ? "rejected_by_guard" : "not_applicable",
      notices,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeGrievanceDecision(
  caseData: IntakeCase,
  options: SynthesizeGrievanceOptions,
): Promise<SynthesizeGrievanceResult> {
  const mode = options.mode || "rule_free";
  const deterministic = buildDeterministicStages(caseData, { ...options, mode: "rule_free" });

  let finalStages = deterministic.stages;
  let modeUsed: SynthesisMode = "rule_free";
  let aiCallStatus: SynthesizeGrievanceResult["aiCallStatus"] = "not_applicable";
  let fallbackNotice: string | undefined;
  const aiGuardNotices: string[] = [];

  if (mode === "gemini_free" || mode === "ollama_free") {
    try {
      const polished = await polishWithFreeAi({
        caseData,
        baseStages: deterministic.stages,
        options,
      });
      finalStages = polished.stages;
      modeUsed = polished.modeUsed;
      aiCallStatus = polished.aiCallStatus;
      aiGuardNotices.push(...polished.notices);
      if (polished.aiCallStatus === "blocked_pii" || polished.aiCallStatus === "rejected_by_guard") {
        fallbackNotice = polished.notices.join(" · ");
      }
    } catch (err) {
      fallbackNotice = `${err instanceof Error ? err.message : "เกลาด้วย AI ฟรีไม่สำเร็จ"} — ระบบใช้ผลสังเคราะห์จากฐานคิดเชิงลึก 0 บาทออฟไลน์ให้แทนเรียบร้อยแล้ว`;
      finalStages = deterministic.stages.map((s) => ({ ...s, aiCallStatus: "failed" as const }));
      modeUsed = "rule_free";
      aiCallStatus = "failed";
      aiGuardNotices.push(fallbackNotice);
    }
  }

  const toneWarningCount = finalStages.reduce((sum, s) => sum + s.toneWarnings.length, 0);
  const styleWarningCount = finalStages.reduce((sum, s) => sum + s.styleWarnings.length, 0);
  const allReviewNotes = finalStages.flatMap((s) => s.reviewNotes);

  const summary: SynthesisSummaryMetadata = {
    mode: modeUsed,
    verdictDirection: options.verdictDirection,
    nearRetirement: Boolean(options.nearRetirement),
    matchedDoctrines: deterministic.matchedDoctrines.map((d) => ({
      code: d.code,
      title: d.shortTitle || d.title,
    })),
    admissibilityStatus: deterministic.timeliness.status,
    dayDelta: deterministic.timeliness.dayDelta,
    gaps: deterministic.gaps,
    toneWarningCount,
    styleWarningCount,
    reviewNotes: allReviewNotes,
    statuteCitations: deterministic.allCitations.map((c) => ({
      citationKey: c.citationKey,
      actTitle: c.actTitle,
      sectionLabel: c.sectionLabel,
      source: c.source,
      verificationLevel: c.verificationLevel,
    })),
    aiGuardNotices: aiGuardNotices.length ? aiGuardNotices : undefined,
    customGuidance: (options.customGuidance || "").trim() || undefined,
    generatedBy: options.actorName || "แอดมิน / กรรมการ ก.พ.ค.ตร.",
    generatedAt: new Date().toISOString(),
  };

  return {
    stages: finalStages,
    summary,
    timeliness: deterministic.timeliness,
    modeUsed,
    aiCallStatus,
    fallbackNotice,
  };
}
