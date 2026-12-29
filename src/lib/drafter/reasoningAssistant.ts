import {
  JUDICIAL_TONE_RULES,
  SHARED_REASONING_ASSISTANT_PROMPT,
} from "../../../shared/gpc-drafting-policy.mjs";
import {
  buildCaseSensitiveValues,
  inspectAndRedactForAi,
  restorePseudonyms,
} from "./aiGuard";
import { normalizeThaiText, toArabicDigits, toThaiDigits } from "./proofreader";
import {
  extractStatuteMentions,
  lintStatuteCitations,
  resolveVerbatimStatute,
  type VerbatimStatuteEntry,
} from "./statuteRegistry";
import {
  INTAKE_SLOT_CATALOG,
  type DecisionStageBlockType,
  type IntakeCase,
  type SynthesisMode,
  type VerdictDirection,
} from "./types";

export interface GroundedFactRef {
  sourceId: string;
  docLabel: string;
  quote: string;
}

export interface GroundedLawRef {
  citationKey: string;
  actTitle: string;
  sectionLabel: string;
  source: string;
  verificationLevel: string;
}

export interface GroundedReasoningSuggestion {
  id: string;
  title: string;
  text: string;
  factRefs: GroundedFactRef[];
  lawRefs: GroundedLawRef[];
  answersArgument: string;
  counterpoints: string[];
  gapsToVerify: string[];
  origin: "rule_grounded_offline" | "ollama_free" | "gemini_free";
}

export interface RejectedReasoningSuggestion {
  title: string;
  reasons: string[];
}

export interface ReasoningAssistantOptions {
  targetStage: Extract<DecisionStageBlockType, "merit_procedure" | "merit_discretion" | "admissibility">;
  /** Provider mode: defaults to local Ollama or offline rule-grounded mode (never paid API) */
  mode?: SynthesisMode;
  geminiApiKey?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  fetchImpl?: typeof fetch;
}

export interface ReasoningAssistantResult {
  direction: VerdictDirection;
  decidedBy: string;
  decidedAt: string;
  modeUsed: SynthesisMode;
  aiCallStatus: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
  suggestions: GroundedReasoningSuggestion[];
  rejectedSuggestions: RejectedReasoningSuggestion[];
  notices: string[];
}

const DEFAULT_STATUTE_KEYS_BY_STAGE: Record<
  ReasoningAssistantOptions["targetStage"],
  string[]
> = {
  admissibility: [
    "police-act-2565:4",
    "police-act-2565:87:p1",
    "kpkt-grievance-2567:8:p2",
    "kpkt-grievance-2567:10",
    "kpkt-grievance-2567:15",
    "kpkt-grievance-2567:33",
    "kpkt-grievance-2567:48:(4)",
  ],
  merit_procedure: [
    "police-act-2565:76",
    "police-act-2565:77",
    "police-act-2565:78",
    "police-act-2565:81",
    "ktr-appointment-2567:7",
    "ktr-appointment-2567:8",
    "kpkt-grievance-2567:67",
  ],
  merit_discretion: [
    "police-act-2565:60",
    "police-act-2565:80",
    "police-act-2565:82",
    "police-act-2565:83",
    "police-act-2565:90",
    "ktr-appointment-2567:47",
    "kpkt-grievance-2567:59",
  ],
};

function normalizeForQuoteMatch(s: string): string {
  return toArabicDigits(normalizeThaiText(s || ""))
    .replace(/\s+/g, " ")
    .trim();
}

function collectRecordExcerpts(caseData: IntakeCase): Array<{
  sourceId: string;
  docLabel: string;
  slotType: string;
  text: string;
}> {
  return (caseData.documents || [])
    .map((doc) => {
      const slot = INTAKE_SLOT_CATALOG[doc.slotType]?.short || doc.slotType;
      const text = normalizeThaiText(doc.editedText ?? doc.cleanedText ?? doc.rawText ?? "");
      return {
        sourceId: doc.id,
        docLabel: `${slot}${doc.respondentName ? ` (${doc.respondentName})` : ""}`,
        slotType: doc.slotType,
        text: text.slice(0, 2200),
      };
    })
    .filter((d) => d.text.length > 0);
}

