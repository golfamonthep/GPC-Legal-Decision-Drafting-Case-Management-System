import { normalizeThaiText, parseThaiDateToIso, toArabicDigits, toThaiDigits } from "./proofreader";
import type { IntakeCase, IntakeDocument } from "./types";

export type DateCandidateKind =
  | "order_date"
  | "known_date"
  | "letter_date"
  | "filing_date"
  | "received_date";

export interface DateEvidenceCandidate {
  kind: DateCandidateKind;
  rawDateText: string;
  dateThai: string;
  iso: string;
  /** For ข้อ ๑๕ (๓) registered mail: effective deemed-known date (+7 or +15 days) */
  effectiveIso: string;
  effectiveDateThai: string;
  deemedOffsetDays?: number;
  clauseRef: string;
  docId: string;
  docLabel: string;
  pageNo: number | null;
  excerpt: string;
}

export type TimelinessStatus =
  | "pass"
  | "fail_late"
  | "fail_scope"
  | "needs_dates"
  | "conflict"
  | "needs_holiday_check";

export interface TimelinessEvaluation {
  status: TimelinessStatus;
  knownDateText: string;
  knownIso: string;
  filingDateText: string;
  filingIso: string;
  /** Exact raw calendar difference in days (filing - effectiveKnown); null when dates missing or conflicting */
  dayDelta: number | null;
  /** Last calendar day (known + 30 days) before ข้อ ๓๓ weekend/holiday shift */
  rawDeadlineIso: string | null;
  /** Adjusted deadline after ข้อ ๓๓ weekend/holiday shift */
  adjustedDeadlineIso: string | null;
  extendedByClause33: boolean;
  extensionReason?: string;
  knownEvidence: DateEvidenceCandidate | null;
  filingEvidence: DateEvidenceCandidate | null;
  candidates: DateEvidenceCandidate[];
  reviewNotes: string[];
  applicableClauses: string[];
}

export interface TimelinessOptions {
  /** Extra official holidays (YYYY-MM-DD) announced by Cabinet resolution */
  extraHolidays?: string[];
  /** Set true when reviewer explicitly confirmed the holiday calendar for that year */
  holidaysVerified?: boolean;
}

/**
 * Standard Thai official public holidays (พ.ศ. ๒๕๖๗–๒๕๗๐ / CE 2024–2027) for ข้อ ๓๓ calculation.
 * NOTE: Special Cabinet-announced bridge holidays may not be listed; reviewers must still verify
 * official announcements whenever a deadline falls near a public holiday window.
 */
export const THAI_OFFICIAL_HOLIDAYS: Record<number, Set<string>> = {
  2024: new Set([
    "2024-01-01", "2024-02-24", "2024-02-26", "2024-04-06", "2024-04-08",
    "2024-04-13", "2024-04-14", "2024-04-15", "2024-04-16", "2024-05-04",
    "2024-05-06", "2024-05-22", "2024-06-03", "2024-07-20", "2024-07-21",
    "2024-07-22", "2024-07-28", "2024-07-29", "2024-08-12", "2024-10-13",
    "2024-10-14", "2024-10-23", "2024-12-05", "2024-12-10", "2024-12-31",
  ]),
  2025: new Set([
    "2025-01-01", "2025-02-12", "2025-04-06", "2025-04-07", "2025-04-13",
    "2025-04-14", "2025-04-15", "2025-05-04", "2025-05-05", "2025-05-11",
    "2025-05-12", "2025-06-03", "2025-07-10", "2025-07-11", "2025-07-28",
    "2025-08-12", "2025-10-13", "2025-10-23", "2025-12-05", "2025-12-10",
    "2025-12-31",
  ]),
  2026: new Set([
    "2026-01-01", "2026-03-03", "2026-04-06", "2026-04-13", "2026-04-14",
    "2026-04-15", "2026-05-04", "2026-05-31", "2026-06-01", "2026-06-03",
    "2026-07-28", "2026-07-29", "2026-07-30", "2026-08-12", "2026-10-13",
    "2026-10-23", "2026-12-05", "2026-12-07", "2026-12-10", "2026-12-31",
  ]),
  2027: new Set([
    "2027-01-01", "2027-02-21", "2027-02-22", "2027-04-06", "2027-04-13",
    "2027-04-14", "2027-04-15", "2027-05-04", "2027-05-20", "2027-06-03",
    "2027-07-18", "2027-07-19", "2027-07-20", "2027-07-28", "2027-08-12",
    "2027-10-13", "2027-10-23", "2027-10-25", "2027-12-05", "2027-12-06",
    "2027-12-10", "2027-12-31",
  ]),
};

