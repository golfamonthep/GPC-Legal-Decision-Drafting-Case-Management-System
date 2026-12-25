import {
  DEEP_REASONING_KB,
  matchDeepReasoningDoctrines,
} from "@/lib/analysis/deepReasoningData.mjs";
import { pseudonymizeText, restorePseudonyms } from "../../../shared/ai-harness.mjs";
import { condenseLegalDocument } from "./legalCondenser";
import {
  normalizeThaiText,
  parseThaiDateToIso,
  proofreadText,
  toArabicDigits,
  toThaiDigits,
} from "./proofreader";
import {
  DECISION_STAGE_LABELS,
  DECISION_STAGE_ORDER,
  INTAKE_SLOT_CATALOG,
  type DecisionStageBlockType,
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
  fetchImpl?: typeof fetch;
}

export interface SynthesizedStageOutput {
  blockType: DecisionStageBlockType;
  title: string;
  content: string;
  toneWarnings: string[];
}

export interface SynthesizeGrievanceResult {
  stages: SynthesizedStageOutput[];
  summary: SynthesisSummaryMetadata;
  modeUsed: SynthesisMode;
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
  admissibilityPass: string;
  admissibilityFailLate: string;
  admissibilityFailScope: string;
  procedureHeading: string;
  discretionHeading: string;
  verdictRemedy: string;
  verdictRemedyNearRetirement: string;
  verdictDismiss: string;
  verdictInadmissible: string;
  verdictNeutralPending: string;
}