function resolveApprovedStatutes(stage: ReasoningAssistantOptions["targetStage"]): VerbatimStatuteEntry[] {
  const keys = DEFAULT_STATUTE_KEYS_BY_STAGE[stage] || [];
  const entries: VerbatimStatuteEntry[] = [];
  for (const key of keys) {
    const resolved = resolveVerbatimStatute(key);
    if (resolved) entries.push(resolved);
  }
  return entries;
}

function extractFirstSentence(text: string, maxLen = 220): string {
  const clean = normalizeThaiText(text).replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen).trim();
}

/**
 * Deterministic 0-Baht evidence-grounded suggestion builder:
 * Generates strictly record-linked reasoning scaffolds ONLY when actual documentary quotes and
 * resolved statutes exist. Never fabricates claims or facts when documents are missing.
 */
function buildOfflineGroundedSuggestions(params: {
  caseData: IntakeCase;
  direction: VerdictDirection;
  stage: ReasoningAssistantOptions["targetStage"];
  excerpts: ReturnType<typeof collectRecordExcerpts>;
  statutes: VerbatimStatuteEntry[];
}): GroundedReasoningSuggestion[] {
  const { direction, stage, excerpts, statutes } = params;
  const complaints = excerpts.filter((e) => e.slotType === "complaint");
  const responses = excerpts.filter(
    (e) => e.slotType === "response_1" || e.slotType === "explanation" || e.slotType === "response_next",
  );

  if (complaints.length === 0 && responses.length === 0) {
    return [];
  }

  const suggestions: GroundedReasoningSuggestion[] = [];
  const primaryLaw = statutes[0];
  const secondaryLaw = statutes[1] || statutes[0];
  if (!primaryLaw) return [];

  if (complaints.length > 0) {
    const c = complaints[0];
    const quote = extractFirstSentence(c.text, 180);
    const hasResp = responses.length > 0;
    const respQuote = hasResp ? extractFirstSentence(responses[0].text, 160) : "";

    const factRefs: GroundedFactRef[] = [{ sourceId: c.sourceId, docLabel: c.docLabel, quote }];
    if (hasResp) {
      factRefs.push({
        sourceId: responses[0].sourceId,
        docLabel: responses[0].docLabel,
        quote: respQuote,
      });
    }

    const lawRefs: GroundedLawRef[] = [primaryLaw, ...(secondaryLaw && secondaryLaw !== primaryLaw ? [secondaryLaw] : [])].map(
      (l) => ({
        citationKey: l.citationKey,
        actTitle: l.actTitle,
        sectionLabel: l.sectionLabel,
        source: l.source,
        verificationLevel: l.verificationLevel,
      }),
    );

    const text =
      direction === "remedy"
        ? `เมื่อพิจารณาข้อกล่าวอ้างของผู้ร้องทุกข์ตามเอกสาร ${c.docLabel} ประกอบ${primaryLaw.actTitle} ${primaryLaw.sectionLabel} แล้ว เห็นควรตรวจสอบว่าคู่กรณีในการร้องทุกข์ได้แสดงเหตุผลและพยานหลักฐานประกอบการใช้ดุลพินิจในส่วนที่ผู้ร้องทุกข์ยกขึ้นอ้างอย่างครบถ้วนและเสมอภาคตามหลักเกณฑ์ที่กฎหมายกำหนดหรือไม่${hasResp ? ` โดยเทียบเคียงกับคำชี้แจงในเอกสาร ${responses[0].docLabel}` : ""}`
        : direction === "dismiss"
          ? `เมื่อพิจารณาข้อกล่าวอ้างของผู้ร้องทุกข์ตามเอกสาร ${c.docLabel} เปรียบเทียบกับ${hasResp ? `คำชี้แจงและพยานหลักฐานของคู่กรณีตามเอกสาร ${responses[0].docLabel}` : "พยานหลักฐานในสำนวน"} ประกอบ${primaryLaw.actTitle} ${primaryLaw.sectionLabel} แล้ว เห็นควรพิจารณาว่าเหตุผลที่คู่กรณีชี้แจงมีพยานหลักฐานรองรับและสอดคล้องกับหลักเกณฑ์ตามกฎหมายเพียงพอที่จะรับฟังได้หรือไม่`
          : `ประเด็นตามคำร้องทุกข์ (${c.docLabel}) ที่ต้องชั่งน้ำหนักตาม${primaryLaw.actTitle} ${primaryLaw.sectionLabel} คือ ข้อเท็จจริงตามคำกล่าวอ้างของผู้ร้องทุกข์เทียบกับพยานหลักฐานและเหตุผลของคู่กรณีในการร้องทุกข์`;

    const counterpoints: string[] = [];
    if (direction === "remedy") {
      counterpoints.push(
        hasResp
          ? `ต้องชั่งน้ำหนักคำชี้แจงของคู่กรณีตามเอกสาร ${responses[0].docLabel} ว่ามีเหตุผลความจำเป็นของทางราชการหรือมติคณะกรรมการรองรับหรือไม่`
          : "ยังไม่มีคำแก้คำร้องทุกข์จากคู่กรณี จึงต้องให้โอกาสคู่กรณีชี้แจงข้อเท็จจริงและเหตุผลการใช้ดุลพินิจก่อนวินิจฉัย (ข้อ ๕๐/ข้อ ๖๓ และข้อ ๖๗)",
      );
    } else if (direction === "dismiss") {
      counterpoints.push(
        "ต้องตรวจสอบว่าคู่กรณีได้นำคุณสมบัติ อาวุโส ความรู้ความสามารถ และประวัติการปฏิบัติหน้าที่ของผู้ร้องทุกข์เข้าพิจารณาเปรียบเทียบจริงตามรายงานการประชุมหรือไม่",
      );
    } else {
      counterpoints.push("ต้องเทียบพยานหลักฐานทั้งสองฝ่ายและบันทึกการประชุมคณะกรรมการพิจารณาการแต่งตั้งประกอบ");
    }

    const gapsToVerify: string[] = [];
    if (!hasResp) {
      gapsToVerify.push("ยังไม่พบคำแก้คำร้องทุกข์หรือเอกสารรายงานการประชุมคณะกรรมการพิจารณาการแต่งตั้งของคู่กรณี");
    }
    if (stage === "merit_discretion") {
      gapsToVerify.push("ตรวจเทียบลำดับอาวุโส ระยะเวลาครองตำแหน่ง และเกณฑ์ความรู้ความสามารถจากเอกสารต้นฉบับในสำนวน");
    }

    suggestions.push({
      id: `sug_offline_${stage}_1`,
      title: `แนวเหตุผลประกอบข้อเท็จจริงจาก ${c.docLabel} (${primaryLaw.sectionLabel})`,
      text: toThaiDigits(text),
      factRefs,
      lawRefs,
      answersArgument: hasResp
        ? `คำชี้แจงคู่กรณีตาม ${responses[0].docLabel}`
        : `ข้อกล่าวอ้างตาม ${c.docLabel}`,
      counterpoints,
      gapsToVerify,
      origin: "rule_grounded_offline",
    });
  }

  return suggestions;
}

