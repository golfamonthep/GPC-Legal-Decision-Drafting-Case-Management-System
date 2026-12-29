import fs from "node:fs";
import path from "node:path";
import { DECISION_ELEMENTS } from "../../../shared/gpc-drafting-policy.mjs";
import {
  KPKT_APPEAL_2567_ACT,
  KPKT_APPEAL_2567_SECTIONS,
} from "@/lib/thai-law/official/kpktAppeal2567Official.mjs";
import {
  KPKT_GRIEVANCE_2567_ACT,
  KPKT_GRIEVANCE_2567_SECTIONS,
} from "@/lib/thai-law/official/kpktGrievance2567Official.mjs";
import {
  KTR_DISCIPLINE_2569_ACT,
  KTR_DISCIPLINE_2569_SECTIONS,
} from "@/lib/thai-law/official/ktrDiscipline2569Official.mjs";
import { toArabicDigits, toThaiDigits } from "./proofreader";
import type { DecisionCaseKind, IntakeCase } from "./types";

export type StatuteVerificationLevel =
  | "official_gazette"
  | "official_agency"
  | "needs_page_verification"
  | "repealed";

export interface VerbatimStatuteEntry {
  citationKey: string;
  actId: string;
  actTitle: string;
  sectionNum: string;
  sectionNumArabic: string;
  sectionLabel: string;
  paragraphIndex?: number;
  itemLabel?: string;
  verbatimText: string;
  source: string;
  sourceUrl: string;
  verificationLevel: StatuteVerificationLevel;
}

interface RawActMeta {
  id: string;
  title: string;
  source: string;
  sourceUrl: string;
  verificationLevel: StatuteVerificationLevel;
}

interface RawSectionRecord {
  actId: string;
  sectionNum: string;
  sectionNumArabic: string;
  sectionLabel: string;
  content: string;
  /** True for official/*.mjs modules where each newline is already a logical paragraph break */
  linePerParagraph?: boolean;
}

let cachedIndex: {
  acts: Map<string, RawActMeta>;
  sections: Map<string, RawSectionRecord>;
  knownSectionNumbersByKind: { matra: Set<string>; kho: Set<string> };
} | null = null;