const DEFAULT_PHRASEBOOK: JudicialPhrasebook = {
  establishedFactsLeadIn: "ข้อเท็จจริงรับฟังได้ว่า",
  issuesLeadIn:
    "มีประเด็นที่จะต้องวินิจฉัยพร้อมด้วยเหตุผลในการวินิจฉัย ในประเด็นอำนาจของ ก.พ.ค.ตร. เกี่ยวกับเงื่อนไขในการร้องทุกข์ และประเด็นที่เป็นเนื้อหาของเรื่องร้องทุกข์ตามลำดับ ดังนี้",
  admissibilityHeading: "ประเด็นอำนาจของ ก.พ.ค.ตร. และเงื่อนไขในการร้องทุกข์",
  admissibilityPass:
    "พิจารณาแล้วเห็นว่า ผู้ร้องทุกข์เป็นข้าราชการตำรวจตามมาตรา ๔ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และมีเหตุร้องทุกข์จากการที่ไม่ได้รับความเป็นธรรมในการแต่งตั้งตามมาตรา ๘๗ วรรคหนึ่ง ประกอบกฎ ก.พ.ค.ตร. ว่าด้วยการร้องทุกข์และการพิจารณาวินิจฉัยเรื่องร้องทุกข์ พ.ศ. ๒๕๖๗ ข้อ ๘ วรรคสอง เมื่อผู้ร้องทุกข์ยื่นคำร้องทุกข์ภายในกำหนดระยะเวลาสามสิบวันนับแต่วันที่ทราบหรือถือว่าทราบเหตุแห่งการร้องทุกข์ตามข้อ ๔๘ เรื่องร้องทุกข์นี้จึงอยู่ในอำนาจของ ก.พ.ค.ตร. ที่จะรับไว้พิจารณาวินิจฉัยได้",
  admissibilityFailLate:
    "พิจารณาแล้วเห็นว่า กฎ ก.พ.ค.ตร. ว่าด้วยการร้องทุกข์และการพิจารณาวินิจฉัยเรื่องร้องทุกข์ พ.ศ. ๒๕๖๗ ข้อ ๔๘ กำหนดให้ผู้มีสิทธิร้องทุกข์ยื่นคำร้องทุกข์ภายในสามสิบวันนับแต่วันที่ทราบหรือถือว่าทราบเหตุแห่งการร้องทุกข์ เมื่อข้อเท็จจริงปรากฏว่าผู้ร้องทุกข์ยื่นคำร้องทุกข์เกินกำหนดระยะเวลาดังกล่าวโดยไม่ปรากฏเหตุจำเป็นอันสมควร คำร้องทุกข์นี้จึงไม่เข้าเงื่อนไขที่จะรับไว้พิจารณาวินิจฉัยได้",
  admissibilityFailScope:
    "พิจารณาแล้วเห็นว่า เรื่องที่ผู้ร้องทุกข์ยื่นคำร้องทุกข์มิใช่เหตุแห่งการร้องทุกข์ต่อ ก.พ.ค.ตร. ตามมาตรา ๘๗ หรือมาตรา ๑๔๗ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ ประกอบกฎ ก.พ.ค.ตร. ว่าด้วยการร้องทุกข์และการพิจารณาวินิจฉัยเรื่องร้องทุกข์ พ.ศ. ๒๕๖๗ กรณีจึงไม่อยู่ในอำนาจของ ก.พ.ค.ตร. ที่จะรับไว้พิจารณาวินิจฉัยได้",
  procedureHeading: "ประเด็นที่ ๑ ความชอบด้วยขั้นตอนและกระบวนการตามกฎหมาย",
  discretionHeading: "ประเด็นที่ ๒ การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม",
  verdictRemedy:
    "จึงวินิจฉัยให้คู่กรณีในการร้องทุกข์ดำเนินการแก้ไขหรือทบทวนการพิจารณาแต่งตั้งในส่วนที่เกี่ยวกับผู้ร้องทุกข์ให้ถูกต้องตามกฎหมาย หลักเกณฑ์ และระบบคุณธรรมตามมาตรา ๖๐ และมาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และแจ้งผลการดำเนินการให้ ก.พ.ค.ตร. ทราบภายในกำหนดเวลาตามกฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗",
  verdictRemedyNearRetirement:
    "ทั้งนี้ เนื่องจากผู้ร้องทุกข์ใกล้เกษียณอายุราชการและอาจไม่อาจแต่งตั้งในวาระปกติรอบถัดไปได้ทัน จึงให้คู่กรณีในการร้องทุกข์พิจารณาดำเนินการเยียวยาในส่วนสิทธิประโยชน์หรือการพิจารณาแต่งตั้งที่มีผลย้อนหลังตามความเหมาะสมและภายใต้กรอบกฎหมายต่อไป",
  verdictDismiss: "จึงวินิจฉัยให้ยกคำร้องทุกข์",
  verdictInadmissible: "จึงวินิจฉัยไม่รับคำร้องทุกข์นี้ไว้พิจารณา",
  verdictNeutralPending:
    "จึงเห็นควรเสนอคณะกรรมการ ก.พ.ค.ตร. พิจารณาชั่งน้ำหนักพยานหลักฐานและข้อกฎหมายตามประเด็นข้างต้น เพื่อมีมติวินิจฉัยว่าจะให้เยียวยาแก่ผู้ร้องทุกข์หรือให้ยกคำร้องทุกข์ต่อไป",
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

interface AdmissibilityAnalysis {
  status: "pass" | "fail_late" | "fail_scope" | "needs_dates";
  knownDateText: string;
  filingDateText: string;
  dayDelta: number | null;
}

function analyzeAdmissibilityDates(caseData: IntakeCase, fullText: string): AdmissibilityAnalysis {
  const complaints = (caseData.documents || []).filter((d) => d.slotType === "complaint");
  let filingDateText = complaints[0]?.docDateText || "";
  let filingIso = complaints[0]?.docDateSort || parseThaiDateToIso(filingDateText);

  if (!filingIso) {
    const fileMatch = fullText.match(
      /(?:ยื่นคำร้องทุกข์|คำร้องทุกข์(?:ฉบับ)?ลงวันที่|ลงรับคำร้องทุกข์)\s*(?:เมื่อวันที่|วันที่)?\s*([๐-๙0-9]{1,2}\s+[ก-๙.]+\s+(?:พ\.ศ\.\s*)?[๐-๙0-9]{2,4})/,
    );
    if (fileMatch) {
      filingDateText = fileMatch[1];
      filingIso = parseThaiDateToIso(filingDateText);
    }
  }

  let knownDateText = "";
  let knownIso = "";
  const knownMatch = fullText.match(
    /(?:รับทราบคำสั่ง|ทราบคำสั่ง|ทราบผลการพิจารณา|ประกาศคำสั่ง|คำสั่ง\s*(?:ตร\.|สำนักงานตำรวจแห่งชาติ|บช\.)[^\n]{0,45}ลงวันที่)\s*(?:เมื่อวันที่|วันที่)?\s*([๐-๙0-9]{1,2}\s+[ก-๙.]+\s+(?:พ\.ศ\.\s*)?[๐-๙0-9]{2,4})/,
  );
  if (knownMatch) {
    knownDateText = knownMatch[1];
    knownIso = parseThaiDateToIso(knownDateText);
  }

  if (knownIso && filingIso) {
    const tKnown = Date.parse(`${knownIso}T00:00:00Z`);
    const tFile = Date.parse(`${filingIso}T00:00:00Z`);
    if (Number.isFinite(tKnown) && Number.isFinite(tFile)) {
      const delta = Math.round((tFile - tKnown) / 86_400_000);
      if (delta >= 0 && delta <= 30) {
        return {
          status: "pass",
          knownDateText: toThaiDigits(knownDateText),
          filingDateText: toThaiDigits(filingDateText),
          dayDelta: delta,
        };
      }
      if (delta > 30) {
        return {
          status: "fail_late",
          knownDateText: toThaiDigits(knownDateText),
          filingDateText: toThaiDigits(filingDateText),
          dayDelta: delta,
        };
      }
    }
  }

  return {
    status: "needs_dates",
    knownDateText: toThaiDigits(knownDateText),
    filingDateText: toThaiDigits(filingDateText),
    dayDelta: null,
  };
}

function buildStatutoryLawParagraph(
  matchedDoctrines: DeepDoctrine[],
  stage: "procedure" | "discretion",
): string {
  const primary = matchedDoctrines.find((d) => d.id !== "gpc-deep-004") || matchedDoctrines[0];

  if (primary?.id === "gpc-deep-002") {
    if (stage === "procedure") {
      return (
        "พิเคราะห์แล้วเห็นว่า ข้อกฎหมายเกี่ยวกับอำนาจและขั้นตอนการคัดเลือกแต่งตั้งข้าราชการตำรวจระดับผู้บัญชาการ " +
        "ตามพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๗๖ ประกอบมาตรา ๗๗ (๔) บัญญัติให้การแต่งตั้งเป็นไปตามคุณสมบัติเฉพาะสำหรับตำแหน่ง " +
        "มาตรา ๗๘ (๓) บัญญัติให้การแต่งตั้งระดับผู้บัญชาการดำเนินการโดยผู้บัญชาการตำรวจแห่งชาติคัดเลือกรายชื่อผ่านคณะกรรมการพิจารณาการแต่งตั้งระดับสำนักงานตำรวจแห่งชาติตามมาตรา ๘๑ (๑) (ก) " +
        "แล้วเสนอ ก.ตร. พิจารณาให้ความเห็นชอบ ซึ่งแตกต่างจากระดับรองผู้บัญชาการและผู้บังคับการตามมาตรา ๗๘ (๔) ที่กำหนดขั้นตอนข้อมูลเสนอแต่งตั้งจากระดับกองบัญชาการ " +
        "ประกอบกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ ข้อ ๗ (๑) (ข) และข้อ ๘"
      );
    }
    return primary.decisionTemplates?.paragraph1_law || "";
  }

  if (primary?.id === "gpc-deep-001") {
    if (stage === "procedure") {
      return (
        "พิเคราะห์แล้วเห็นว่า รัฐธรรมนูญแห่งราชอาณาจักรไทย พุทธศักราช ๒๕๖๐ มาตรา ๑๕๘ มาตรา ๑๖๒ มาตรา ๑๖๔ และมาตรา ๑๘๖ วรรคหนึ่ง " +
        "พระราชบัญญัติระเบียบบริหารราชการแผ่นดิน พ.ศ. ๒๕๓๔ มาตรา ๓/๑ มาตรา ๑๐ มาตรา ๑๑ มาตรา ๒๐ มาตรา ๒๑ และมาตรา ๓๘ " +
        "พระราชบัญญัติวิธีปฏิบัติราชการทางปกครอง พ.ศ. ๒๕๓๙ มาตรา ๑๓ มาตรา ๑๖ และมาตรา ๑๘ " +
        "และพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๖ มาตรา ๒๒ (๑) และ (๓) มาตรา ๗๗ (๑) และมาตรา ๗๘ (๑) " +
        "บัญญัติให้การคัดเลือกแต่งตั้งผู้บัญชาการตำรวจแห่งชาติเป็นอำนาจหน้าที่ของนายกรัฐมนตรีในการคัดเลือกรายชื่อจากข้าราชการตำรวจตำแหน่งจเรตำรวจแห่งชาติหรือรองผู้บัญชาการตำรวจแห่งชาติ " +
        "เสนอ ก.ตร. พิจารณาให้ความเห็นชอบก่อนนำความกราบบังคมทูลเพื่อทรงพระกรุณาโปรดเกล้าโปรดกระหม่อมแต่งตั้ง"
      );
    }
    return primary.decisionTemplates?.paragraph1_law || "";
  }

  if (primary?.id === "gpc-deep-003") {
    if (stage === "procedure") {
      return (
        "พิเคราะห์แล้วเห็นว่า พระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๗๗ (๖) บัญญัติระยะเวลาการดำรงตำแหน่งขั้นต่ำในการเลื่อนตำแหน่งสูงขึ้นระดับรองผู้บังคับการลงมาถึงสารวัตร " +
        "มาตรา ๘๐ บัญญัติให้การเลื่อนตำแหน่งสูงขึ้นระดับดังกล่าวแต่งตั้งจากข้าราชการตำรวจในหน่วยนั้นเท่านั้น " +
        "และมาตรา ๘๑ (๑) (ข) และ (๒) กำหนดผู้มีอำนาจสั่งแต่งตั้งตามสังกัด ได้แก่ ผู้บัญชาการตำรวจแห่งชาติสำหรับสังกัดสำนักงานผู้บัญชาการตำรวจแห่งชาติ " +
        "หรือผู้บัญชาการสำหรับสังกัดกองบัญชาการที่มิได้สังกัดสำนักงานผู้บัญชาการตำรวจแห่งชาติ " +
        "ประกอบกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ ข้อ ๗ (๑) (ค) ข้อ ๑๗ และหนังสือสำนักงานตำรวจแห่งชาติ ที่ ๐๐๐๙.๒๓๑/ว ๒๔๕๖"
      );
    }
    return (
      "พิเคราะห์แล้วเห็นว่า พระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๖๐ (๒) และ (๓) บัญญัติให้การจัดระเบียบข้าราชการตำรวจและการเลื่อนตำแหน่งต้องคำนึงถึงระบบคุณธรรม ความรู้ความสามารถ ความเสมอภาค ความเป็นธรรม อาวุโส ผลงาน ศักยภาพ และความประพฤติประกอบกัน " +
      "และมาตรา ๘๒ (๓) และ (๔) บัญญัติให้การเลื่อนตำแหน่งสูงขึ้นระดับรองผู้บังคับการลงมาถึงสารวัตรพิจารณาตามลำดับอาวุโสไม่น้อยกว่าร้อยละสามสิบสามของจำนวนตำแหน่งว่างในแต่ละระดับของหน่วยนั้น " +
      "ส่วนที่เหลือร้อยละหกสิบเจ็ดให้พิจารณาอาวุโสและความรู้ความสามารถประกอบกัน ประกอบกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ ข้อ ๔๗ (๓) และ (๔)"
    );
  }

  // General police appointment grievance fallback (strictly verified Police Act 2565 + KTR 2567)
  if (stage === "procedure") {
    return (
      "พิเคราะห์แล้วเห็นว่า พระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๗๖ มาตรา ๗๗ มาตรา ๗๘ และมาตรา ๘๑ " +
      "ประกอบกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ ข้อ ๗ ข้อ ๘ และข้อ ๑๗ " +
      "กำหนดหลักเกณฑ์ คุณสมบัติเฉพาะสำหรับตำแหน่ง ระยะเวลาการดำรงตำแหน่งขั้นต่ำ อำนาจของผู้บังคับบัญชาและคณะกรรมการพิจารณาการแต่งตั้ง " +
      "ตลอดจนขั้นตอนการเสนอรายชื่อให้ ก.ตร. พิจารณาให้ความเห็นชอบหรือสั่งแต่งตั้งตามลำดับชั้นของตำแหน่ง"
    );
  }
  return (
    "พิเคราะห์แล้วเห็นว่า พระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๖๐ (๒) และ (๓) บัญญัติให้การจัดระเบียบข้าราชการตำรวจและการเลื่อนตำแหน่งต้องยึดระบบคุณธรรม " +
    "ความรู้ความสามารถ ความเสมอภาค ความเป็นธรรม ประโยชน์ของทางราชการ ผลสัมฤทธิ์และประสิทธิภาพขององค์กร โดยพิจารณาจากอาวุโส ผลงาน ศักยภาพ และความประพฤติประกอบกัน " +
    "ประกอบมาตรา ๘๒ และกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ ข้อ ๓๒ ข้อ ๓๙ และข้อ ๔๗ ที่กำหนดสัดส่วนอาวุโสและหลักเกณฑ์การพิจารณาในกลุ่มความรู้ความสามารถโดยคำนึงถึงประสบการณ์ตรงและประโยชน์ของทางราชการเป็นสำคัญ"
  );
}

function buildDeterministicStages(
  caseData: IntakeCase,
  options: SynthesizeGrievanceOptions,
): {
  stages: SynthesizedStageOutput[];
  matchedDoctrines: DeepDoctrine[];
  admissibility: AdmissibilityAnalysis;
  gaps: string[];
} {
  const pb = getPhrasebook();
  const petitioner = toThaiDigits((caseData.petitionerName || "ผู้ร้องทุกข์").trim());
  const subject = toThaiDigits((caseData.subject || "การพิจารณาแต่งตั้งข้าราชการตำรวจ").trim());
  const respondentsList = (caseData.respondents || []).map((r) => toThaiDigits(r.name.trim())).filter(Boolean);
  const respondentSummary = respondentsList.length ? respondentsList.join(" และ ") : "คู่กรณีในการร้องทุกข์";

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
    options.customGuidance || "",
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
  const admissibility = analyzeAdmissibilityDates(caseData, combinedText);
  const gaps: string[] = [];

  if (!complaintDocs.length && !(caseData.draftBlocks || []).some((b) => b.blockType === "doc_section")) {
    gaps.push("ยังไม่พบเอกสารคำร้องทุกข์ในสำนวน กรุณาอัปโหลดไฟล์ PDF คำร้องทุกข์เพื่อให้ระบบสกัดข้อเท็จจริงได้ครบถ้วน");
  }
  if (!responseDocs.length) {
    gaps.push("ยังไม่พบคำแก้คำร้องทุกข์หรือคำชี้แจงของคู่กรณี/ต้นสังกัด (ข้อ ๖๗ กฎ ก.พ.ค.ตร. ๒๕๖๗ ต้องให้คู่กรณีมีโอกาสชี้แจงก่อนวินิจฉัย)");
  }
  if (admissibility.status === "needs_dates") {
    gaps.push("ยังไม่พบวันที่ทราบคำสั่งแต่งตั้งและวันที่ยื่นคำร้องทุกข์ครบทั้งสองวันเพื่อยืนยันกรอบเวลา ๓๐ วันตามข้อ ๔๘");
  }
  if (!(caseData.meetingNo || "").trim() || !(caseData.meetingDateText || "").trim()) {
    gaps.push("ยังไม่ได้ระบุครั้งที่ประชุมและวันที่ประชุม ก.พ.ค.ตร. ในข้อมูลหัวเรื่องสำนวน");
  }
  for (const d of matchedDoctrines) {
    for (const rc of d.riskChecks || []) {
      if (rc.severity === "HIGH") {
        gaps.push(`[${d.code}] ${rc.title}`);
      }
    }
  }

  // --- Stage 1: ข้อเท็จจริงรับฟังได้ว่า ---
  const factsLines: string[] = [];
  factsLines.push(
    `${pb.establishedFactsLeadIn} ผู้ร้องทุกข์ (${petitioner}${caseData.petitionerPosition ? ` ตำแหน่ง ${toThaiDigits(caseData.petitionerPosition)}` : ""}) ได้ยื่นคำร้องทุกข์ต่อ ก.พ.ค.ตร. เรื่อง ${subject} โดยมี ${respondentSummary} เป็นคู่กรณีในการร้องทุกข์`,
  );
  if (datedFacts.length > 0) {
    const timeline = datedFacts
      .map((f, idx) => `(${toThaiDigits(String(idx + 1))}) เมื่อวันที่ ${f.dateThai} ${f.sentence}`)
      .join(" ");
    factsLines.push(`จากพยานหลักฐานและเอกสารในสำนวนปรากฏลำดับเหตุการณ์สำคัญ ดังนี้ ${timeline}`);
  } else if (complaintDocs.length > 0) {
    factsLines.push(
      `สาระสำคัญตามเอกสารในสำนวนปรากฏว่า ${condenseExcerpt(complaintDocs[0], 420)}`,
    );
  } else {
    factsLines.push(
      "[รอประมวลข้อเท็จจริงยุติเรียงตามลำดับเวลาจากคำร้องทุกข์ คำแก้คำร้องทุกข์ และคำชี้แจงของต้นสังกัด]",
    );
  }
  const establishedFactsContent = toThaiDigits(factsLines.join("\n\n"));

  // --- Stage 2: ประเด็นเงื่อนไขการรับคำร้องทุกข์ ---
  const admLines: string[] = [];
  admLines.push(
    `${pb.admissibilityHeading} พิเคราะห์แล้วเห็นว่า พระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๔ มาตรา ๘๗ วรรคหนึ่ง และมาตรา ๑๔๗ ประกอบกฎ ก.พ.ค.ตร. ว่าด้วยการร้องทุกข์และการพิจารณาวินิจฉัยเรื่องร้องทุกข์ พ.ศ. ๒๕๖๗ ข้อ ๘ วรรคสอง ข้อ ๔๘ และส่วนที่ ๗ ข้อ ๖๓ ถึงข้อ ๖๗ กำหนดให้ข้าราชการตำรวจที่เห็นว่าไม่ได้รับความเป็นธรรมในการแต่งตั้งมีสิทธิร้องทุกข์ต่อ ก.พ.ค.ตร. ภายในสามสิบวันนับแต่วันที่ทราบหรือถือว่าทราบเหตุแห่งการร้องทุกข์`,
  );
  if (options.verdictDirection === "inadmissible") {
    if (admissibility.status === "fail_late" && admissibility.dayDelta !== null) {
      admLines.push(
        `พิจารณาแล้วเห็นว่า ผู้ร้องทุกข์ทราบเหตุแห่งการร้องทุกข์เมื่อวันที่ ${admissibility.knownDateText} แต่มายื่นคำร้องทุกข์เมื่อวันที่ ${admissibility.filingDateText} ซึ่งล่วงเลยกำหนดระยะเวลาสามสิบวันมาแล้ว (รวม ${toThaiDigits(String(admissibility.dayDelta))} วัน) โดยไม่ปรากฏเหตุจำเป็นอันสมควร คำร้องทุกข์นี้จึงไม่เข้าเงื่อนไขตามข้อ ๔๘ ที่ ก.พ.ค.ตร. จะรับไว้พิจารณาวินิจฉัยเนื้อหาได้`,
      );
    } else {
      admLines.push(pb.admissibilityFailLate);
    }
  } else if (admissibility.status === "pass" && admissibility.dayDelta !== null) {
    admLines.push(
      `พิจารณาแล้วเห็นว่า ผู้ร้องทุกข์เป็นข้าราชการตำรวจตามมาตรา ๔ มีเหตุแห่งการร้องทุกข์เกี่ยวกับการแต่งตั้งตามมาตรา ๘๗ วรรคหนึ่ง ประกอบกฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗ ข้อ ๘ วรรคสอง โดยปรากฏข้อเท็จจริงว่าผู้ร้องทุกข์ทราบเหตุเมื่อวันที่ ${admissibility.knownDateText} และยื่นคำร้องทุกข์เมื่อวันที่ ${admissibility.filingDateText} (ภายใน ${toThaiDigits(String(admissibility.dayDelta))} วัน) จึงเป็นการยื่นภายในกำหนดสามสิบวันตามข้อ ๔๘ เรื่องร้องทุกข์นี้อยู่ในอำนาจของ ก.พ.ค.ตร. ที่จะรับไว้พิจารณาวินิจฉัยได้`,
    );
  } else if (admissibility.status === "fail_late" && admissibility.dayDelta !== null) {
    admLines.push(
      `พิจารณาแล้วเห็นว่า จากเอกสารในสำนวนปรากฏวันที่ทราบเหตุ ${admissibility.knownDateText} และวันที่ยื่นคำร้องทุกข์ ${admissibility.filingDateText} (ระยะห่าง ${toThaiDigits(String(admissibility.dayDelta))} วัน ซึ่งเกินกรอบสามสิบวันตามข้อ ๔๘) [กรุณาตรวจสอบวันรับทราบคำสั่งจริงและวันประทับตราไปรษณีย์ลงทะเบียนยืนยันอีกครั้งก่อนมีมติ]`,
    );
  } else {
    admLines.push(
      `${pb.admissibilityPass} [โปรดตรวจสอบยืนยันวันทราบเหตุแห่งการร้องทุกข์และวันรับคำร้องทุกข์ให้ครบถ้วน]`,
    );
  }
  const admissibilityContent = toThaiDigits(admLines.join("\n\n"));

  // --- Stage 3: ประเด็นที่ ๑ ความชอบด้วยขั้นตอนและกระบวนการตามกฎหมาย ---
  const procLaw = buildStatutoryLawParagraph(matchedDoctrines, "procedure");
  const respProcedureHint = responseDocs.length
    ? `สำหรับคำชี้แจงของคู่กรณีในการร้องทุกข์สรุปความได้ว่า ${condenseExcerpt(responseDocs[0], 340)}`
    : "ทั้งนี้ อยู่ระหว่างตรวจสอบเอกสารรายงานการประชุมคณะกรรมการพิจารณาการแต่งตั้งและคำชี้แจงของคู่กรณีประกอบ";

  let procAnalysis = "";
  if (options.verdictDirection === "inadmissible") {
    procAnalysis =
      "พิจารณาแล้วเห็นว่า เมื่อคำร้องทุกข์ไม่เข้าเงื่อนไขที่จะรับไว้พิจารณาในประเด็นเบื้องต้นแล้ว จึงไม่จำต้องพิจารณาวินิจฉัยในประเด็นเนื้อหาด้านขั้นตอนตามกฎหมายอีกต่อไป";
  } else if (primaryDoctrine?.id === "gpc-deep-002") {
    procAnalysis =
      `พิจารณาแล้วเห็นว่า การคัดเลือกแต่งตั้งระดับผู้บัญชาการอยู่ภายใต้บังคับมาตรา ๗๘ (๓) แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ ซึ่งมิได้กำหนดขั้นตอนบังคับต้องมีข้อมูลเสนอแต่งตั้งจากระดับกองบัญชาการดังเช่นระดับรองผู้บัญชาการและผู้บังคับการตามมาตรา ๗๘ (๔) เมื่อผู้บัญชาการตำรวจแห่งชาติคัดเลือกรายชื่อผ่านคณะกรรมการพิจารณาการแต่งตั้งระดับสำนักงานตำรวจแห่งชาติตามมาตรา ๘๑ (๑) (ก) และเสนอ ก.ตร. ให้ความเห็นชอบแล้ว กระบวนการในส่วนขั้นตอนตามกฎหมายจึงเป็นไปตามบทบัญญัติดังกล่าว ${respProcedureHint}`;
  } else if (primaryDoctrine?.id === "gpc-deep-001") {
    procAnalysis =
      `พิจารณาแล้วเห็นว่า โดยโครงสร้างการบริหารราชการแผ่นดินและการคัดเลือกแต่งตั้งตามมาตรา ๗๘ (๑) ประกอบมาตรา ๒๒ (๓) แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ การที่รองผู้บัญชาการตำรวจแห่งชาติเคยพบปะประสานงานหรือรู้จักคุ้นเคยกับนายกรัฐมนตรีเป็นปกติวิสัยโดยสภาพตำแหน่ง ไม่เข้าเหตุต้องห้ามตามมาตรา ๑๓ ไม่ถือเป็นสภาพร้ายแรงตามมาตรา ๑๖ และเข้าข้อยกเว้นตามมาตรา ๑๘ แห่งพระราชบัญญัติวิธีปฏิบัติราชการทางปกครอง พ.ศ. ๒๕๓๙ ตลอดจนรัฐธรรมนูญ มาตรา ๑๘๖ วรรคหนึ่ง และได้ผ่านการพิจารณาให้ความเห็นชอบโดย ก.ตร. แล้ว ${respProcedureHint}`;
  } else {
    procAnalysis =
      `พิจารณาแล้วเห็นว่า เมื่อตรวจสอบอำนาจของผู้บังคับบัญชาผู้มีอำนาจสั่งแต่งตั้งหรือเสนอแต่งตั้ง องค์ประกอบของคณะกรรมการกลั่นกรองหรือคณะกรรมการพิจารณาการแต่งตั้ง และลำดับขั้นตอนการดำเนินการตามกฎหมายประกอบข้อเท็จจริงในสำนวนแล้ว ${respProcedureHint} จึงเห็นควรตรวจสอบยืนยันรายงานการประชุมและคำสั่งแต่งตั้งในสำนวนว่าได้ดำเนินการครบถ้วนตามขั้นตอนที่กฎหมายกำหนดหรือไม่`;
  }
  const meritProcedureContent = toThaiDigits(`${pb.procedureHeading}\n\n${procLaw}\n\n${procAnalysis}`);

  // --- Stage 4: ประเด็นที่ ๒ การใช้ดุลพินิจและความเหมาะสมตามระบบคุณธรรม ---
  const discLaw = buildStatutoryLawParagraph(matchedDoctrines, "discretion");
  const claimExcerpt = complaintDocs.length
    ? condenseExcerpt(complaintDocs[0], 380)
    : "ผู้ร้องทุกข์อ้างว่ามีคุณสมบัติ อาวุโส ความรู้ความสามารถ และประสบการณ์ตรงในสายงานครบถ้วน แต่ไม่ได้รับความเป็นธรรมในการพิจารณาแต่งตั้ง";
  const respExcerpts = responseDocs.map((d, idx) => {
    const label = d.respondentName
      ? toThaiDigits(d.respondentName)
      : `คู่กรณีในการร้องทุกข์${responseDocs.length > 1 ? `ที่ ${toThaiDigits(String(idx + 1))}` : ""}`;
    return `สำหรับกรณีที่ ${label} ชี้แจงว่า ${condenseExcerpt(d, 300)} นั้น`;
  });
  const rebuttalExcerpt = rebuttalDocs.length
    ? `ขณะที่ผู้ร้องทุกข์ได้ชี้แจงโต้แย้งเพิ่มเติมว่า ${condenseExcerpt(rebuttalDocs[0], 260)}`
    : "";
  const guidanceLine = (options.customGuidance || "").trim()
    ? `ประเด็นสาระสำคัญที่นำมาพิจารณาประกอบเพิ่มเติม คือ ${toThaiDigits(options.customGuidance!.trim())}`
    : "";

  let discAnalysis = "";
  if (options.verdictDirection === "inadmissible") {
    discAnalysis =
      "พิจารณาแล้วเห็นว่า เมื่อเรื่องร้องทุกข์ไม่เข้าเงื่อนไขที่จะรับไว้พิจารณาวินิจฉัยได้ตามประเด็นเบื้องต้นแล้ว จึงไม่จำต้องพิจารณาวินิจฉัยในประเด็นการใช้ดุลพินิจอีกต่อไป";
  } else if (primaryDoctrine?.id === "gpc-deep-002" && options.verdictDirection === "remedy") {
    discAnalysis = [
      primaryDoctrine.decisionTemplates?.paragraph2_analysis || "",
      ...respExcerpts.map((r) => `${r} เห็นว่าเหตุผลดังกล่าวยังไม่มีน้ำหนักเพียงพอที่จะรับฟังได้เมื่อเทียบกับคุณสมบัติเฉพาะทางและหลักความเสมอภาคตามมาตรา ๖๐ (๒) และ (๓)`),
      guidanceLine,
    ]
      .filter(Boolean)
      .join("\n\n");
  } else if (options.verdictDirection === "remedy") {
    discAnalysis = [
      `พิจารณาแล้วเห็นว่า ข้อเท็จจริงตามคำร้องทุกข์ปรากฏว่า ${claimExcerpt}`,
      ...respExcerpts.map(
        (r) =>
          `${r} เห็นว่าเมื่อพิจารณาข้อเท็จจริง พยานหลักฐาน และหลักเกณฑ์ตามระบบคุณธรรมประกอบกันแล้ว คำชี้แจงดังกล่าวยังมิได้แสดงเหตุผลเชิงประจักษ์และยังไม่ปรากฏการนำคุณสมบัติ ความรู้ความสามารถ ประสบการณ์ตรง และผลงานของผู้ร้องทุกข์มาพิจารณาเปรียบเทียบอย่างครบถ้วนและเสมอภาค`,
      ),
      rebuttalExcerpt,
      guidanceLine,
      "เมื่อพิจารณาข้อเท็จจริง พยานหลักฐาน และข้อกฎหมายประกอบกันแล้ว กรณีจึงเป็นการใช้ดุลพินิจที่ยังไม่เหมาะสมและยังไม่สอดคล้องกับระบบคุณธรรมตามมาตรา ๖๐ (๒) และ (๓) และมาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ ประกอบกฎ ก.ตร. ว่าด้วยการแต่งตั้งข้าราชการตำรวจ พ.ศ. ๒๕๖๗ สมควรดำเนินการเยียวยาแก่ผู้ร้องทุกข์ตามอำนาจหน้าที่",
    ]
      .filter(Boolean)
      .join("\n\n");
  } else if (options.verdictDirection === "dismiss") {
    discAnalysis = [
      `พิจารณาแล้วเห็นว่า สำหรับประเด็นที่ผู้ร้องทุกข์กล่าวอ้างว่า ${claimExcerpt}`,
      ...respExcerpts.map(
        (r) =>
          `${r} เห็นว่าคำชี้แจงดังกล่าวมีเหตุผลและพยานหลักฐานรองรับ สอดคล้องกับหลักเกณฑ์การพิจารณาอาวุโส ความรู้ความสามารถ ศักยภาพ และความเหมาะสมกับลักษณะงานของตำแหน่งตามที่กฎหมายกำหนด`,
      ),
      rebuttalExcerpt
        ? `${rebuttalExcerpt} เห็นว่าข้อโต้แย้งดังกล่าวยังไม่มีน้ำหนักเพียงพอที่จะรับฟังได้ว่าการใช้ดุลพินิจไม่ชอบด้วยกฎหมายหรือไม่เป็นธรรม`
        : "",
      guidanceLine,
      "ส่วนข้อกล่าวอ้างอื่นที่มิได้มีพยานหลักฐานยืนยันข้อเท็จจริง ประเด็นนั้นจึงไม่อาจรับฟังได้ เมื่อพิจารณาข้อเท็จจริง พยานหลักฐาน และข้อกฎหมายประกอบกันแล้ว การพิจารณาแต่งตั้งของคู่กรณีในการร้องทุกข์จึงเป็นการใช้ดุลพินิจที่ชอบด้วยกฎหมาย เหมาะสม และสอดคล้องกับระบบคุณธรรมตามมาตรา ๖๐ และมาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ แล้ว",
    ]
      .filter(Boolean)
      .join("\n\n");
  } else {
    // Neutral / balanced analysis before committee sets final flag
    discAnalysis = [
      `พิจารณาแล้วเห็นว่า ข้อเท็จจริงฝ่ายผู้ร้องทุกข์มีสาระสำคัญคือ ${claimExcerpt}`,
      ...(respExcerpts.length
        ? respExcerpts.map(
            (r) =>
              `${r} ซึ่งจำเป็นต้องชั่งน้ำหนักพยานหลักฐานเปรียบเทียบระหว่างคุณสมบัติ ความรู้ความสามารถ อาวุโส ประสบการณ์ตรง และรายงานการประชุมคณะกรรมการพิจารณาการแต่งตั้งอย่างรอบคอบ`,
          )
        : [
            "อย่างไรก็ดี ยังไม่ปรากฏคำแก้คำร้องทุกข์หรือเอกสารรายงานการประชุมคณะกรรมการพิจารณาการแต่งตั้งครบถ้วน จึงต้องตรวจสอบข้อเท็จจริงจากฝ่ายคู่กรณีเพิ่มเติมตามข้อ ๖๗ แห่งกฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗",
          ]),
      rebuttalExcerpt,
      guidanceLine,
      "จึงเห็นควรพิจารณาชั่งน้ำหนักพยานหลักฐานทั้งสองฝ่ายประกอบมาตรฐานความเสมอภาคและระบบคุณธรรมตามมาตรา ๖๐ (๒) และ (๓) และมาตรา ๘๒ แห่งพระราชบัญญัติตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ เพื่อวินิจฉัยชี้ขาดต่อไป",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  const meritDiscretionContent = toThaiDigits(`${pb.discretionHeading}\n\n${discLaw}\n\n${discAnalysis}`);

  // --- Stage 5: จึงวินิจฉัย ---
  let verdictContent = "";
  if (options.verdictDirection === "remedy") {
    verdictContent = options.nearRetirement
      ? `${pb.verdictRemedy}\n\n${pb.verdictRemedyNearRetirement}`
      : pb.verdictRemedy;
  } else if (options.verdictDirection === "dismiss") {
    verdictContent = pb.verdictDismiss;
  } else if (options.verdictDirection === "inadmissible") {
    verdictContent = pb.verdictInadmissible;
  } else {
    verdictContent = pb.verdictNeutralPending;
  }
  verdictContent = toThaiDigits(verdictContent);

  const stageMap: Record<DecisionStageBlockType, string> = {
    established_facts: establishedFactsContent,
    admissibility: admissibilityContent,
    merit_procedure: meritProcedureContent,
    merit_discretion: meritDiscretionContent,
    verdict: verdictContent,
  };

  const requested =
    options.targetStages && options.targetStages.length > 0
      ? DECISION_STAGE_ORDER.filter((s) => options.targetStages!.includes(s))
      : [...DECISION_STAGE_ORDER];

  const stages: SynthesizedStageOutput[] = requested.map((blockType) => {
    const content = stageMap[blockType];
    const toneWarnings = proofreadText(content)
      .issues.filter((i) => i.type === "judicial_tone")
      .map((i) => `"${i.found}" → ${i.suggestion}`);
    return {
      blockType,
      title: DECISION_STAGE_LABELS[blockType],
      content,
      toneWarnings,
    };
  });

  return { stages, matchedDoctrines, admissibility, gaps };
}

async function polishWithFreeAi(params: {
  caseData: IntakeCase;
  baseStages: SynthesizedStageOutput[];
  matchedDoctrines: DeepDoctrine[];
  options: SynthesizeGrievanceOptions;
}): Promise<{ stages: SynthesizedStageOutput[]; modeUsed: SynthesisMode }> {
  const { caseData, baseStages, matchedDoctrines, options } = params;
  const mode = options.mode || "gemini_free";
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  let endpoint = "";
  let apiKey = "";
  let model = "";

  // Strictly FREE-ONLY providers (Gemini Free Tier or local Ollama). NEVER touches paid OpenAI/DeepSeek keys!
  if (mode === "gemini_free") {
    apiKey = String(options.geminiApiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error(
        "ยังไม่ได้ระบุ Google Gemini API Key (ฟรี 0 บาทจาก Google AI Studio) — กรุณากรอกคีย์ฟรีหรือใช้โหมดฐานคิดเชิงลึก 0 บาทออฟไลน์",
      );
    }
    endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    model = (process.env.GEMINI_FREE_MODEL || "gemini-2.5-flash").trim();
  } else if (mode === "ollama_free") {
    const base = String(
      options.ollamaBaseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
    )
      .trim()
      .replace(/\/+$/, "");
    endpoint = `${base}/chat/completions`;
    apiKey = "ollama";
    model = String(options.ollamaModel || process.env.OLLAMA_MODEL || "qwen2.5:7b").trim();
  } else {
    return { stages: baseStages, modeUsed: "rule_free" };
  }

  const sensitiveValues: Array<{ kind: "PERSON" | "CASE" | "ID"; value: string }> = [
    { kind: "PERSON", value: caseData.petitionerName || "" },
    { kind: "PERSON", value: toThaiDigits(caseData.petitionerName || "") },
    ...(caseData.respondents || []).flatMap((r) => [
      { kind: "PERSON" as const, value: r.name || "" },
      { kind: "PERSON" as const, value: toThaiDigits(r.name || "") },
    ]),
    { kind: "CASE", value: caseData.blackNumber || "" },
    { kind: "CASE", value: toThaiDigits(caseData.blackNumber || "") },
    { kind: "CASE", value: toArabicDigits(caseData.blackNumber || "") },
    { kind: "CASE", value: caseData.redNumber || "" },
    { kind: "CASE", value: toThaiDigits(caseData.redNumber || "") },
  ];

  const docContext = (caseData.documents || [])
    .map((d) => {
      const slot = INTAKE_SLOT_CATALOG[d.slotType]?.label || d.slotType;
      return `[${slot}${d.respondentName ? ` · ${d.respondentName}` : ""}${d.docDateText ? ` · ลงวันที่ ${d.docDateText}` : ""}]\n${condenseExcerpt(d, 1600)}`;
    })
    .join("\n\n");

  const payloadObj = {
    petitioner_name: caseData.petitionerName || "",
    black_number: caseData.blackNumber || "",
    respondents: (caseData.respondents || []).map((r) => r.name),
    verdict_direction: options.verdictDirection,
    near_retirement: Boolean(options.nearRetirement),
    custom_guidance: options.customGuidance || "",
    subject: caseData.subject || "",
    matched_doctrines: matchedDoctrines.map((d) => ({
      code: d.code,
      title: d.title,
      coreThesis: d.coreThesis || "",
    })),
    case_documents_condensed: docContext,
    baseline_draft_stages: baseStages.map((s) => ({
      blockType: s.blockType,
      title: s.title,
      content: s.content,
    })),
  };

  const { text: maskedInput, mapping } = pseudonymizeText(JSON.stringify(payloadObj), sensitiveValues);

  const systemPrompt =
    "คุณเป็นผู้ช่วยนิติกรอาวุโส ก.พ.ค.ตร. มีหน้าที่เกลาและเชื่อมโยงร่างคำวินิจฉัยเรื่องร้องทุกข์ภาษาไทยจาก baseline_draft_stages และ case_documents_condensed ให้กระชับ สละสลวย สมบูรณ์ และเป็นกลางทางศาล\n" +
    "กฎเหล็ก:\n" +
    "1. คง token ปิดบังชื่อในรูป [[PERSON_1]], [[CASE_1]] ไว้ตรงตามเดิมทุกตัว ห้ามดัดแปลงหรือแปล token\n" +
    "2. อ้างอิงเฉพาะมาตราและกฎที่ปรากฏใน baseline_draft_stages หรือ case_documents_condensed เท่านั้น ห้ามแต่งมาตราใหม่เอง\n" +
    "3. ใช้ตัวเลขไทยทั้งหมด และคงโครงสร้าง พิเคราะห์แล้วเห็นว่า (เรียงศักดิ์กฎหมายและมาตรา) → พิจารณาแล้วเห็นว่า (ปรับข้อเท็จจริง) → จึงวินิจฉัย ตาม verdict_direction ที่กำหนด\n" +
    "4. มาตรฐานถ้อยคำทางศาลเป็นกลาง: ห้ามใช้คำว่า ด่างพร้อย, หักล้างได้ดังนี้, หักล้างข้อต่อสู้, โดยอำเภอใจ, โดยพลการ, เอื้อประโยชน์แก่พวกพ้อง, ข้ออ้างลอย ๆ, ฟังไม่ขึ้นอย่างยิ่ง, แต่กลับ\n" +
    '5. ตอบกลับเป็น JSON เท่านั้นในรูป {"stages":[{"blockType":"...","content":"..."}]} โดยครบทุก blockType ที่ส่งเข้าไป';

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
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: maskedInput },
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
        byType.set(s.blockType, restorePseudonyms(s.content.trim(), mapping));
      }
    }

    const polished: SynthesizedStageOutput[] = baseStages.map((base) => {
      const nextContent = toThaiDigits(byType.get(base.blockType) || base.content);
      const toneWarnings = proofreadText(nextContent)
        .issues.filter((i) => i.type === "judicial_tone")
        .map((i) => `"${i.found}" → ${i.suggestion}`);
      return {
        ...base,
        content: nextContent,
        toneWarnings,
      };
    });

    return { stages: polished, modeUsed: mode };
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
  let fallbackNotice: string | undefined;

  if (mode === "gemini_free" || mode === "ollama_free") {
    try {
      const polished = await polishWithFreeAi({
        caseData,
        baseStages: deterministic.stages,
        matchedDoctrines: deterministic.matchedDoctrines,
        options,
      });
      finalStages = polished.stages;
      modeUsed = polished.modeUsed;
    } catch (err) {
      fallbackNotice = `${err instanceof Error ? err.message : "เกลาด้วย AI ฟรีไม่สำเร็จ"} — ระบบใช้ผลสังเคราะห์จากฐานคิดเชิงลึก 0 บาทออฟไลน์ให้แทนเรียบร้อยแล้ว`;
      finalStages = deterministic.stages;
      modeUsed = "rule_free";
    }
  }

  const toneWarningCount = finalStages.reduce((sum, s) => sum + s.toneWarnings.length, 0);
  const summary: SynthesisSummaryMetadata = {
    mode: modeUsed,
    verdictDirection: options.verdictDirection,
    nearRetirement: Boolean(options.nearRetirement),
    matchedDoctrines: deterministic.matchedDoctrines.map((d) => ({
      code: d.code,
      title: d.shortTitle || d.title,
    })),
    admissibilityStatus: deterministic.admissibility.status,
    dayDelta: deterministic.admissibility.dayDelta,
    gaps: deterministic.gaps,
    toneWarningCount,
    customGuidance: (options.customGuidance || "").trim() || undefined,
    generatedBy: options.actorName || "แอดมิน / กรรมการ ก.พ.ค.ตร.",
    generatedAt: new Date().toISOString(),
  };

  return {
    stages: finalStages,
    summary,
    modeUsed,
    fallbackNotice,
  };
}