const THAI_MONTH_NAMES = [
  "",
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

const DATE_CAPTURE =
  "([๐-๙0-9]{1,2}\\s+(?:มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|ม\\.ค\\.|ก\\.พ\\.|มี\\.ค\\.|เม\\.ย\\.|พ\\.ค\\.|มิ\\.ย\\.|ก\\.ค\\.|ส\\.ค\\.|ก\\.ย\\.|ต\\.ค\\.|พ\\.ย\\.|ธ\\.ค\\.)\\s+(?:พ\\.ศ\\.\\s*)?[๐-๙0-9]{2,4})";

const ORDER_DATE_RE = new RegExp(
  `(?:คำสั่ง\\s*(?:ตร\\.|สำนักงานตำรวจแห่งชาติ|บช\\.|ภ\\.|บชน\\.|กองบัญชาการ|ตำรวจภูธร)?[^\\n]{0,45}ลงวันที่)\\s*${DATE_CAPTURE}`,
  "g",
);

const KNOWN_MAIL_RE = new RegExp(
  `(?:ส่งสำเนาคำสั่ง(?:ทาง)?ไปรษณีย์ลงทะเบียนตอบรับ|แจ้งคำสั่ง(?:ทาง)?ไปรษณีย์ลงทะเบียนตอบรับ)[^\\n]{0,45}(?:เมื่อวันที่|วันที่|ลงวันที่)?\\s*${DATE_CAPTURE}`,
  "g",
);

const KNOWN_DIRECT_RE = new RegExp(
  `(?:ลงลายมือชื่อรับทราบคำสั่ง|รับทราบคำสั่ง|ทราบคำสั่ง|ทราบผลการพิจารณา|ทราบเหตุแห่งการร้องทุกข์|ทราบเรื่องอันเป็นเหตุให้ร้องทุกข์|แจ้งคำสั่งให้ทราบ)[^\\n]{0,30}?(?:เมื่อวันที่|วันที่)?\\s*${DATE_CAPTURE}`,
  "g",
);

const FILING_POSTMARK_RE = new RegExp(
  `(?:ไปรษณีย์ต้นทางประทับตรารับ|ประทับตราไปรษณีย์ต้นทาง|ส่งคำร้องทุกข์ทางไปรษณีย์ลงทะเบียน|ส่งทางไปรษณีย์ลงทะเบียน)[^\\n]{0,35}?(?:เมื่อวันที่|วันที่)?\\s*${DATE_CAPTURE}`,
  "g",
);

const FILING_DIRECT_RE = new RegExp(
  `(?:ได้ยื่นคำร้องทุกข์|ยื่นคำร้องทุกข์|ยื่นหนังสือร้องทุกข์|เจ้าพนักงานผู้รับคำร้องทุกข์รับไว้|ลงรับคำร้องทุกข์)[^\\n]{0,40}?(?:เมื่อวันที่|วันที่)?\\s*${DATE_CAPTURE}`,
  "g",
);

const RECEIVED_STAMP_RE = new RegExp(
  `(?:สำนักงาน\\s*ก\\.พ\\.ค\\.ตร\\.\\s*(?:ลง)?รับ|รับคำร้องทุกข์ไว้|เลขรับที่[^\\n]{0,25}วันที่)\\s*(?:เมื่อวันที่|วันที่)?\\s*${DATE_CAPTURE}`,
  "g",
);

export function addDaysIso(iso: string, days: number): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return iso;
  const next = new Date(ms + days * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysBetweenIso(startIso: string, endIso: string): number | null {
  const tStart = Date.parse(`${startIso}T00:00:00Z`);
  const tEnd = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd)) return null;
  return Math.round((tEnd - tStart) / 86_400_000);
}

export function formatIsoToThaiDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return toThaiDigits(iso);
  const yearBe = Number(m[1]) + 543;
  const monthIdx = Number(m[2]);
  const day = Number(m[3]);
  const monthName = THAI_MONTH_NAMES[monthIdx] || m[2];
  return toThaiDigits(`${day} ${monthName} ${yearBe}`);
}