function cleanActTitle(title: string): string {
  return title
    .replace(/\s*\(ฉบับปัจจุบัน\)\s*/g, " ")
    .replace(/\s*\(ฉบับล่าสุด\)\s*/g, " ")
    .replace(/\s*—\s*ฉบับราชกิจจานุเบกษา.*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function classifyActVerification(actId: string, title: string, source: string): StatuteVerificationLevel {
  if (/\[ยกเลิกแล้ว|ยกเลิกแล้ว/.test(title)) return "repealed";
  if (
    actId === "kpkt-grievance-2567" ||
    actId === "kpkt-appeal-2567" ||
    actId === "ktr-discipline-2569" ||
    actId === "police-act-2565"
  ) {
    return "official_gazette";
  }
  if (/ราชกิจจานุเบกษา\s*เล่ม\s*[๐-๙0-9]+/.test(source)) return "official_gazette";
  if (/สำนักงานตำรวจแห่งชาติ|คำสั่งสำนักงานตำรวจแห่งชาติ|บันทึกข้อความ ตร\./.test(title + " " + source)) {
    return "official_agency";
  }
  return "needs_page_verification";
}

function loadStatuteIndex() {
  if (cachedIndex) return cachedIndex;

  const acts = new Map<string, RawActMeta>();
  const sections = new Map<string, RawSectionRecord>();
  const matra = new Set<string>();
  const kho = new Set<string>();

  const registerSection = (rec: RawSectionRecord) => {
    const key = `${rec.actId}:${rec.sectionNumArabic}`;
    sections.set(key, rec);
    if (rec.sectionLabel.startsWith("มาตรา")) matra.add(rec.sectionNumArabic);
    if (rec.sectionLabel.startsWith("ข้อ")) kho.add(rec.sectionNumArabic);
  };

  // 1. Load police-laws.json corpus first (official .mjs modules below take precedence for exact Royal Gazette text)
  try {
    const jsonPath = path.join(process.cwd(), "src", "data", "thai-law", "police-laws.json");
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as {
        acts?: Array<{ id: string; title: string; source?: string; sourceUrl?: string }>;
        catalog?: Array<{
          actId: string;
          sectionNum?: string;
          sectionNumArabic?: string;
          sectionLabel?: string;
          content?: string;
        }>;
      };
      for (const a of parsed.acts || []) {
        acts.set(a.id, {
          id: a.id,
          title: cleanActTitle(a.title || a.id),
          source: a.source || "",
          sourceUrl: a.sourceUrl || "",
          verificationLevel: classifyActVerification(a.id, a.title || "", a.source || ""),
        });
      }
      for (const item of parsed.catalog || []) {
        const arabic = String(item.sectionNumArabic || toArabicDigits(item.sectionNum || "")).trim();
        if (!item.actId || !arabic || !item.content) continue;
        registerSection({
          actId: item.actId,
          sectionNum: item.sectionNum || toThaiDigits(arabic),
          sectionNumArabic: arabic,
          sectionLabel: item.sectionLabel || arabic,
          content: String(item.content).trim(),
        });
      }
    }
  } catch {
    // Fall back gracefully to built-in official .mjs modules if JSON is unavailable
  }

  // 2. Overlay authoritative verbatim Royal Gazette .mjs modules
  const officialBundles: Array<{
    act: { id: string; title: string; source: string; sourceUrl: string };
    items: Array<{ sectionNum: string; sectionNumArabic: string; sectionLabel: string; content: string }>;
  }> = [
    { act: KPKT_GRIEVANCE_2567_ACT, items: KPKT_GRIEVANCE_2567_SECTIONS },
    { act: KPKT_APPEAL_2567_ACT, items: KPKT_APPEAL_2567_SECTIONS },
    { act: KTR_DISCIPLINE_2569_ACT, items: KTR_DISCIPLINE_2569_SECTIONS },
  ];

  for (const bundle of officialBundles) {
    acts.set(bundle.act.id, {
      id: bundle.act.id,
      title: cleanActTitle(bundle.act.title),
      source: bundle.act.source,
      sourceUrl: bundle.act.sourceUrl,
      verificationLevel: "official_gazette",
    });
    for (const s of bundle.items) {
      registerSection({
        actId: bundle.act.id,
        sectionNum: s.sectionNum,
        sectionNumArabic: String(s.sectionNumArabic),
        sectionLabel: s.sectionLabel,
        content: String(s.content).trim(),
        linePerParagraph: true,
      });
    }
  }

  cachedIndex = { acts, sections, knownSectionNumbersByKind: { matra, kho } };
  return cachedIndex;
}

const PARA_END_CUES =
  /(?:แต่งตั้ง|ร้องทุกข์|อุทธรณ์|ก\.พ\.ค\.ตร\.|ก\.ตร\.|สอบสวน|ห้าปี|ก็ได้|กำหนด|เท่านั้น|เหนือกว่า|เฉพาะรายได้|ต่อไปนี้|ไว้ด้วย|พิจารณา|บังคับ|แล้วแต่กรณี|ต่อไป|ด้วย|ดังนี้|ไว้แล้ว|เป็นที่สุด)$/;
const PARA_START_CUES =
  /^(?:\([๐-๙0-9]+\)|คำร้องทุกข์ตามวรรค|คำวินิจฉัยของ|ในกรณีที่|กรณี(?:ที่|มี)?|การพิจารณา|การแต่งตั้ง|ผู้ใด|ข้าราชการตำรวจ|สำนักงานตำรวจแห่งชาติ|สำหรับ|เมื่อ|ให้(?:ผู้|คณะ|ก\.|เจ้า)|บทบัญญัติ)/;

/**
 * Reconstructs logical statutory paragraphs from hard-wrapped Royal Gazette PDF text
 * (e.g. police-laws.json) without altering a single character of statutory wording.
 */
function reconstructLogicalParagraphs(fullContent: string, linePerParagraph: boolean): string[] {
  const rawLines = fullContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !/^(?:หมวด\s|ส่วนที่\s)/.test(l));

  if (linePerParagraph || rawLines.length <= 1) return rawLines;

  const paragraphs: string[] = [];
  for (const line of rawLines) {
    if (paragraphs.length === 0) {
      paragraphs.push(line);
      continue;
    }
    const prev = paragraphs[paragraphs.length - 1];
    const isNumberedItem = /^\([๐-๙0-9]+\)/.test(line);
    const isParagraphBoundary =
      isNumberedItem ||
      (PARA_END_CUES.test(prev) && PARA_START_CUES.test(line));
    if (isParagraphBoundary) {
      paragraphs.push(line);
    } else {
      const needsSpace =
        prev.endsWith(".") ||
        /^(?:หรือ|และ|ให้|ใน|ตาม|เพื่อ|โดย|ซึ่ง|อัน|ทั้งนี้|เว้นแต่|รวมทั้ง|นับแต่|ต่อ|ของ)/.test(line);
      paragraphs[paragraphs.length - 1] = needsSpace ? `${prev} ${line}` : `${prev}${line}`;
    }
  }
  return paragraphs;
}

/**
 * Extracts a specific paragraph (`วรรค`) or numbered item (`(๑)`..`(๙)`) verbatim from section text.
 * Never fabricates or paraphrases words; preserves exact Thai characters and numerals.
 */
function sliceVerbatimPart(
  fullContent: string,
  linePerParagraph: boolean,
  paragraphIndex?: number,
  itemArabic?: string,
): string | null {
  const paragraphs = reconstructLogicalParagraphs(fullContent, linePerParagraph);

  if (itemArabic) {
    const thaiItem = `(${toThaiDigits(itemArabic)})`;
    const arabicItem = `(${itemArabic})`;
    const itemLine = paragraphs.find((l) => l.startsWith(thaiItem) || l.startsWith(arabicItem));
    if (itemLine) {
      const heading = paragraphs[0] && !paragraphs[0].startsWith("(") ? paragraphs[0] : "";
      return heading && heading !== itemLine ? `${heading} ${itemLine}` : itemLine;
    }
    return null;
  }

  if (paragraphIndex && paragraphIndex >= 1) {
    if (paragraphs.length >= paragraphIndex) {
      return paragraphs[paragraphIndex - 1];
    }
    return null;
  }

  return paragraphs.join(" ");
}

/**
 * Resolves a canonical statute citation key into its verbatim official text and provenance.
 * Key syntax:
 *   - `<actId>:<sectionArabic>` (full section, e.g. `kpkt-grievance-2567:10`)
 *   - `<actId>:<sectionArabic>:p<N>` (specific paragraph, e.g. `kpkt-grievance-2567:8:p2`)
 *   - `<actId>:<sectionArabic>:(<N>)` (specific item, e.g. `kpkt-grievance-2567:48:(4)`)
 */
export function resolveVerbatimStatute(citationKey: string): VerbatimStatuteEntry | null {
  const index = loadStatuteIndex();
  const parts = String(citationKey || "").trim().split(":");
  if (parts.length < 2) return null;

  const actId = parts[0];
  const secArabic = toArabicDigits(parts[1]);
  const third = parts[2] || "";

  const act = index.acts.get(actId);
  const sec = index.sections.get(`${actId}:${secArabic}`);
  if (!act || !sec) return null;

  let paragraphIndex: number | undefined;
  let itemArabic: string | undefined;
  if (/^p(\d+)$/i.test(third)) {
    paragraphIndex = Number(third.slice(1));
  } else if (/^\(([๐-๙0-9]+)\)$/.test(third)) {
    itemArabic = toArabicDigits(third.slice(1, -1));
  }

  const sliced = sliceVerbatimPart(sec.content, Boolean(sec.linePerParagraph), paragraphIndex, itemArabic);
  if (!sliced) return null;

  const thaiOrdinals = ["", "วรรคหนึ่ง", "วรรคสอง", "วรรคสาม", "วรรคสี่", "วรรคห้า"];
  const suffix = paragraphIndex
    ? ` ${thaiOrdinals[paragraphIndex] || `วรรค ${toThaiDigits(String(paragraphIndex))}`}`
    : itemArabic
      ? ` (${toThaiDigits(itemArabic)})`
      : "";

  return {
    citationKey,
    actId,
    actTitle: act.title,
    sectionNum: sec.sectionNum,
    sectionNumArabic: sec.sectionNumArabic,
    sectionLabel: `${sec.sectionLabel}${suffix}`,
    paragraphIndex,
    itemLabel: itemArabic ? `(${toThaiDigits(itemArabic)})` : undefined,
    verbatimText: sliced,
    source: act.source,
    sourceUrl: act.sourceUrl,
    verificationLevel: act.verificationLevel,
  };
}

/**
 * Extracts all statutory clause citations (`มาตรา ...` and `ข้อ ...`) from Thai legal text.
 */
export function extractStatuteMentions(text: string): Array<{
  kind: "มาตรา" | "ข้อ";
  raw: string;
  numArabic: string;
}> {
  const results: Array<{ kind: "มาตรา" | "ข้อ"; raw: string; numArabic: string }> = [];
  const re = /(มาตรา|ข้อ)\s*([๐-๙0-9]+(?:\/[๐-๙0-9]+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text || "")) !== null) {
    results.push({
      kind: m[1] as "มาตรา" | "ข้อ",
      raw: m[0],
      numArabic: toArabicDigits(m[2]),
    });
  }
  return results;
}

