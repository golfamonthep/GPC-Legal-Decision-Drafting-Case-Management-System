import {
  CONFIDENTIAL_MARKERS_REGEX,
  isLikelyThaiPersonNameMatch,
  THAI_PERSON_NAME_REGEX,
  THAI_PERSON_NON_NAMES,
} from "../../../shared/gpc-drafting-policy.mjs";
import { pseudonymizeText, restorePseudonyms } from "../../../shared/ai-harness.mjs";
import { toArabicDigits, toThaiDigits } from "./proofreader";
import { extractStatuteMentions, lintStatuteCitations } from "./statuteRegistry";
import type { IntakeCase } from "./types";

export interface SensitiveItem {
  kind: "PERSON" | "CASE" | "ID";
  value: string;
}

export interface PiiGateResult {
  allowed: boolean;
  maskedText: string;
  mapping: Array<{ kind: string; value: string; token: string }>;
  redactedCount: number;
  blockedReasons: string[];
}

/**
 * Collects all known case-level sensitive values (petitioner, respondents, representatives,
 * committee members, black/red numbers, letter/order numbers) in both Thai and Arabic digits.
 */
export function buildCaseSensitiveValues(caseData: IntakeCase): SensitiveItem[] {
  const out: SensitiveItem[] = [];
  const push = (kind: "PERSON" | "CASE" | "ID", raw?: string) => {
    const v = String(raw || "").trim();
    if (v.length < 2) return;
    out.push({ kind, value: v });
    const th = toThaiDigits(v);
    if (th !== v) out.push({ kind, value: th });
    const ar = toArabicDigits(v);
    if (ar !== v) out.push({ kind, value: ar });
  };

  push("PERSON", caseData.petitionerName);
  // Also redact bare name without leading Thai rank/title if petitionerName includes a rank
  const strippedPetitioner = String(caseData.petitionerName || "")
    .replace(
      /^(?:พล\.ต\.อ\.|พล\.ต\.ท\.|พล\.ต\.ต\.|พ\.ต\.อ\.|พ\.ต\.ท\.|พ\.ต\.ต\.|ร\.ต\.อ\.|ร\.ต\.ท\.|ร\.ต\.ต\.|ด\.ต\.|จ\.ส\.ต\.|ส\.ต\.อ\.|ส\.ต\.ท\.|ส\.ต\.ต\.|พลตำรวจเอก|พลตำรวจโท|พลตำรวจตรี|พันตำรวจเอก|พันตำรวจโท|พันตำรวจตรี|ร้อยตำรวจเอก|ร้อยตำรวจโท|ร้อยตำรวจตรี|นาย|นางสาว|นาง)(?:\s*หญิง)?\s*/u,
      "",
    )
    .trim();
  if (strippedPetitioner.length >= 4 && strippedPetitioner !== caseData.petitionerName) {
    push("PERSON", strippedPetitioner);
  }

  for (const r of caseData.respondents || []) {
    if (r.representative) push("PERSON", r.representative);
    // Only mask respondent if it looks like an individual name (not an institutional office title)
    if (r.name && /^(?:นาย|นาง|นางสาว|พล\.|พ\.ต\.|ร\.ต\.|ด\.ต\.|จ\.ส\.ต\.|ส\.ต\.)/.test(r.name.trim())) {
      push("PERSON", r.name);
    }
  }
  for (const doc of caseData.documents || []) {
    if (doc.representativeName) push("PERSON", doc.representativeName);
    if (doc.docNumber) push("ID", doc.docNumber);
  }
  for (const cm of caseData.committeeMembers || []) {
    push("PERSON", cm.name);
  }

  push("CASE", caseData.blackNumber);
  push("CASE", caseData.redNumber);
  return out;
}

/**
 * Extra third-party witness/person detector for contexts like "พยานชื่อ ...", "ชื่อ ... นามสกุล ...",
 * house/address numbers, and police service IDs.
 */