/**
 * Validates every AI-generated reasoning suggestion against documentary quotes, resolved statutes,
 * citation allow-list, and neutral judicial language rules. Rejects unsupported claims transparently.
 */
export function validateReasoningSuggestion(
  raw: {
    title?: string;
    text?: string;
    factRefs?: Array<{ sourceId?: string; quote?: string }>;
    lawRefs?: string[];
    answersArgument?: string;
    counterpoints?: string[];
    gapsToVerify?: string[];
  },
  context: {
    excerptsById: Map<string, { sourceId: string; docLabel: string; text: string }>;
    approvedStatutesByKey: Map<string, VerbatimStatuteEntry>;
    origin: GroundedReasoningSuggestion["origin"];
    index: number;
  },
): { accepted?: GroundedReasoningSuggestion; rejected?: RejectedReasoningSuggestion } {
  const title = String(raw.title || `ข้อเสนอเหตุผลที่ ${toThaiDigits(String(context.index + 1))}`).trim();
  const text = toThaiDigits(String(raw.text || "").trim());
  const reasons: string[] = [];

  if (!text || text.length < 20) {
    reasons.push("ข้อความเหตุผลว่างหรือสั้นเกินไป");
  }

  // 1. Validate documentary factRefs: every quote MUST appear verbatim in the cited source document
  const validFactRefs: GroundedFactRef[] = [];
  const rawFactRefs = Array.isArray(raw.factRefs) ? raw.factRefs : [];
  for (const ref of rawFactRefs) {
    const sid = String(ref?.sourceId || "").trim();
    const quote = String(ref?.quote || "").trim();
    const src = context.excerptsById.get(sid);
    if (!src) {
      reasons.push(`ไม่พบเอกสารอ้างอิง sourceId="${sid}" ในสำนวน`);
      continue;
    }
    if (!quote || quote.length < 8) {
      reasons.push(`ข้อความอ้างอิงจากเอกสาร ${src.docLabel} สั้นเกินไปหรือไม่ระบุคำพูดตรง`);
      continue;
    }
    if (!normalizeForQuoteMatch(src.text).includes(normalizeForQuoteMatch(quote))) {
      reasons.push(`คำพูดที่อ้างอิงไม่ปรากฏตรงตามเอกสาร ${src.docLabel}`);
      continue;
    }
    validFactRefs.push({ sourceId: sid, docLabel: src.docLabel, quote: toThaiDigits(quote) });
  }
  if (validFactRefs.length === 0) {
    reasons.push("ไม่มีการอ้างอิงข้อเท็จจริงที่ยืนยันได้จากเอกสารในสำนวน (ห้ามกล่าวอ้างลอย ๆ)");
  }

  // 2. Validate lawRefs: every citationKey MUST resolve in approvedStatutes
  const validLawRefs: GroundedLawRef[] = [];
  const rawLawRefs = Array.isArray(raw.lawRefs) ? raw.lawRefs.map(String) : [];
  for (const key of rawLawRefs) {
    const st = context.approvedStatutesByKey.get(key) || resolveVerbatimStatute(key);
    if (!st) {
      reasons.push(`ไม่พบตัวบทกฎหมาย citationKey="${key}" ในคลังตัวบทของระบบ`);
      continue;
    }
    validLawRefs.push({
      citationKey: st.citationKey,
      actTitle: st.actTitle,
      sectionLabel: st.sectionLabel,
      source: st.source,
      verificationLevel: st.verificationLevel,
    });
  }
  if (validLawRefs.length === 0) {
    reasons.push("ไม่มีการอ้างอิงตัวบทกฎหมายที่ยืนยันได้จากคลังตัวบท");
  }

  // 3. Every มาตรา/ข้อ mentioned in suggestion.text MUST belong to validLawRefs
  if (validLawRefs.length > 0 && extractStatuteMentions(text).length > 0) {
    const citeIssues = lintStatuteCitations(text, {
      allowedKeys: validLawRefs.map((l) => l.citationKey),
    });
    if (citeIssues.length > 0) {
      reasons.push(
        `ข้อความเหตุผลอ้างข้อกฎหมายนอกรายการที่ยืนยัน: ${citeIssues.map((i) => i.raw).join(", ")}`,
      );
    }
  }

  // 4. Reject non-neutral/accusatory wording from Judicial Tone Rules
  for (const [banned] of JUDICIAL_TONE_RULES) {
    if (text.includes(banned)) {
      reasons.push(`พบถ้อยคำไม่เป็นกลางทางศาล ("${banned}")`);
    }
  }

  // 5. Reject Markdown/bullets/probability speculation
  if (/(?:^|\n)\s*(?:[-•*]|\*\*|###)|ความน่าจะเป็น|ร้อยละของโอกาสชนะ/.test(text)) {
    reasons.push("พบรูปแบบ Markdown/รายการ หรือการประเมินความน่าจะเป็นซึ่งขัดแนวทางข้อ ๓");
  }

  if (reasons.length > 0) {
    return { rejected: { title, reasons } };
  }

  return {
    accepted: {
      id: `sug_${context.origin}_${context.index + 1}`,
      title,
      text,
      factRefs: validFactRefs,
      lawRefs: validLawRefs,
      answersArgument: toThaiDigits(String(raw.answersArgument || "").trim()),
      counterpoints: Array.isArray(raw.counterpoints)
        ? raw.counterpoints.map((x) => toThaiDigits(String(x || "").trim())).filter(Boolean)
        : [],
      gapsToVerify: Array.isArray(raw.gapsToVerify)
        ? raw.gapsToVerify.map((x) => toThaiDigits(String(x || "").trim())).filter(Boolean)
        : [],
      origin: context.origin,
    },
  };
}

/**
 * Lane B — Grounded Reasoning Assistant (explicitly separated from Lane A polishing).
 * Prerequisites:
 *  - Committee/Admin has explicitly recorded `caseData.committeeDirection`
 *  - Every suggestion MUST be grounded in verbatim record quotes + official statutes
 *  - NEVER writes directly into `draftBlocks`; returns reviewable suggestions with counterpoints & gaps
 */
export async function generateGroundedReasoningSuggestions(
  caseData: IntakeCase,
  options: ReasoningAssistantOptions,
): Promise<ReasoningAssistantResult> {
  const committeeDir = caseData.committeeDirection;
  if (!committeeDir?.direction || !committeeDir.decidedBy) {
    throw new Error(
      "กรุณาบันทึกแนวทางผลเบื้องต้นโดยกรรมการเจ้าของสำนวน (committeeDirection) ก่อนขอข้อเสนอเหตุผลประกอบ",
    );
  }

  const stage = options.targetStage;
  const excerpts = collectRecordExcerpts(caseData);
  const statutes = resolveApprovedStatutes(stage);
  const notices: string[] = [];

  if (excerpts.length === 0) {
    return {
      direction: committeeDir.direction,
      decidedBy: committeeDir.decidedBy,
      decidedAt: committeeDir.decidedAt,
      modeUsed: "rule_free",
      aiCallStatus: "not_applicable",
      suggestions: [],
      rejectedSuggestions: [],
      notices: [
        "ยังไม่พบเอกสารคำร้องทุกข์หรือคำแก้คำร้องทุกข์ในสำนวน จึงไม่สามารถสร้างข้อเสนอเหตุผลที่มีหลักฐานรองรับได้",
      ],
    };
  }

  const requestedMode: SynthesisMode = options.mode || "rule_free";
  if (requestedMode === "rule_free") {
    const offline = buildOfflineGroundedSuggestions({
      caseData,
      direction: committeeDir.direction,
      stage,
      excerpts,
      statutes,
    });
    return {
      direction: committeeDir.direction,
      decidedBy: committeeDir.decidedBy,
      decidedAt: committeeDir.decidedAt,
      modeUsed: "rule_free",
      aiCallStatus: "not_applicable",
      suggestions: offline,
      rejectedSuggestions: [],
      notices,
    };
  }

  // Build masked payload & enforce 2-layer PII gate BEFORE contacting Ollama or Gemini Free
  const rawPayload = JSON.stringify({
    committee_direction: committeeDir.direction,
    target_stage: stage,
    record_excerpts: excerpts.map((e) => ({
      sourceId: e.sourceId,
      docLabel: e.docLabel,
      slotType: e.slotType,
      text: e.text,
    })),
    approved_statutes: statutes.map((s) => ({
      citationKey: s.citationKey,
      actTitle: s.actTitle,
      sectionLabel: s.sectionLabel,
      verbatimText: s.verbatimText,
    })),
  });

  const sensitiveValues = buildCaseSensitiveValues(caseData);
  const piiGate = inspectAndRedactForAi(rawPayload, sensitiveValues, {
    blockOnThirdPartyPerson: requestedMode === "gemini_free",
  });

  if (!piiGate.allowed) {
    const offline = buildOfflineGroundedSuggestions({
      caseData,
      direction: committeeDir.direction,
      stage,
      excerpts,
      statutes,
    });
    return {
      direction: committeeDir.direction,
      decidedBy: committeeDir.decidedBy,
      decidedAt: committeeDir.decidedAt,
      modeUsed: "rule_free",
      aiCallStatus: "blocked_pii",
      suggestions: offline,
      rejectedSuggestions: [],
      notices: [
        ...piiGate.blockedReasons,
        "ระบบหยุดการส่งข้อมูลไปยัง AI และจัดเตรียมข้อเสนอเหตุผลจากฐานหลักฐานออฟไลน์ให้แทน",
      ],
    };
  }

  let endpoint = "";
  let apiKey = "";
  let model = "";
  if (requestedMode === "gemini_free") {
    apiKey = String(options.geminiApiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      const offline = buildOfflineGroundedSuggestions({
        caseData,
        direction: committeeDir.direction,
        stage,
        excerpts,
        statutes,
      });
      return {
        direction: committeeDir.direction,
        decidedBy: committeeDir.decidedBy,
        decidedAt: committeeDir.decidedAt,
        modeUsed: "rule_free",
        aiCallStatus: "failed",
        suggestions: offline,
        rejectedSuggestions: [],
        notices: ["ยังไม่ได้ระบุ Google Gemini API Key ฟรี — ใช้ข้อเสนอเหตุผลแบบออฟไลน์แทน"],
      };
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

  const fetchImpl = options.fetchImpl || globalThis.fetch;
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
          { role: "system", content: SHARED_REASONING_ASSISTANT_PROMPT },
          { role: "user", content: piiGate.maskedText },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`บริการเสนอเหตุผล AI ตอบกลับ HTTP ${res.status}`);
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
      suggestions?: Array<{
        title?: string;
        text?: string;
        factRefs?: Array<{ sourceId?: string; quote?: string }>;
        lawRefs?: string[];
        answersArgument?: string;
        counterpoints?: string[];
        gapsToVerify?: string[];
      }>;
    };

    const excerptsById = new Map(excerpts.map((e) => [e.sourceId, e]));
    const statutesByKey = new Map(statutes.map((s) => [s.citationKey, s]));

    const accepted: GroundedReasoningSuggestion[] = [];
    const rejected: RejectedReasoningSuggestion[] = [];

    for (const [idx, item] of (parsed.suggestions || []).entries()) {
      const restored = {
        ...item,
        title: item.title ? restorePseudonyms(item.title, piiGate.mapping) : undefined,
        text: item.text ? restorePseudonyms(item.text, piiGate.mapping) : undefined,
        answersArgument: item.answersArgument
          ? restorePseudonyms(item.answersArgument, piiGate.mapping)
          : undefined,
        factRefs: (item.factRefs || []).map((fr) => ({
          sourceId: fr.sourceId,
          quote: fr.quote ? restorePseudonyms(fr.quote, piiGate.mapping) : undefined,
        })),
        counterpoints: (item.counterpoints || []).map((cp) => restorePseudonyms(cp, piiGate.mapping)),
        gapsToVerify: (item.gapsToVerify || []).map((gp) => restorePseudonyms(gp, piiGate.mapping)),
      };

      const check = validateReasoningSuggestion(restored, {
        excerptsById,
        approvedStatutesByKey: statutesByKey,
        origin: requestedMode,
        index: idx,
      });
      if (check.accepted) accepted.push(check.accepted);
      else if (check.rejected) rejected.push(check.rejected);
    }

    if (rejected.length > 0) {
      notices.push(
        `ด่านตรวจหลักฐานตัดข้อเสนอที่ไม่ตรงเอกสารหรืออ้างตัวบทนอกคลังออก ${toThaiDigits(String(rejected.length))} ข้อ`,
      );
    }

    if (accepted.length === 0) {
      const offline = buildOfflineGroundedSuggestions({
        caseData,
        direction: committeeDir.direction,
        stage,
        excerpts,
        statutes,
      });
      return {
        direction: committeeDir.direction,
        decidedBy: committeeDir.decidedBy,
        decidedAt: committeeDir.decidedAt,
        modeUsed: "rule_free",
        aiCallStatus: "rejected_by_guard",
        suggestions: offline,
        rejectedSuggestions: rejected,
        notices: [
          ...notices,
          "ไม่มีข้อเสนอจาก AI ที่ผ่านเกณฑ์อ้างอิงหลักฐานและตัวบท จึงแสดงข้อเสนอฐานออฟไลน์แทน",
        ],
      };
    }

    return {
      direction: committeeDir.direction,
      decidedBy: committeeDir.decidedBy,
      decidedAt: committeeDir.decidedAt,
      modeUsed: requestedMode,
      aiCallStatus: "applied",
      suggestions: accepted,
      rejectedSuggestions: rejected,
      notices,
    };
  } catch (err) {
    const offline = buildOfflineGroundedSuggestions({
      caseData,
      direction: committeeDir.direction,
      stage,
      excerpts,
      statutes,
    });
    return {
      direction: committeeDir.direction,
      decidedBy: committeeDir.decidedBy,
      decidedAt: committeeDir.decidedAt,
      modeUsed: "rule_free",
      aiCallStatus: "failed",
      suggestions: offline,
      rejectedSuggestions: [],
      notices: [
        `${err instanceof Error ? err.message : "เรียกบริการเสนอเหตุผลไม่สำเร็จ"} — แสดงข้อเสนอฐานออฟไลน์แทน`,
      ],
    };
  } finally {
    clearTimeout(timer);
  }
}
