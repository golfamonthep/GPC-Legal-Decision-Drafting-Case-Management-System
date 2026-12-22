import { extractNumericAudits, normalizeThaiText, toThaiDigits } from "./proofreader";
import type { IntakeSlotType, NumericCategory } from "./types";

export type CondenseLevel = "standard" | "light";

export interface CondenseInput {
  text: string;
  slotType: IntakeSlotType;
  respondentName?: string;
  level?: CondenseLevel;
}

export interface TrimmedItemRecord {
  reason: "boilerplate" | "duplicate" | "quoted_law" | "low_signal";
  reasonLabel: string;
  excerpt: string;
}

export interface OmittedNumberWarning {
  category: NumericCategory;
  value: string;
  context: string;
}

export interface CondenseResult {
  condensedText: string;
  level: CondenseLevel;
  slotType: IntakeSlotType;
  stats: {
    originalChars: number;
    condensedChars: number;
    reductionPct: number;
    totalParagraphs: number;
    keptParagraphs: number;
    duplicateCount: number;
    quotedLawCount: number;
    boilerplateCount: number;
    fillerCount: number;
  };
  preservedNumbersCount: number;
  omittedNumbers: OmittedNumberWarning[];
  trimmedItems: TrimmedItemRecord[];
}

const PURE_BOILERPLATE_LINE_RES: RegExp[] = [
  /^(?:บันทึกข้อความ|หนังสือร้องทุกข์|คำร้องทุกข์|คำแก้คำร้องทุกข์|คำชี้แจงคำร้องทุกข์|คำโต้แย้งคำแก้คำร้องทุกข์|คำคัดค้านคำแก้คำร้องทุกข์)\s*$/,
  /^(?:ส่วนราชการ|ที่\s*[\d๐-๙./-]+|วันที่\s*[\d๐-๙]+\s+[ก-๙.]+\s*[\d๐-๙]{2,4})\s*$/,
  /^(?:เรียน|กราบเรียน)\s+(?:ประธาน|คณะกรรมการ|ก\.พ\.ค\.ตร\.|กรรมการ).{0,100}$/,
  /^(?:อ้างถึง|สิ่งที่ส่งมาด้วย|เอกสารแนบท้าย)\s*[:：]?\s*.{0,160}$/,
  /^(?:จึงเรียนมาเพื่อโปรดพิจารณา|ขอแสดงความนับถือ|ควรมิควรแล้วแต่จะโปรด|สำเนาถูกต้อง|รับรองสำเนาถูกต้อง)\s*\.?$/,
  /^\(?ลงชื่อ\)?\s*[._\s-]{2,}.*$/,
  /^(?:หน้า\s*[\d๐-๙]+(?:\s*(?:\/|จาก)\s*[\d๐-๙]+)?|-\s*[\d๐-๙]+\s*-)\s*$/,
  /^(?:[\d๐-๙]+[.)]?\s*)?สำเนา(?:คำสั่ง|หนังสือ|ประกาศ|ประวัติ|บันทึก|บัตร|รายงาน|เอกสาร).{0,120}(?:จำนวน\s*[\d๐-๙]+\s*(?:แผ่น|หน้า|ฉบับ|ชุด)|เอกสารแนบ(?:ท้าย)?หมายเลข)/,
];

const ATTACHMENT_ONLY_SENTENCE_RE =
  /^(?:รายละเอียด(?:เพิ่มเติม)?ปรากฏตาม|ทั้งนี้\s*ปรากฏรายละเอียดตาม|ดังปรากฏตาม|ตาม(?:เอกสารแนบ|สิ่งที่ส่งมาด้วย)).{0,140}(?:แนบท้าย|สิ่งที่ส่งมาด้วย|หมายเลข\s*[\d๐-๙]+).*$/;