export function isOfficialHolidayOrWeekend(
  iso: string,
  extraHolidays?: Set<string>,
): { nonWorking: boolean; reason?: string; yearKnown: boolean } {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return { nonWorking: false, yearKnown: false };
  const dt = new Date(ms);
  const dow = dt.getUTCDay();
  const year = dt.getUTCFullYear();
  const yearTable = THAI_OFFICIAL_HOLIDAYS[year];
  const yearKnown = Boolean(yearTable);

  if (dow === 0) return { nonWorking: true, reason: "วันอาทิตย์", yearKnown };
  if (dow === 6) return { nonWorking: true, reason: "วันเสาร์", yearKnown };
  if (extraHolidays?.has(iso)) {
    return { nonWorking: true, reason: "วันหยุดราชการเพิ่มเติม", yearKnown: true };
  }
  if (yearTable?.has(iso)) {
    return { nonWorking: true, reason: "วันหยุดราชการ", yearKnown };
  }
  return { nonWorking: false, yearKnown };
}

/**
 * Computes the 30-day statutory deadline under กฎ ก.พ.ค.ตร. พ.ศ. ๒๕๖๗ ข้อ ๓๓:
 * - Start: day after `effectiveKnownIso` is day 1 (so 30th day = known + 30 calendar days).
 * - End: if the 30th day falls on a weekend or official public holiday, shift to the next working day.
 */
export function computeClause33Deadline(
  effectiveKnownIso: string,
  options?: TimelinessOptions,
): {
  rawDeadlineIso: string;
  adjustedDeadlineIso: string;
  extended: boolean;
  reasons: string[];
  yearKnown: boolean;
} {
  const rawDeadlineIso = addDaysIso(effectiveKnownIso, 30);
  const extraSet = options?.extraHolidays?.length ? new Set(options.extraHolidays) : undefined;
  let current = rawDeadlineIso;
  const reasons: string[] = [];
  let yearKnown = true;

  for (let guard = 0; guard < 14; guard += 1) {
    const check = isOfficialHolidayOrWeekend(current, extraSet);
    if (!check.yearKnown) yearKnown = false;
    if (!check.nonWorking) break;
    reasons.push(`${formatIsoToThaiDate(current)} (${check.reason})`);
    current = addDaysIso(current, 1);
  }

  return {
    rawDeadlineIso,
    adjustedDeadlineIso: current,
    extended: current !== rawDeadlineIso,
    reasons,
    yearKnown,
  };
}

function getDocText(doc: IntakeDocument): string {
  return normalizeThaiText(doc.editedText ?? doc.cleanedText ?? doc.rawText ?? "");
}

function makeExcerpt(text: string, index: number, matchLen: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + matchLen + 45);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function findPageForSnippet(doc: IntakeDocument, dateRaw: string): number | null {
  const norm = toArabicDigits(dateRaw).trim();
  for (const page of doc.pages || []) {
    if (toArabicDigits(page.text || "").includes(norm)) {
      return page.pageNo;
    }
  }
  return doc.pages?.length === 1 ? doc.pages[0].pageNo : null;
}

/**
 * Extracts typed date candidates ONLY from case documents (never from customGuidance / draft instructions).
 * Strictly separates order_date, letter_date (docDateText), known_date (ข้อ ๑๕), filing_date (ข้อ ๑๐), and received_date.
 */