export interface CitationLintIssue {
  raw: string;
  kind: "มาตรา" | "ข้อ";
  numArabic: string;
  reason: string;
}

/**
 * Lints statute mentions in text against the official corpus and/or an explicit allow-list.
 * Catches hallucinated clause numbers (e.g. `ข้อ ๙๙๙๙`) or numbers absent from approved sources.
 */
export function lintStatuteCitations(
  text: string,
  allowedBaseTextOrKeys?: { baseText?: string; allowedKeys?: string[] },
): CitationLintIssue[] {
  const index = loadStatuteIndex();
  const mentions = extractStatuteMentions(text);
  const issues: CitationLintIssue[] = [];

  const allowedNums = new Set<string>();
  if (allowedBaseTextOrKeys?.baseText) {
    for (const m of extractStatuteMentions(allowedBaseTextOrKeys.baseText)) {
      allowedNums.add(`${m.kind}:${m.numArabic}`);
    }
  }
  if (allowedBaseTextOrKeys?.allowedKeys) {
    for (const key of allowedBaseTextOrKeys.allowedKeys) {
      const resolved = resolveVerbatimStatute(key);
      if (resolved) {
        const k = resolved.sectionLabel.startsWith("มาตรา") ? "มาตรา" : "ข้อ";
        allowedNums.add(`${k}:${resolved.sectionNumArabic}`);
      }
    }
  }

  const strictAllowMode = Boolean(
    allowedBaseTextOrKeys &&
      (allowedBaseTextOrKeys.baseText !== undefined || allowedBaseTextOrKeys.allowedKeys !== undefined),
  );

  for (const m of mentions) {
    const token = `${m.kind}:${m.numArabic}`;
    if (strictAllowMode && !allowedNums.has(token)) {
      issues.push({
        raw: m.raw,
        kind: m.kind,
        numArabic: m.numArabic,
        reason: `พบการอ้าง "${m.raw}" ซึ่งไม่ปรากฏในต้นฉบับหรือรายการตัวบทที่อนุมัติ`,
      });
      continue;
    }
    const knownSet =
      m.kind === "มาตรา"
        ? index.knownSectionNumbersByKind.matra
        : index.knownSectionNumbersByKind.kho;
    if (!knownSet.has(m.numArabic)) {
      issues.push({
        raw: m.raw,
        kind: m.kind,
        numArabic: m.numArabic,
        reason: `ไม่พบ "${m.raw}" ในคลังตัวบทกฎหมายของระบบ — กรุณาตรวจสอบต้นฉบับราชกิจจานุเบกษา`,
      });
    }
  }

  return issues;
}