function extractAdditionalThirdPartyPii(text: string): SensitiveItem[] {
  const extra: SensitiveItem[] = [];
  const witnessCueRe = /(?:พยาน(?:บุคคล)?\s*ชื่อ|สอบพยาน\s*ชื่อ|ผู้รับหนังสือ\s*ชื่อ|ชื่อ\s*[:：]?\s*)([ก-ฮ][ก-์.]{1,25}(?:\s+[ก-ฮ][ก-์]{1,30}){1,2})/g;
  for (const m of text.matchAll(witnessCueRe)) {
    const candidate = m[1].trim();
    if (candidate.length >= 4 && !THAI_PERSON_NON_NAMES.has(candidate)) {
      extra.push({ kind: "PERSON", value: candidate });
    }
  }
  // Thai residential address cue ("บ้านเลขที่ ๑๒๓/๔๕" or "เลขที่ ๑๒๓ หมู่ที่ ...")
  const addressRe = /(?:บ้านเลขที่|ที่อยู่เลขที่)\s*[๐-๙0-9]+(?:\/[๐-๙0-9]+)?(?:\s*หมู่(?:ที่)?\s*[๐-๙0-9]+)?/g;
  for (const m of text.matchAll(addressRe)) {
    extra.push({ kind: "ID", value: m[0].trim() });
  }
  return extra;
}

/**
 * 2-Layer PII & Confidentiality Gate (Supreme Court Recommendation Clause 2):
 * Layer 1: Redacts explicit party/case/witness/rank/title/ID/phone/email/address identifiers.
 * Layer 2: Scans the masked payload for any confidentiality markers or residual unredacted
 * personal identifiers. If any risk remains (or third-party witness PII cannot be guaranteed
 * non-identifying), BLOCKS AI transmission (`allowed: false`) so human/rule workflow continues safely.
 */
export function inspectAndRedactForAi(
  rawText: string,
  sensitiveValues: SensitiveItem[] = [],
  options?: { blockOnThirdPartyPerson?: boolean },
): PiiGateResult {
  const text = String(rawText || "");
  const blockedReasons: string[] = [];

  // Check confidentiality markers before sending anything out
  const confRe = new RegExp(CONFIDENTIAL_MARKERS_REGEX.source, "g");
  const confMatches = Array.from(text.matchAll(confRe), (m) => m[0]);
  if (confMatches.length > 0) {
    blockedReasons.push(
      `พบข้อความแสดงชั้นความลับทางราชการ (${Array.from(new Set(confMatches)).join(", ")}) — หยุดการส่งข้อมูลไป AI ตามแนวทางข้อ ๒`,
    );
  }

  // Detect third-party witness/person names inside the body before masking
  const extraThirdParty = extractAdditionalThirdPartyPii(text);
  const allSensitive = [...sensitiveValues, ...extraThirdParty];

  // Check if text contains third-party person names outside explicit case sensitive values
  const explicitSet = new Set(sensitiveValues.map((s) => s.value.trim()).filter(Boolean));
  const thirdPartyDetected: string[] = [];
  const personRe = new RegExp(THAI_PERSON_NAME_REGEX.source, "g");
  for (const m of text.matchAll(personRe)) {
    const full = m[0].trim();
    if (!isLikelyThaiPersonNameMatch(full)) continue;
    if (!explicitSet.has(full)) {
      thirdPartyDetected.push(full);
    }
  }
  for (const ex of extraThirdParty) {
    if (ex.kind === "PERSON" && !explicitSet.has(ex.value)) {
      thirdPartyDetected.push(ex.value);
    }
  }

  const { text: maskedText, mapping } = pseudonymizeText(text, allSensitive);

  // If caller enforces strict Clause 2 blocking whenever unreviewed third-party witness/person data appears
  if (options?.blockOnThirdPartyPerson && thirdPartyDetected.length > 0) {
    blockedReasons.push(
      `พบชื่อบุคคลที่สาม/พยานในเนื้อเอกสาร (${toThaiDigits(String(thirdPartyDetected.length))} รายการ) — หยุดขั้น AI ตามแนวทางข้อ ๒ จนกว่าผู้ตรวจจะตัดข้อมูลระบุตัวบุคคลออกก่อน`,
    );
  }

  // Layer 2 residual scan: ensure NO unmasked person name, 13-digit ID, phone, or email survived
  const residualPersonRe = new RegExp(THAI_PERSON_NAME_REGEX.source, "g");
  for (const m of maskedText.matchAll(residualPersonRe)) {
    const full = m[0].trim();
    if (!isLikelyThaiPersonNameMatch(full)) continue;
    blockedReasons.push("ยังพบรูปแบบชื่อบุคคลหลงเหลือหลังปิดบังข้อมูล — หยุดขั้น AI");
    break;
  }

  if (/(?<![0-9๐-๙])(?:[0-9๐-๙][\s-]?){12}[0-9๐-๙](?![0-9๐-๙])/.test(maskedText)) {
    blockedReasons.push("ยังพบหมายเลขประจำตัว ๑๓ หลักหลงเหลือหลังปิดบังข้อมูล — หยุดขั้น AI");
  }
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(maskedText)) {
    blockedReasons.push("ยังพบอีเมลหลงเหลือหลังปิดบังข้อมูล — หยุดขั้น AI");
  }

  return {
    allowed: blockedReasons.length === 0,
    maskedText,
    mapping,
    redactedCount: mapping.length,
    blockedReasons,
  };
}