export function extractDateCandidates(caseData: IntakeCase): DateEvidenceCandidate[] {
  const candidates: DateEvidenceCandidate[] = [];
  const seen = new Set<string>();

  const addCandidate = (c: DateEvidenceCandidate) => {
    const key = `${c.kind}:${c.iso}:${c.effectiveIso}:${c.docId}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(c);
  };

  for (const doc of caseData.documents || []) {
    const docLabel = doc.originalFilename || doc.slotType || doc.id;
    const text = getDocText(doc);

    // 1. Document header date (`docDateText`) is ALWAYS `letter_date`, NEVER proof of filing!
    const letterRaw = (doc.docDateText || "").trim();
    const letterIso = (doc.docDateSort || "").trim() || parseThaiDateToIso(letterRaw);
    if (letterIso) {
      addCandidate({
        kind: "letter_date",
        rawDateText: letterRaw || letterIso,
        dateThai: letterRaw ? toThaiDigits(letterRaw) : formatIsoToThaiDate(letterIso),
        iso: letterIso,
        effectiveIso: letterIso,
        effectiveDateThai: letterRaw ? toThaiDigits(letterRaw) : formatIsoToThaiDate(letterIso),
        clauseRef: "วันที่ลงในหนังสือ (มิใช่วันยื่นตามข้อ ๑๐)",
        docId: doc.id,
        docLabel,
        pageNo: 1,
        excerpt: `วันที่ระบุบนหัวเอกสาร (${docLabel}): ${letterRaw || letterIso}`,
      });
    }

    if (!text) continue;

    // 2. Order issuance date (`คำสั่ง ตร. ที่ ... ลงวันที่ ...`) -> `order_date` (NOT proof of knowing!)
    ORDER_DATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ORDER_DATE_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      addCandidate({
        kind: "order_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso: iso,
        effectiveDateThai: toThaiDigits(m[1]),
        clauseRef: "วันลงคำสั่ง (มิใช่วันทราบคำสั่งตามข้อ ๑๕)",
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: makeExcerpt(text, m.index, m[0].length),
      });
    }

    // 3. Deemed-known date via registered mail with return receipt (ข้อ ๑๕ (๓): +7 domestic / +15 abroad)
    KNOWN_MAIL_RE.lastIndex = 0;
    while ((m = KNOWN_MAIL_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      const snippet = makeExcerpt(text, m.index, m[0].length);
      const isAbroad = snippet.includes("ต่างประเทศ");
      const offsetDays = isAbroad ? 15 : 7;
      const effectiveIso = addDaysIso(iso, offsetDays);
      addCandidate({
        kind: "known_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso,
        effectiveDateThai: formatIsoToThaiDate(effectiveIso),
        deemedOffsetDays: offsetDays,
        clauseRef: `ข้อ ๑๕ (๓) (ครบกำหนด ${toThaiDigits(String(offsetDays))} วันนับแต่วันส่งไปรษณีย์ลงทะเบียนตอบรับ)`,
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: snippet,
      });
    }

    // 4. Direct evidence of knowing the order/cause (ข้อ ๑๕ (๑), (๒), (๔), (๕))
    KNOWN_DIRECT_RE.lastIndex = 0;
    while ((m = KNOWN_DIRECT_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      const matchStr = m[0];
      const clauseRef = matchStr.includes("ลงลายมือชื่อรับทราบ")
        ? "ข้อ ๑๕ (๑)"
        : matchStr.includes("แจ้งคำสั่งให้ทราบ")
          ? "ข้อ ๑๕ (๒)"
          : "ข้อ ๑๕";
      addCandidate({
        kind: "known_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso: iso,
        effectiveDateThai: toThaiDigits(m[1]),
        clauseRef,
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: makeExcerpt(text, m.index, m[0].length),
      });
    }

    // 5. Filing date via registered mail postmark at origin (ข้อ ๑๐)
    FILING_POSTMARK_RE.lastIndex = 0;
    while ((m = FILING_POSTMARK_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      addCandidate({
        kind: "filing_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso: iso,
        effectiveDateThai: toThaiDigits(m[1]),
        clauseRef: "ข้อ ๑๐ (วันที่ไปรษณีย์ต้นทางประทับตรารับ)",
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: makeExcerpt(text, m.index, m[0].length),
      });
    }

    // 6. Direct filing date (ข้อ ๑๐)
    FILING_DIRECT_RE.lastIndex = 0;
    while ((m = FILING_DIRECT_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      addCandidate({
        kind: "filing_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso: iso,
        effectiveDateThai: toThaiDigits(m[1]),
        clauseRef: "ข้อ ๑๐ (วันยื่นคำร้องทุกข์)",
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: makeExcerpt(text, m.index, m[0].length),
      });
    }

    // 7. Agency receipt stamp date
    RECEIVED_STAMP_RE.lastIndex = 0;
    while ((m = RECEIVED_STAMP_RE.exec(text)) !== null) {
      const iso = parseThaiDateToIso(m[1]);
      if (!iso) continue;
      addCandidate({
        kind: "received_date",
        rawDateText: m[1],
        dateThai: toThaiDigits(m[1]),
        iso,
        effectiveIso: iso,
        effectiveDateThai: toThaiDigits(m[1]),
        clauseRef: "วันลงรับเอกสาร (ตรวจเทียบวันยื่น/ตราไปรษณีย์ตามข้อ ๑๐)",
        docId: doc.id,
        docLabel,
        pageNo: findPageForSnippet(doc, m[1]),
        excerpt: makeExcerpt(text, m.index, m[0].length),
      });
    }
  }

  return candidates;
}

/**
 * Evaluates 30-day statutory timeliness strictly from documentary evidence per
 * กฎ ก.พ.ค.ตร. ว่าด้วยการร้องทุกข์ฯ พ.ศ. ๒๕๖๗ ข้อ ๘ วรรคสอง, ข้อ ๑๐, ข้อ ๑๕, ข้อ ๓๓ และข้อ ๔๘ (๔).
 * Never fabricates timeliness conclusions when evidence is missing, ambiguous, or unverified.
 */
export function evaluateGrievanceTimeliness(
  caseData: IntakeCase,
  options?: TimelinessOptions,
): TimelinessEvaluation {
  const candidates = extractDateCandidates(caseData);
  const knownCandidates = candidates.filter((c) => c.kind === "known_date");
  const filingCandidates = candidates.filter((c) => c.kind === "filing_date");
  const receivedCandidates = candidates.filter((c) => c.kind === "received_date");
  const orderCandidates = candidates.filter((c) => c.kind === "order_date");
  const letterCandidates = candidates.filter((c) => c.kind === "letter_date");

  const effectiveFilingPool = filingCandidates.length > 0 ? filingCandidates : receivedCandidates;
  const distinctKnownIsos = Array.from(new Set(knownCandidates.map((c) => c.effectiveIso)));
  const distinctFilingIsos = Array.from(new Set(effectiveFilingPool.map((c) => c.effectiveIso)));

  const reviewNotes: string[] = [];
  const applicableClauses = ["ข้อ ๘ วรรคสอง", "ข้อ ๑๐", "ข้อ ๑๕", "ข้อ ๓๓", "ข้อ ๔๘ (๔)"];

  // Missing required evidence
  if (distinctKnownIsos.length === 0 || distinctFilingIsos.length === 0) {
    if (distinctKnownIsos.length === 0) {
      if (orderCandidates.length > 0) {
        reviewNotes.push(
          `พบเพียงวันลงคำสั่ง (${orderCandidates.map((c) => `${c.dateThai} จาก ${c.docLabel}`).join(", ")}) แต่ยังไม่พบหลักฐานวันทราบหรือถือว่าทราบคำสั่งตามข้อ ๑๕`,
        );
      } else {
        reviewNotes.push("ยังไม่พบหลักฐานวันทราบหรือถือว่าทราบคำสั่งแต่งตั้งตามข้อ ๑๕ ในเอกสารสำนวน");
      }
    }
    if (distinctFilingIsos.length === 0) {
      if (letterCandidates.length > 0) {
        reviewNotes.push(
          `พบเพียงวันลงหนังสือคำร้องทุกข์ (${letterCandidates.map((c) => `${c.dateThai} จาก ${c.docLabel}`).join(", ")}) ซึ่งมิใช่หลักฐานวันยื่นต่อเจ้าพนักงานหรือตราไปรษณีย์ต้นทางตามข้อ ๑๐`,
        );
      } else {
        reviewNotes.push("ยังไม่พบหลักฐานวันยื่นคำร้องทุกข์ต่อเจ้าพนักงานหรือวันประทับตราไปรษณีย์ต้นทางตามข้อ ๑๐");
      }
    }

    const onlyKnown = distinctKnownIsos.length === 1 ? knownCandidates[0] : null;
    const onlyFiling = distinctFilingIsos.length === 1 ? effectiveFilingPool[0] : null;

    return {
      status: "needs_dates",
      knownDateText: onlyKnown ? onlyKnown.effectiveDateThai : "",
      knownIso: onlyKnown ? onlyKnown.effectiveIso : "",
      filingDateText: onlyFiling ? onlyFiling.effectiveDateThai : "",
      filingIso: onlyFiling ? onlyFiling.effectiveIso : "",
      dayDelta: null,
      rawDeadlineIso: null,
      adjustedDeadlineIso: null,
      extendedByClause33: false,
      knownEvidence: onlyKnown,
      filingEvidence: onlyFiling,
      candidates,
      reviewNotes,
      applicableClauses,
    };
  }

  // Conflicting candidates for the same evidentiary role
  if (distinctKnownIsos.length > 1 || distinctFilingIsos.length > 1) {
    if (distinctKnownIsos.length > 1) {
      reviewNotes.push(
        `พบวันทราบคำสั่งหลายวันไม่ตรงกัน: ${knownCandidates
          .map((c) => `${c.effectiveDateThai} (${c.docLabel}${c.pageNo ? ` น.${toThaiDigits(String(c.pageNo))}` : ""})`)
          .join(" เทียบกับ ")} — กรุณาตรวจสอบหลักฐานต้นฉบับตามข้อ ๑๕`,
      );
    }
    if (distinctFilingIsos.length > 1) {
      reviewNotes.push(
        `พบวันยื่นคำร้องทุกข์หลายวันไม่ตรงกัน: ${effectiveFilingPool
          .map((c) => `${c.effectiveDateThai} (${c.docLabel}${c.pageNo ? ` น.${toThaiDigits(String(c.pageNo))}` : ""})`)
          .join(" เทียบกับ ")} — กรุณาตรวจสอบใบรับคำร้อง/ซองไปรษณีย์ต้นทางตามข้อ ๑๐`,
      );
    }
    return {
      status: "conflict",
      knownDateText: knownCandidates[0].effectiveDateThai,
      knownIso: knownCandidates[0].effectiveIso,
      filingDateText: effectiveFilingPool[0].effectiveDateThai,
      filingIso: effectiveFilingPool[0].effectiveIso,
      dayDelta: null,
      rawDeadlineIso: null,
      adjustedDeadlineIso: null,
      extendedByClause33: false,
      knownEvidence: null,
      filingEvidence: null,
      candidates,
      reviewNotes,
      applicableClauses,
    };
  }

  const knownEv = knownCandidates[0];
  const filingEv = effectiveFilingPool[0];
  const rawDelta = daysBetweenIso(knownEv.effectiveIso, filingEv.effectiveIso);

  // Flag when letter_date on complaint differs from stated filing_date
  for (const lc of letterCandidates) {
    if (lc.docId === filingEv.docId && lc.iso !== filingEv.effectiveIso) {
      reviewNotes.push(
        `วันที่ลงในหนังสือ (${lc.dateThai}) แตกต่างจากวันยื่นคำร้องทุกข์ที่ระบุในเนื้อเอกสาร (${filingEv.effectiveDateThai}) — กรุณาตรวจใบรับคำร้องทุกข์หรือตราไปรษณีย์ต้นทางตามข้อ ๑๐ ประกอบ`,
      );
    }
  }
  if (filingEv.kind === "received_date") {
    reviewNotes.push(
      `ใช้วันลงรับเอกสาร (${filingEv.effectiveDateThai}) ในการคำนวณเบื้องต้น กรุณาตรวจสอบว่ามีการส่งทางไปรษณีย์ลงทะเบียนที่มีวันประทับตราต้นทางก่อนหน้าตามข้อ ๑๐ หรือไม่`,
    );
  }
  if (knownEv.deemedOffsetDays) {
    reviewNotes.push(
      `คำนวณวันถือว่าทราบตามข้อ ๑๕ (๓) โดยนับเพิ่ม ${toThaiDigits(String(knownEv.deemedOffsetDays))} วันจากวันส่ง (${knownEv.dateThai} → ${knownEv.effectiveDateThai}) กรุณาตรวจใบตอบรับไปรษณีย์และข้อพิสูจน์การรับจริง`,
    );
  }

  if (rawDelta === null || rawDelta < 0) {
    reviewNotes.push(
      `วันยื่นคำร้องทุกข์ (${filingEv.effectiveDateThai}) อยู่ก่อนวันทราบคำสั่ง (${knownEv.effectiveDateThai}) — ข้อมูลวันที่ขัดแย้งกัน กรุณาตรวจสอบต้นฉบับ`,
    );
    return {
      status: "conflict",
      knownDateText: knownEv.effectiveDateThai,
      knownIso: knownEv.effectiveIso,
      filingDateText: filingEv.effectiveDateThai,
      filingIso: filingEv.effectiveIso,
      dayDelta: rawDelta,
      rawDeadlineIso: null,
      adjustedDeadlineIso: null,
      extendedByClause33: false,
      knownEvidence: knownEv,
      filingEvidence: filingEv,
      candidates,
      reviewNotes,
      applicableClauses,
    };
  }

  const deadline = computeClause33Deadline(knownEv.effectiveIso, options);
  const extensionReason = deadline.extended
    ? `วันครบกำหนดเดิมตรงกับ ${deadline.reasons.join(", ")} จึงเลื่อนวันสุดท้ายเป็น ${formatIsoToThaiDate(deadline.adjustedDeadlineIso)} ตามข้อ ๓๓`
    : undefined;

  if (deadline.extended && extensionReason) {
    reviewNotes.push(extensionReason);
  }

  // Within deadline (including Clause 33 weekend/holiday shift)
  if (filingEv.effectiveIso <= deadline.adjustedDeadlineIso) {
    return {
      status: "pass",
      knownDateText: knownEv.effectiveDateThai,
      knownIso: knownEv.effectiveIso,
      filingDateText: filingEv.effectiveDateThai,
      filingIso: filingEv.effectiveIso,
      dayDelta: rawDelta,
      rawDeadlineIso: deadline.rawDeadlineIso,
      adjustedDeadlineIso: deadline.adjustedDeadlineIso,
      extendedByClause33: deadline.extended,
      extensionReason,
      knownEvidence: knownEv,
      filingEvidence: filingEv,
      candidates,
      reviewNotes,
      applicableClauses,
    };
  }

  // Past adjusted deadline: check if within special-holiday / unverified-year risk band
  const daysPastAdjusted = daysBetweenIso(deadline.adjustedDeadlineIso, filingEv.effectiveIso) ?? 99;
  if (!options?.holidaysVerified && (!deadline.yearKnown || daysPastAdjusted <= 7)) {
    reviewNotes.push(
      `ระยะห่าง ${toThaiDigits(String(rawDelta))} วัน (พ้นวันครบกำหนด ${formatIsoToThaiDate(deadline.adjustedDeadlineIso)} มา ${toThaiDigits(String(daysPastAdjusted))} วัน) — ยังไม่ได้ยืนยันวันหยุดราชการพิเศษตามมติ ครม. และหลักฐานการยื่นต้นฉบับตามข้อ ๑๐/ข้อ ๓๓ จึงยังไม่สรุปว่าพ้นกำหนดโดยอัตโนมัติ`,
    );
    return {
      status: "needs_holiday_check",
      knownDateText: knownEv.effectiveDateThai,
      knownIso: knownEv.effectiveIso,
      filingDateText: filingEv.effectiveDateThai,
      filingIso: filingEv.effectiveIso,
      dayDelta: rawDelta,
      rawDeadlineIso: deadline.rawDeadlineIso,
      adjustedDeadlineIso: deadline.adjustedDeadlineIso,
      extendedByClause33: deadline.extended,
      extensionReason,
      knownEvidence: knownEv,
      filingEvidence: filingEv,
      candidates,
      reviewNotes,
      applicableClauses,
    };
  }

  reviewNotes.push(
    `ตามวันที่ในเอกสารที่ปรากฏ ระยะห่าง ${toThaiDigits(String(rawDelta))} วัน (พ้นวันครบกำหนด ${formatIsoToThaiDate(deadline.adjustedDeadlineIso)}) — กรุณาตรวจใบรับคำร้อง/ซองไปรษณีย์ลงทะเบียนต้นฉบับตามข้อ ๑๐ และข้อเท็จจริงเกี่ยวกับวันทราบคำสั่งตามข้อ ๑๕ ก่อนมีมติไม่รับตามข้อ ๔๘ (๔)`,
  );
  return {
    status: "fail_late",
    knownDateText: knownEv.effectiveDateThai,
    knownIso: knownEv.effectiveIso,
    filingDateText: filingEv.effectiveDateThai,
    filingIso: filingEv.effectiveIso,
    dayDelta: rawDelta,
    rawDeadlineIso: deadline.rawDeadlineIso,
    adjustedDeadlineIso: deadline.adjustedDeadlineIso,
    extendedByClause33: deadline.extended,
    extensionReason,
    knownEvidence: knownEv,
    filingEvidence: filingEv,
    candidates,
    reviewNotes,
    applicableClauses,
  };
}