const ENVELOPE_LEADIN_RES: Record<"petitioner" | "respondent", RegExp[]> = {
  petitioner: [
    /^(?:ข้าพเจ้า|ผู้ร้องทุกข์)\s*(?:ขอเรียนชี้แจง|ขอยื่นคำร้องทุกข์|ขอร้องทุกข์|ขอโต้แย้ง|ขอคัดค้าน)(?:ต่อ\s*ก\.พ\.ค\.ตร\.)?(?:\s*สรุปความได้ว่า|\s*ดังต่อไปนี้|\s*ดังนี้|\s*มีรายละเอียดดังนี้)?\s*[:：]?\s*/,
    /^(?:สรุปความได้ว่า|ความว่า|ดังต่อไปนี้|ดังนี้)\s*[:：]?\s*/,
  ],
  respondent: [
    /^(?:ข้าพเจ้า|คู่กรณี(?:ในการร้องทุกข์)?(?:ที่\s*[\d๐-๙]+)?|ผู้ถูกร้องทุกข์)\s*(?:ขอแก้คำร้องทุกข์|ขอชี้แจงคำร้องทุกข์|ขอเรียนชี้แจง)(?:ต่อ\s*ก\.พ\.ค\.ตร\.)?(?:\s*สรุปความได้ว่า|\s*ดังต่อไปนี้|\s*ดังนี้|\s*มีรายละเอียดดังนี้)?\s*[:：]?\s*/,
    /^(?:สรุปความได้ว่า|ความว่า|ดังต่อไปนี้|ดังนี้)\s*[:：]?\s*/,
  ],
};

// Domain importance anchor dictionaries tailored to ก.พ.ค.ตร. proceedings
const IDENTITY_SIGNALS = [
  "ดำรงตำแหน่ง",
  "อาวุโส",
  "ลำดับที่",
  "ครองตำแหน่ง",
  "รับราชการ",
  "ผลงาน",
  "ประสบการณ์",
  "ไม่เคยถูกลงโทษ",
  "ไม่เคยถูกตั้งกรรมการ",
  "ความรู้ความสามารถ",
  "ประเมิน",
  "รักษาราชการแทน",
];

const ORDER_TRIGGER_SIGNALS = [
  "คำสั่ง",
  "ลงวันที่",
  "มติ ก.ตร.",
  "ประกาศ",
  "แต่งตั้ง",
  "โยกย้าย",
  "เลื่อนตำแหน่ง",
  "วาระประจำปี",
  "ทราบคำสั่ง",
  "ได้รับแจ้ง",
  "คัดเลือก",
  "บัญชีอาวุโส",
];

const CORE_LEGAL_SIGNALS = [
  "ไม่ชอบด้วยกฎหมาย",
  "ไม่เป็นธรรม",
  "ขัดต่อ",
  "เลือกปฏิบัติ",
  "ดุลยพินิจ",
  "มิชอบ",
  "ไม่สุจริต",
  "ไม่สมัครใจ",
  "ข้ามอาวุโส",
  "ขาดคุณสมบัติ",
  "มาตรา",
  "กฎ ก.ตร.",
  "ข้อกำหนด ก.ตร.",
  "พระราชบัญญัติ",
  "พ.ร.บ.",
  "ระเบียบ",
  "หลักเกณฑ์",
  "เหตุผล",
  "ประเด็น",
  "ข้อเท็จจริง",
  "ร้อยละ",
  "โควตา",
];

const RESPONSE_SIGNALS = [
  "ดำเนินการตาม",
  "ชอบด้วยกฎหมาย",
  "เห็นชอบ",
  "เสนอแนะ",
  "พิจารณาแล้ว",
  "ตามหลักเกณฑ์",
  "มีมติ",
  "ไม่ขัดต่อ",
  "เหมาะสมแล้ว",
  "กรอบอำนาจหน้าที่",
  "ชี้แจง",
  "แก้คำร้องทุกข์",
];

const REBUTTAL_SIGNALS = [
  "โต้แย้ง",
  "คัดค้าน",
  "ไม่เป็นความจริง",
  "คลาดเคลื่อน",
  "ฟังไม่ขึ้น",
  "ขัดแย้งกับ",
  "ไม่ปรากฏหลักฐาน",
  "กล่าวอ้าง",
  "บิดเบือน",
];