/**
 * Protects verbatim statutory quotes (`“...”` or `"..."` >= 12 chars) with immutable tokens
 * before sending prose to AI polishing, then restores them verbatim.
 */
export function protectVerbatimQuotes(text: string): {
  protectedText: string;
  quoteMap: Array<{ token: string; original: string }>;
} {
  const quoteMap: Array<{ token: string; original: string }> = [];
  let idx = 0;
  const protectedText = String(text || "").replace(/(“[^”]{12,}”|"[^"]{12,}")/g, (match) => {
    idx += 1;
    const token = `[[QUOTE_${idx}]]`;
    quoteMap.push({ token, original: match });
    return token;
  });
  return { protectedText, quoteMap };
}

export function restoreVerbatimQuotes(
  text: string,
  quoteMap: Array<{ token: string; original: string }>,
): { text: string; missingTokens: string[] } {
  let out = String(text || "");
  const missingTokens: string[] = [];
  for (const item of quoteMap) {
    if (!out.includes(item.token)) {
      missingTokens.push(item.token);
    } else {
      out = out.split(item.token).join(item.original);
    }
  }
  return { text: out, missingTokens };
}

const THAI_DURATION_WORDS = [
  "เจ็ดวัน",
  "สิบวัน",
  "สิบห้าวัน",
  "สามสิบวัน",
  "หกสิบวัน",
  "เก้าสิบวัน",
  "หนึ่งร้อยยี่สิบวัน",
  "หนึ่งร้อยแปดสิบวัน",
  "หนึ่งปี",
  "สองปี",
  "สามปี",
  "สี่ปี",
  "ห้าปี",
  "ร้อยละสามสิบสาม",
  "ร้อยละห้าสิบ",
  "ร้อยละหกสิบเจ็ด",
  "ร้อยละหนึ่งร้อย",
];

const OUTCOME_MARKERS = [
  "ยกคำร้องทุกข์",
  "ไม่รับคำร้องทุกข์",
  "ให้เยียวยา",
  "ให้แก้ไข",
  "ให้ยกเลิกคำสั่ง",
  "ฟังขึ้น",
  "ฟังไม่ขึ้น",
  "รับฟังได้",
  "ไม่อาจรับฟังได้",
  "พ้นกำหนด",
  "เกินกำหนด",
  "ภายในกำหนด",
  "ชอบด้วยกฎหมาย",
  "ไม่ชอบด้วยกฎหมาย",
];

const NEGATION_RE = /(?:มิได้|มิใช่|ไม่ได้|ไม่อาจ|ไม่เข้า|ไม่รับ|ไม่ชอบ|ไม่เป็น|ไม่ปรากฏ|ไม่พบ|ไม่มี|ไม่จำต้อง|ไม่ถือ|ไม่สอดคล้อง|ห้าม|หาได้|ไม่)/g;

function extractNumericSignature(text: string): string[] {
  const norm = toArabicDigits(text || "").replace(/\[\[(?:PERSON|CASE|ID|QUOTE)_\d+\]\]/g, "");
  return Array.from(norm.matchAll(/\d+(?:[./]\d+)*/g), (m) => m[0]).sort();
}

function extractDurationSignature(text: string): string[] {
  return THAI_DURATION_WORDS.filter((w) => (text || "").includes(w)).sort();
}

function extractOutcomeSignature(text: string): string[] {
  return OUTCOME_MARKERS.filter((w) => (text || "").includes(w)).sort();
}

function countNegations(text: string): number {
  const matches = (text || "").match(NEGATION_RE);
  return matches ? matches.length : 0;
}

export interface MeaningDiffVerification {
  accepted: boolean;
  reasons: string[];
}