export interface StructureElementCheck {
  item: string;
  key: string;
  label: string;
  present: boolean;
  optional?: boolean;
  detail: string;
}

export interface DecisionStructureReport {
  caseKind: DecisionCaseKind;
  ruleRef: string;
  elements: StructureElementCheck[];
  missingRequired: string[];
  wrongPartyTermHits: string[];
}

/**
 * Infers whether a case is a grievance (ร้องทุกข์ · ข้อ ๑๘) or an appeal (อุทธรณ์ · ข้อ ๕๒).
 */
export function detectCaseKind(caseData: IntakeCase): DecisionCaseKind {
  if (caseData.caseKind === "appeal" || caseData.caseKind === "grievance") {
    return caseData.caseKind;
  }
  const black = toArabicDigits(caseData.blackNumber || "").trim();
  const subject = String(caseData.subject || "");
  if (/^อธ\.?/.test(black) || /อุทธรณ์คำสั่งลงโทษ|อุทธรณ์คำสั่งให้ออกจากราชการ/.test(subject)) {
    return "appeal";
  }
  return "grievance";
}

/**
 * Checks minimum statutory elements under กฎ ก.พ.ค.ตร. ร้องทุกข์ ข้อ ๑๘ or อุทธรณ์ ข้อ ๕๒,
 * plus detects grievance/appeal party terminology mix-ups.
 */