const PRAYER_SIGNALS = [
  "จึงขอ",
  "ขอให้ ก.พ.ค.ตร.",
  "ขอให้คณะกรรมการ",
  "เพิกถอน",
  "แก้ไขคำสั่ง",
  "เยียวยา",
  "ยกคำร้องทุกข์",
  "เห็นควรยกคำร้องทุกข์",
  "ยืนยันตามคำสั่ง",
  "คืนสิทธิ",
  "ให้ความเป็นธรรม",
  "มีคำวินิจฉัย",
];

const NUMBERED_HEAD_RE =
  /^(?:ข้อ\s*[\d๐-๙]+|ประเด็นที่\s*[\d๐-๙]+|ประการที่\s*[\d๐-๙]+|\([\d๐-๙]+\)|[\d๐-๙]+[.)]\s+)/;

const CRITICAL_NUM_CATEGORIES = new Set<NumericCategory>([
  "order_no",
  "case_no",
  "date",
  "seniority",
  "statute",
  "percentage",
]);

function isPetitionerSlot(slot: IntakeSlotType): boolean {
  return slot === "complaint" || slot === "rebuttal_1" || slot === "rebuttal_next";
}

function makeTrigrams(text: string): Set<string> {
  const cleaned = toThaiDigits(text)
    .replace(/[\s\u200B-\u200D\uFEFF.,:;()\[\]{}"'“”\-–—/]+/g, "")
    .toLowerCase();
  const grams = new Set<string>();
  if (cleaned.length < 3) {
    if (cleaned) grams.add(cleaned);
    return grams;
  }
  for (let i = 0; i <= cleaned.length - 3; i += 1) {
    grams.add(cleaned.slice(i, i + 3));
  }
  return grams;
}

function trigramOverlap(a: Set<string>, b: Set<string>): { dice: number; containment: number } {
  if (a.size === 0 || b.size === 0) return { dice: 0, containment: 0 };
  let inter = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const g of small) {
    if (big.has(g)) inter += 1;
  }
  const dice = (2 * inter) / (a.size + b.size);
  const containment = inter / Math.min(a.size, b.size);
  return { dice, containment };
}

function isPureBoilerplateLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (t.length <= 3 && /^[-–—•*._\d๐-๙]+$/.test(t)) return true;
  return PURE_BOILERPLATE_LINE_RES.some((re) => re.test(t));
}

function segmentIntoParagraphs(rawText: string): {
  paragraphs: string[];
  boilerplateRemoved: TrimmedItemRecord[];
} {
  const normalized = toThaiDigits(normalizeThaiText(rawText));
  const rawBlocks = normalized.split(/\n\s*\n/);
  const paragraphs: string[] = [];
  const boilerplateRemoved: TrimmedItemRecord[] = [];

  for (const rawBlock of rawBlocks) {
    const lines = rawBlock
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;

    // Merge wrapped OCR lines inside a block while preserving explicit numbered sub-items
    const subParas: string[] = [];
    for (const ln of lines) {
      if (isPureBoilerplateLine(ln)) {
        boilerplateRemoved.push({
          reason: "boilerplate",
          reasonLabel: "หัว-ท้ายหนังสือ/เอกสารแนบ",
          excerpt: ln.slice(0, 120),
        });
        continue;
      }
      if (!subParas.length || NUMBERED_HEAD_RE.test(ln)) {
        subParas.push(ln);
      } else {
        subParas[subParas.length - 1] = `${subParas[subParas.length - 1]} ${ln}`;
      }
    }

    for (const sp of subParas) {
      const compact = sp.replace(/[ \t]{2,}/g, " ").trim();
      if (!compact) continue;
      if (ATTACHMENT_ONLY_SENTENCE_RE.test(compact) && compact.length < 180) {
        boilerplateRemoved.push({
          reason: "boilerplate",
          reasonLabel: "ข้อความอ้างเอกสารแนบ",
          excerpt: compact.slice(0, 120),
        });
        continue;
      }
      paragraphs.push(compact);
    }
  }

  return { paragraphs, boilerplateRemoved };
}