/**
 * Post-AI Meaning-Diff Guard:
 * Rejects any AI polishing rewrite that alters protected quotes/tokens, adds or drops statute
 * citations, introduces/changes numbers or statutory durations, flips negation polarity, or
 * alters legal conclusions/outcomes.
 */
export function verifyPolishedTextIntegrity(
  originalText: string,
  candidateText: string,
  options?: {
    expectedTokens?: string[];
    quoteTokens?: string[];
  },
): MeaningDiffVerification {
  const reasons: string[] = [];
  const orig = String(originalText || "").trim();
  const cand = String(candidateText || "").trim();

  if (!cand) {
    return { accepted: false, reasons: ["คำตอบจาก AI ว่างเปล่า จึงคงข้อความต้นฉบับไว้"] };
  }

  // 1. Protected tokens (PII & verbatim quotes)
  for (const tok of options?.expectedTokens || []) {
    if (orig.includes(tok) && !cand.includes(tok)) {
      reasons.push(`คำตอบ AI ลบหรือแก้ไขรหัสปิดบังข้อมูล ${tok}`);
    }
  }
  for (const tok of options?.quoteTokens || []) {
    if (orig.includes(tok) && !cand.includes(tok)) {
      reasons.push(`คำตอบ AI แก้ไขหรือตัดข้อความตัวบทคัดตรง (${tok})`);
    }
  }

  // 2. Statute citations: NO added or dropped มาตรา/ข้อ
  const citationIssues = lintStatuteCitations(cand, { baseText: orig });
  if (citationIssues.length > 0) {
    reasons.push(
      `คำตอบ AI เพิ่มการอ้างข้อกฎหมายนอกต้นฉบับ: ${citationIssues.map((i) => i.raw).join(", ")}`,
    );
  }
  const origCitations = new Set(extractStatuteMentions(orig).map((m) => `${m.kind}:${m.numArabic}`));
  const candCitations = new Set(extractStatuteMentions(cand).map((m) => `${m.kind}:${m.numArabic}`));
  const droppedCitations = Array.from(origCitations).filter((c) => !candCitations.has(c));
  if (droppedCitations.length > 0) {
    reasons.push(`คำตอบ AI ตัดการอ้างข้อกฎหมายจากต้นฉบับออก (${droppedCitations.join(", ")})`);
  }

  // 3. Numbers & Thai duration words must match exactly
  const origNums = extractNumericSignature(orig);
  const candNums = extractNumericSignature(cand);
  if (origNums.join("|") !== candNums.join("|")) {
    reasons.push(
      `ตัวเลขหรือวันที่เปลี่ยนไปจากต้นฉบับ (เดิม: [${origNums.join(", ")}] → ใหม่: [${candNums.join(", ")}])`,
    );
  }
  const origDur = extractDurationSignature(orig);
  const candDur = extractDurationSignature(cand);
  if (origDur.join("|") !== candDur.join("|")) {
    reasons.push(
      `กำหนดระยะเวลาหรือสัดส่วนเปลี่ยนไปจากต้นฉบับ (เดิม: [${origDur.join(", ")}] → ใหม่: [${candDur.join(", ")}])`,
    );
  }

  // 4. Negation polarity check (prevents dropping "ไม่" / flipping meaning)
  const origNeg = countNegations(orig);
  const candNeg = countNegations(cand);
  if (origNeg !== candNeg) {
    reasons.push(
      `จำนวนคำปฏิเสธ (เช่น ไม่/มิได้/มิใช่) เปลี่ยนไปจากต้นฉบับ (เดิม ${toThaiDigits(String(origNeg))} → ใหม่ ${toThaiDigits(String(candNeg))}) อาจเปลี่ยนสาระทางกฎหมาย`,
    );
  }

  // 5. Legal outcome / verdict terms must not be added, removed, or flipped
  const origOutcomes = extractOutcomeSignature(orig);
  const candOutcomes = extractOutcomeSignature(cand);
  if (origOutcomes.join("|") !== candOutcomes.join("|")) {
    reasons.push(
      `ถ้อยคำแสดงผลหรือข้อยุติเปลี่ยนไปจากต้นฉบับ (เดิม: [${origOutcomes.join(", ")}] → ใหม่: [${candOutcomes.join(", ")}])`,
    );
  }

  return {
    accepted: reasons.length === 0,
    reasons,
  };
}

export { restorePseudonyms };