export function checkDecisionStructure(caseData: IntakeCase): DecisionStructureReport {
  const caseKind = detectCaseKind(caseData);
  const spec = DECISION_ELEMENTS[caseKind];
  const docs = caseData.documents || [];
  const blocks = caseData.draftBlocks || [];

  const hasComplaintDoc =
    docs.some((d) => d.slotType === "complaint") ||
    blocks.some((b) => b.blockType === "doc_section" && /คำร้องทุกข์|อุทธรณ์/.test(b.title));
  const hasResponseDoc =
    docs.some((d) => d.slotType === "response_1" || d.slotType === "response_next") ||
    blocks.some((b) => b.blockType === "doc_section" && /คำแก้/.test(b.title));
  const hasAdditionalFacts =
    docs.some((d) => d.slotType === "explanation" || d.slotType === "rebuttal_1" || d.slotType === "rebuttal_next") ||
    blocks.some((b) => b.blockType === "established_facts" && b.content.trim().length > 0);
  const hasIssues = blocks.some(
    (b) =>
      (b.blockType === "admissibility" || b.blockType === "merit_procedure" || b.blockType === "merit_discretion") &&
      b.content.trim().length > 0,
  );
  const hasReasons = blocks.some(
    (b) =>
      (b.blockType === "admissibility" || b.blockType === "merit_procedure" || b.blockType === "merit_discretion") &&
      /พิเคราะห์แล้วเห็นว่า|พิจารณาแล้วเห็นว่า/.test(b.content),
  );
  const hasVerdict = blocks.some((b) => b.blockType === "verdict" && b.content.trim().length > 0);
  const hasSignatures = (caseData.committeeMembers || []).length > 0;

  const presenceMap: Record<string, { present: boolean; detail: string }> = {
    petitioner_name: {
      present: Boolean((caseData.petitionerName || "").trim()),
      detail: caseData.petitionerName ? `ระบุชื่อแล้ว (${caseData.petitionerName})` : `ยังไม่ได้ระบุชื่อ${spec.petitionerTerm}`,
    },
    respondent_names: {
      present: (caseData.respondents || []).some((r) => Boolean(r.name?.trim())),
      detail:
        (caseData.respondents || []).length > 0
          ? `ระบุ${spec.respondentTerm} ${toThaiDigits(String(caseData.respondents.length))} ราย`
          : `ยังไม่ได้ระบุชื่อ${spec.respondentTerm}`,
    },
    claim_summary: {
      present: hasComplaintDoc,
      detail: hasComplaintDoc ? "มีเอกสาร/บล็อกสรุปคำขอแล้ว" : "ยังไม่พบเอกสารหรือสรุปคำร้อง/อุทธรณ์และคำขอ",
    },
    response_summary: {
      present: hasResponseDoc,
      detail: hasResponseDoc ? "มีคำแก้/คำชี้แจงคู่กรณีแล้ว" : "ยังไม่พบสรุปคำแก้ของคู่กรณี",
    },
    additional_facts: {
      present: hasAdditionalFacts,
      detail: hasAdditionalFacts ? "มีข้อเท็จจริงจากการแสวงหาเพิ่มเติมในสำนวน" : "ไม่มี (เป็นองค์ประกอบเมื่อมีตามกฎหมาย)",
    },
    issues: {
      present: hasIssues,
      detail: hasIssues ? "ระบุประเด็นที่ต้องวินิจฉัยแล้ว" : "ยังไม่ได้กำหนดประเด็นที่จะต้องวินิจฉัย",
    },
    reasons_per_issue: {
      present: hasReasons,
      detail: hasReasons ? "มีส่วนวินิจฉัยและเหตุผลรายประเด็น" : "ยังไม่มีเหตุผลวินิจฉัยรายประเด็น",
    },
    operative_verdict: {
      present: hasVerdict,
      detail: hasVerdict ? "มีส่วนสรุปคำวินิจฉัยแล้ว" : "ยังไม่มีส่วนสรุปคำวินิจฉัย/ข้อปฏิบัติ",
    },
    signatures: {
      present: hasSignatures,
      detail: hasSignatures
        ? `ระบุรายชื่อกรรมการ ${toThaiDigits(String(caseData.committeeMembers.length))} ท่าน`
        : "ยังไม่ได้ระบุรายชื่อกรรมการผู้ลงลายมือชื่อ",
    },
  };

  const elements: StructureElementCheck[] = spec.requiredElements.map((el) => {
    const p = presenceMap[el.key] || { present: false, detail: "" };
    return {
      item: el.item,
      key: el.key,
      label: el.label,
      optional: el.optional,
      present: p.present,
      detail: p.detail,
    };
  });

  const missingRequired = elements
    .filter((e) => !e.optional && !e.present)
    .map((e) => `${e.item} ${e.label}`);

  // Check for swapped grievance/appeal terminology in draft blocks
  const allDraftText = blocks.map((b) => b.content || "").join("\n");
  const wrongPartyTermHits = spec.wrongPartyTerms.filter((term) => allDraftText.includes(term));

  return {
    caseKind,
    ruleRef: spec.ruleRef,
    elements,
    missingRequired,
    wrongPartyTermHits,
  };
}