function extractStatuteCitations(text: string): string[] {
  const hits: string[] = [];
  const re =
    /(?:มาตรา\s*[๐-๙]+(?:\s*วรรค[ก-๙]+)?|ข้อ\s*[๐-๙]+(?:\s*\([๐-๙]+\))?|พระราชบัญญัติ[ก-๙\s]{3,45}พ\.ศ\.\s*[๐-๙]{4}|พ\.ร\.บ\.[ก-๙\s]{2,35}พ\.ศ\.\s*[๐-๙]{4}|กฎ\s*ก\.ตร\.[ก-๙\s]{3,55}(?:พ\.ศ\.\s*[๐-๙]{4})?|ข้อกำหนด\s*ก\.ตร\.[ก-๙\s]{3,55}(?:พ\.ศ\.\s*[๐-๙]{4})?)/g;
  for (const m of text.matchAll(re)) {
    const clean = m[0].replace(/\s+/g, " ").trim();
    if (clean && !hits.includes(clean)) hits.push(clean);
  }
  return hits;
}

/**
 * Detects long copy-pasted verbatim statute/regulation paragraphs (e.g. quoting 5+ lines of the Police Act)
 * that do NOT contain party-specific factual arguments, and condenses them to crisp citation references.
 */
function tryCondenseQuotedStatute(paragraph: string): string | null {
  if (paragraph.length < 240) return null;

  const hasQuoteCue =
    /(?:บัญญัติว่า|กำหนดว่า|มีใจความว่า|ความว่า|ให้ดำเนินการดังต่อไปนี้|โดยให้มีหลักเกณฑ์ดังต่อไปนี้)/.test(
      paragraph,
    );
  const citations = extractStatuteCitations(paragraph);
  if (!hasQuoteCue || citations.length === 0) return null;

  // Never condense if this paragraph contains concrete party-specific facts, dates, orders, or prayers!
  const hasPartyFacts =
    /(?:ผู้ร้องทุกข์|ข้าพเจ้า|คำสั่ง(?:ที่|\s*ตร\.)|ลงวันที่|ไม่เป็นธรรม|จึงขอ|ขอให้\s*ก\.พ\.ค\.ตร\.|โต้แย้ง|คัดค้าน|ยกคำร้องทุกข์|รักษาราชการแทน)/.test(
      paragraph,
    );
  if (hasPartyFacts) return null;

  // Keep any brief intro before the quote cue if concise, then cite all referenced statutes cleanly
  const citedList = citations.slice(0, 6).join(" ");
  return `โดยอ้างอิงบทบัญญัติและหลักเกณฑ์ตาม${citedList}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizePartyVoice(
  paragraphs: string[],
  slotType: IntakeSlotType,
  respondentName?: string,
): string[] {
  const isPet = isPetitionerSlot(slotType);
  const actorTerm = isPet
    ? "ผู้ร้องทุกข์"
    : respondentName?.trim()
      ? toThaiDigits(respondentName.trim())
      : "คู่กรณี";
  const dupActorRe = new RegExp(`${escapeRegExp(actorTerm)}\\s*${escapeRegExp(actorTerm)}`, "g");

  return paragraphs
    .map((p, idx) => {
      let s = p;
      // Strip redundant envelope lead-in ONLY on the opening paragraph so it flows cleanly after draftComposer's lead-in
      if (idx === 0) {
        const leadRes = isPet ? ENVELOPE_LEADIN_RES.petitioner : ENVELOPE_LEADIN_RES.respondent;
        for (const re of leadRes) {
          s = s.replace(re, "").trim();
        }
      }
      // Convert first-person pronouns cleanly into third-person ก.พ.ค.ตร. narrative voice
      s = s.replace(/(?:ข้าพเจ้า|กระผม|ดิฉัน)/g, actorTerm);
      // Avoid accidental double pronoun (regex-escaped so names with "(ก.ตร.)" never crash!)
      s = s.replace(dupActorRe, actorTerm);
      // Trim trailing "รายละเอียดปรากฏตามเอกสารแนบ..." noise tacked onto the end of a paragraph
      s = s.replace(
        /\s*(?:รายละเอียด(?:เพิ่มเติม)?ปรากฏตาม|ทั้งนี้\s*ปรากฏรายละเอียดตาม)\s*(?:เอกสารแนบ(?:ท้าย)?|สิ่งที่ส่งมาด้วย)[^.。\n]{0,120}$/,
        "",
      );
      return s.replace(/[ \t]{2,}/g, " ").trim();
    })
    .filter(Boolean);
}

function extractAuditsFromText(docId: string, text: string) {
  return extractNumericAudits(docId, [
    {
      pageNo: 1,
      extractionMode: "manual",
      avgConfidence: 1,
      text,
      lines: [],
    },
  ]);
}

function countRichNumericFacts(text: string): number {
  const audits = extractAuditsFromText("tmp", text);
  return audits.filter((a) => CRITICAL_NUM_CATEGORIES.has(a.category)).length;
}

function deduplicateLongParagraphClauses(paragraph: string): {
  text: string;
  removed: TrimmedItemRecord[];
} {
  // For single long OCR paragraphs (>180 chars), split on Thai discourse cues and deduplicate repeated clauses
  if (paragraph.length < 180) return { text: paragraph, removed: [] };
  const parts = paragraph
    .split(/(?=\s+(?:นอกจากนี้|อนึ่ง|ทั้งนี้|ดังนั้น|อย่างไรก็ตาม|ประการที่\s*[๐-๙]+|ข้อ\s*[๐-๙]+))/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return { text: paragraph, removed: [] };

  const stripDiscourseLead = (s: string) =>
    s.replace(/^(?:นอกจากนี้|อนึ่ง|ทั้งนี้|ดังนั้น|อย่างไรก็ตาม)\s*/, "").trim();

  const kept: Array<{ text: string; grams: Set<string>; richness: number }> = [];
  const removed: TrimmedItemRecord[] = [];
  for (const part of parts) {
    if (ATTACHMENT_ONLY_SENTENCE_RE.test(part) && part.length < 180) {
      removed.push({
        reason: "boilerplate",
        reasonLabel: "ข้อความอ้างเอกสารแนบในย่อหน้า",
        excerpt: part.slice(0, 120),
      });
      continue;
    }
    const core = stripDiscourseLead(part);
    const grams = makeTrigrams(core);
    const richness = countRichNumericFacts(core) * 100 + core.length;
    let dupIdx = -1;
    if (core.length >= 40) {
      for (let i = 0; i < kept.length; i += 1) {
        const { dice, containment } = trigramOverlap(grams, kept[i].grams);
        if (dice >= 0.75 || containment >= 0.88) {
          dupIdx = i;
          break;
        }
      }
    }
    if (dupIdx === -1) {
      kept.push({ text: part, grams, richness });
    } else if (richness > kept[dupIdx].richness) {
      removed.push({
        reason: "duplicate",
        reasonLabel: "ประโยคซ้ำซ้อนในย่อหน้า (คงฉบับที่ครบถ้วนกว่า)",
        excerpt: kept[dupIdx].text.slice(0, 120),
      });
      kept[dupIdx] = { text: part, grams, richness };
    } else {
      removed.push({
        reason: "duplicate",
        reasonLabel: "ประโยคซ้ำซ้อนในย่อหน้า",
        excerpt: part.slice(0, 120),
      });
    }
  }
  return { text: kept.map((k) => k.text).join(" "), removed };
}

function deduplicateParagraphs(paragraphs: string[]): {
  kept: string[];
  duplicatesRemoved: TrimmedItemRecord[];
} {
  interface Entry {
    text: string;
    grams: Set<string>;
    richness: number;
  }
  const entries: Entry[] = [];
  const duplicatesRemoved: TrimmedItemRecord[] = [];

  for (const rawP of paragraphs) {
    const intra = deduplicateLongParagraphClauses(rawP);
    const p = intra.text;
    duplicatesRemoved.push(...intra.removed);
    if (!p) continue;
    const grams = makeTrigrams(p);
    const richness = countRichNumericFacts(p) * 100 + p.length;
    let dupIndex = -1;

    for (let i = 0; i < entries.length; i += 1) {
      const { dice, containment } = trigramOverlap(grams, entries[i].grams);
      if (dice >= 0.72 || (containment >= 0.86 && Math.min(p.length, entries[i].text.length) >= 45)) {
        dupIndex = i;
        break;
      }
    }

    if (dupIndex === -1) {
      entries.push({ text: p, grams, richness });
    } else if (richness > entries[dupIndex].richness) {
      // Keep the MORE complete / fact-rich version in place!
      duplicatesRemoved.push({
        reason: "duplicate",
        reasonLabel: "ข้อความซ้ำซ้อน (คงฉบับที่ครบถ้วนกว่า)",
        excerpt: entries[dupIndex].text.slice(0, 120),
      });
      entries[dupIndex] = { text: p, grams, richness };
    } else {
      duplicatesRemoved.push({
        reason: "duplicate",
        reasonLabel: "ข้อความซ้ำซ้อนกับส่วนก่อนหน้า",
        excerpt: p.slice(0, 120),
      });
    }
  }

  return { kept: entries.map((e) => e.text), duplicatesRemoved };
}

function scoreParagraphImportance(
  p: string,
  idx: number,
  total: number,
  slotType: IntakeSlotType,
): { score: number; mustKeep: boolean } {
  let score = 0;
  let mustKeep = false;

  // Always anchor opening context and closing prayer
  if (idx === 0) {
    score += 35;
    mustKeep = true;
  }
  if (idx === total - 1 && PRAYER_SIGNALS.some((k) => p.includes(k))) {
    score += 50;
    mustKeep = true;
  }
  if (PRAYER_SIGNALS.some((k) => p.includes(k))) {
    score += 45;
    mustKeep = true;
  }
  if (NUMBERED_HEAD_RE.test(p)) {
    score += 25;
  }

  for (const kw of IDENTITY_SIGNALS) {
    if (p.includes(kw)) {
      score += 18;
      break;
    }
  }
  for (const kw of ORDER_TRIGGER_SIGNALS) {
    if (p.includes(kw)) {
      score += 25;
      break;
    }
  }
  let legalHits = 0;
  for (const kw of CORE_LEGAL_SIGNALS) {
    if (p.includes(kw)) legalHits += 1;
  }
  score += Math.min(45, legalHits * 15);

  if (slotType === "response_1" || slotType === "explanation" || slotType === "response_next") {
    for (const kw of RESPONSE_SIGNALS) {
      if (p.includes(kw)) {
        score += 22;
        break;
      }
    }
  } else if (slotType === "rebuttal_1" || slotType === "rebuttal_next") {
    for (const kw of REBUTTAL_SIGNALS) {
      if (p.includes(kw)) {
        score += 22;
        break;
      }
    }
  }

  const numFacts = countRichNumericFacts(p);
  if (numFacts > 0) {
    score += Math.min(50, numFacts * 22);
    if (numFacts >= 2) mustKeep = true;
  }

  return { score, mustKeep };
}

/**
 * 100% Offline Thai Legal Document Condenser for ก.พ.ค.ตร.
 * - Zero AI/LLM/internet dependency; deterministic and never fabricates facts or legal opinions.
 * - Adaptive length: NO 1-2 page truncation cap; preserves every substantive issue, date, order no., statute, and prayer.
 * - Works across all 6 document slots with slot-aware voice normalization.
 */
export function condenseLegalDocument(input: CondenseInput): CondenseResult {
  const level: CondenseLevel = input.level ?? "standard";
  const originalNormalized = toThaiDigits(normalizeThaiText(input.text || ""));
  const originalChars = originalNormalized.length;

  if (!originalNormalized.trim()) {
    return {
      condensedText: "",
      level,
      slotType: input.slotType,
      stats: {
        originalChars: 0,
        condensedChars: 0,
        reductionPct: 0,
        totalParagraphs: 0,
        keptParagraphs: 0,
        duplicateCount: 0,
        quotedLawCount: 0,
        boilerplateCount: 0,
        fillerCount: 0,
      },
      preservedNumbersCount: 0,
      omittedNumbers: [],
      trimmedItems: [],
    };
  }

  // Stage 1: Segment & strip administrative boilerplate / attachment checklists
  const { paragraphs: segParas, boilerplateRemoved } = segmentIntoParagraphs(originalNormalized);
  const trimmedItems: TrimmedItemRecord[] = [...boilerplateRemoved];

  // Stage 2: Condense long copy-pasted verbatim statutory blocks (standard mode only)
  let quotedLawCount = 0;
  const afterStatutePass: string[] = [];
  for (const p of segParas) {
    if (level === "standard") {
      const condensedLaw = tryCondenseQuotedStatute(p);
      if (condensedLaw) {
        quotedLawCount += 1;
        trimmedItems.push({
          reason: "quoted_law",
          reasonLabel: "ย่อบทคัดลอกตัวบทกฎหมายยาว (คงเลขมาตราครบ)",
          excerpt: p.slice(0, 120),
        });
        afterStatutePass.push(condensedLaw);
        continue;
      }
    }
    afterStatutePass.push(p);
  }

  // Stage 3: Slot-aware party voice & pronoun normalization
  const voicedParas = normalizePartyVoice(afterStatutePass, input.slotType, input.respondentName);

  // Stage 4: Thai character 3-gram near-duplicate removal (always keeps richer version)
  const { kept: dedupedParas, duplicatesRemoved } = deduplicateParagraphs(voicedParas);
  trimmedItems.push(...duplicatesRemoved);

  // Stage 5: Adaptive legal importance filtering (NO fixed page limit!)
  let fillerCount = 0;
  let finalParas: string[];

  if (level === "light" || dedupedParas.length <= 2) {
    finalParas = dedupedParas;
  } else {
    finalParas = [];
    for (let i = 0; i < dedupedParas.length; i += 1) {
      const p = dedupedParas[i];
      const { score, mustKeep } = scoreParagraphImportance(p, i, dedupedParas.length, input.slotType);
      // Keep every paragraph with genuine legal/factual signal (score >= 20) or anchored position
      if (mustKeep || score >= 20) {
        finalParas.push(p);
      } else {
        fillerCount += 1;
        trimmedItems.push({
          reason: "low_signal",
          reasonLabel: "ข้อความเกริ่นนำ/ถ้อยคำขยายความที่ไม่มีประเด็นหรือตัวเลขใหม่",
          excerpt: p.slice(0, 120),
        });
      }
    }
    // Safety fallback: never return empty text if original had content
    if (finalParas.length === 0) finalParas = dedupedParas;
  }

  const condensedText = finalParas.join("\n\n").trim();
  const condensedChars = condensedText.length;
  const reductionPct =
    originalChars > 0 ? Math.max(0, Math.round(((originalChars - condensedChars) / originalChars) * 100)) : 0;

  // Stage 6: Numeric Integrity Audit (compare critical numbers from original vs condensed)
  const origAudits = extractAuditsFromText("orig", originalNormalized).filter((a) =>
    CRITICAL_NUM_CATEGORIES.has(a.category),
  );
  const condAudits = extractAuditsFromText("cond", condensedText).filter((a) =>
    CRITICAL_NUM_CATEGORIES.has(a.category),
  );
  const condSet = new Set(condAudits.map((a) => `${a.category}:${a.normalizedThai}`));

  const seenOrig = new Set<string>();
  const omittedNumbers: OmittedNumberWarning[] = [];
  let preservedNumbersCount = 0;

  for (const item of origAudits) {
    const key = `${item.category}:${item.normalizedThai}`;
    if (seenOrig.has(key)) continue;
    seenOrig.add(key);
    if (condSet.has(key) || condensedText.includes(item.normalizedThai)) {
      preservedNumbersCount += 1;
    } else {
      omittedNumbers.push({
        category: item.category,
        value: item.normalizedThai,
        context: item.context,
      });
    }
  }

  return {
    condensedText,
    level,
    slotType: input.slotType,
    stats: {
      originalChars,
      condensedChars,
      reductionPct,
      totalParagraphs: segParas.length,
      keptParagraphs: finalParas.length,
      duplicateCount: duplicatesRemoved.length,
      quotedLawCount,
      boilerplateCount: boilerplateRemoved.length,
      fillerCount,
    },
    preservedNumbersCount,
    omittedNumbers,
    trimmedItems,
  };
}
