import type {
  CrossDocDiscrepancy,
  IntakePageRecord,
  NumericAuditItem,
  NumericCategory,
  OcrLineEntry,
  ProofreadIssue,
} from "./types";

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
const ARABIC_DIGITS = "0123456789";

export const THAI_MONTHS: Record<string, number> = {
  มกราคม: 1, "ม.ค.": 1, มค: 1,
  กุมภาพันธ์: 2, "ก.พ.": 2, กพ: 2,
  มีนาคม: 3, "มี.ค.": 3, มีค: 3,
  เมษายน: 4, "เม.ย.": 4, เมย: 4,
  พฤษภาคม: 5, "พ.ค.": 5, พค: 5,
  มิถุนายน: 6, "มิ.ย.": 6, มิย: 6,
  กรกฎาคม: 7, "ก.ค.": 7, กค: 7,
  สิงหาคม: 8, "ส.ค.": 8, สค: 8,
  กันยายน: 9, "ก.ย.": 9, กย: 9,
  ตุลาคม: 10, "ต.ค.": 10, ตค: 10,
  พฤศจิกายน: 11, "พ.ย.": 11, พย: 11,
  ธันวาคม: 12, "ธ.ค.": 12, ธค: 12,
};

const DAYS_IN_MONTH: Record<number, number> = {
  1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30,
  7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
};

const MONTH_PATTERN = Object.keys(THAI_MONTHS)
  .sort((a, b) => b.length - a.length)
  .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");

export const LEGAL_TYPO_RULES: Array<[string, string, string]> = [
  ["ปรากฎ", "ปรากฏ", "สะกดผิดตามพจนานุกรม (ใช้ ฏ)"],
  ["กฏหมาย", "กฎหมาย", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["กฏระเบียบ", "กฎระเบียบ", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["กฏเกณฑ์", "กฎเกณฑ์", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["ปฎิบัติ", "ปฏิบัติ", "สะกดผิด (ใช้ ฏ ปฏัก)"],
  ["กฏ ก.ตร.", "กฎ ก.ตร.", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["กฏ ก.พ.ค.ตร.", "กฎ ก.พ.ค.ตร.", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["กฏกระทรวง", "กฎกระทรวง", "สะกดผิด (ใช้ ฎ ชฎา)"],
  ["อนุญาติ", "อนุญาต", "สะกดผิด (ไม่มีสระอิ)"],
  ["โอกาศ", "โอกาส", "สะกดผิด (ใช้ ส เสือ)"],
  ["สังเกตุ", "สังเกต", "สะกดผิด (ไม่มีสระอุ)"],
  ["ผูกพันธ์", "ผูกพัน", "สะกดผิด (ไม่มี ธ การันต์)"],
  ["กระทันหัน", "กะทันหัน", "สะกดผิด (ไม่มี ร)"],
  ["เซ็นต์", "เซ็น", "สะกดผิด (ลายเซ็น ไม่มี ต์)"],
  ["กรณีย์", "กรณี", "สะกดผิด"],
  ["สัมฤทธิผล", "สัมฤทธิ์ผล", "สะกดผิด"],
  ["คณะกรมการ", "คณะกรรมการ", "ตก ร เรือ (คำผิดที่พบบ่อยในร่าง)"],
  ["กรรรมการ", "กรรมการ", "ร เกิน (คำผิดที่พบบ่อยในร่าง)"],
  ["คำแก้คร้องทุกข์", "คำแก้คำร้องทุกข์", "ตกสระอำ (คำผิดที่พบบ่อยในร่าง)"],
  ["คร้องทุกข์", "คำร้องทุกข์", "ตกสระอำ"],
  ["ร้องทุกข ", "ร้องทุกข์ ", "ตกการันต์"],
  ["วาระประปี", "วาระประจำปี", "ตกคำว่า จำ (คำผิดที่พบบ่อยในร่าง)"],
  ["วาระประบี", "วาระประจำปี", "อ่าน OCR เพี้ยนจาก วาระประจำปี"],
  ["ข้าราชการนตำรวจ", "ข้าราชการตำรวจ", "น เกิน (คำผิดที่พบบ่อยในร่าง)"],
  ["ผู้เหมาะสมสม", "ผู้เหมาะสม", "คำซ้ำ สม"],
  ["วินิฉัย", "วินิจฉัย", "ตก จ จาน"],
  ["วิจิฉัย", "วินิจฉัย", "พิมพ์สลับอักษร"],
  ["พิเคราะห ", "พิเคราะห์ ", "ตกการันต์"],
  ["อุทรณ์", "อุทธรณ์", "ตก ธ ธง"],
  ["อุทธร ", "อุทธรณ์ ", "ตก ณ การันต์"],
  ["คำสัง ", "คำสั่ง ", "ตกไม้เอกในคำว่า คำสั่ง"],
  ["คำสั่งที ", "คำสั่งที่ ", "ตกไม้เอก"],
  ["คำสั่ง ที ", "คำสั่ง ที่ ", "ตกไม้เอกในคำว่า ที่"],
  ["ลงวันที ", "ลงวันที่ ", "ตกไม้เอกในคำว่า ลงวันที่"],
  ["วันที ", "วันที่ ", "ตกไม้เอกในคำว่า วันที่"],
  ["เนือหา", "เนื้อหา", "ตกไม้โทในคำว่า เนื้อหา"],
  ["อ้างอิ้ง", "อ้างอิง", "ไม้โทเกิน"],
  ["ความเป้นธรรม", "ความเป็นธรรม", "ไม้โทแทนไม้ไต่คู้"],
  ["เป็นทธรรม", "เป็นธรรม", "ท เกิน"],
  ["ไม่เป็นธรรรม", "ไม่เป็นธรรม", "ร เกิน"],
  ["ผู้กำกับกร", "ผู้กำกับการ", "ตกสระอา"],
  ["รองผู้บังคับกร", "รองผู้บังคับการ", "ตกสระอา"],
  ["มติ กตร.", "มติ ก.ตร.", "ตกจุดใน ก.ตร."],
  ["กพค.ตร.", "ก.พ.ค.ตร.", "ตกจุดใน ก.พ.ค.ตร."],
  ["ก.พ.ค.ตร ", "ก.พ.ค.ตร. ", "ตกจุดท้าย ก.พ.ค.ตร."],
];

export function toThaiDigits(text: string): string {
  return String(text || "").replace(/[0-9]/g, (d) => THAI_DIGITS[Number(d)] || d);
}

export function toArabicDigits(text: string): string {
  return String(text || "").replace(/[๐-๙]/g, (d) => {
    const idx = THAI_DIGITS.indexOf(d);
    return idx >= 0 ? ARABIC_DIGITS[idx] : d;
  });
}

export function parsePageSelection(
  spec: string,
  totalPages: number,
): { pages: number[]; error?: string } {
  const safeTotal = Math.max(1, Math.floor(totalPages || 1));
  const cleaned = toArabicDigits(spec || "").trim();
  if (!cleaned) {
    return { pages: Array.from({ length: safeTotal }, (_, i) => i + 1) };
  }
  const picked = new Set<number>();
  const tokens = cleaned
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const tok of tokens) {
    const rangeMatch = tok.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (a < 1 || b < 1 || a > safeTotal || b > safeTotal || a > b) {
        return {
          pages: [],
          error: `ช่วงหน้า "${tok}" ไม่ถูกต้อง (ไฟล์นี้มี ๑–${toThaiDigits(String(safeTotal))} หน้า)`,
        };
      }
      for (let p = a; p <= b; p += 1) picked.add(p);
      continue;
    }
    if (/^\d+$/.test(tok)) {
      const p = Number(tok);
      if (p < 1 || p > safeTotal) {
        return {
          pages: [],
          error: `ไม่มีหน้า ${toThaiDigits(String(p))} (ไฟล์นี้มี ๑–${toThaiDigits(String(safeTotal))} หน้า)`,
        };
      }
      picked.add(p);
      continue;
    }
    return {
      pages: [],
      error: `รูปแบบเลขหน้า "${tok}" ไม่ถูกต้อง (ตัวอย่าง: 1-5, 8, 12)`,
    };
  }
  const sorted = Array.from(picked).sort((a, b) => a - b);
  if (!sorted.length) {
    return { pages: [], error: "กรุณาระบุเลขหน้าอย่างน้อย ๑ หน้า" };
  }
  return { pages: sorted };
}

export function normalizeSaraAm(text: string): string {
  if (!text) return "";
  return text
    .replace(/\u0e4d([\u0e48-\u0e4b])\u0e32/g, "$1\u0e33")
    .replace(/\u0e4d\u0e32/g, "\u0e33");
}

export function normalizeThaiText(text: string): string {
  if (!text) return "";
  const base = normalizeSaraAm(
    text
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/[\ufeff\u200b\u200c\u200d]/g, ""),
  );
  // Collapse consecutive duplicate Thai tone/above-vowel marks
  const dedupMarks = base.replace(/([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e])\1+/g, "$1");
  return dedupMarks
    .split("\n")
    .map((ln) => ln.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isCleanThaiTextLayer(text: string): boolean {
  const s = (text || "").trim();
  if (s.length < 40) return false;
  const thaiCount = (s.match(/[\u0e00-\u0e7f]/g) || []).length;
  if (thaiCount < 25) return false;
  const nonSpace = s.replace(/\s+/g, "");
  if (!nonSpace) return false;
  const pua = (nonSpace.match(/[\uf700-\uf8ff]/g) || []).length;
  if (pua / nonSpace.length > 0.03) return false;
  const weird = (nonSpace.match(/[`~^|\\[\]{}<>@#$*_+=]/g) || []).length;
  if (weird / nonSpace.length > 0.04) return false;
  const valid = (nonSpace.match(/[\u0e00-\u0e7f0-9A-Za-z.,/()\-:"'%–—]/g) || []).length;
  return valid / nonSpace.length >= 0.85;
}

export function cleanDocumentBody(rawText: string, trimBoilerplate = true): string {
  const text = normalizeThaiText(rawText);
  if (!trimBoilerplate || !text) return text;

  const lines = text.split("\n");
  const filtered: string[] = [];
  const pageNumRe =
    /^(?:[-–—\s]*[\d๐-๙]{1,3}[-–—\s]*|หน้า\s*[\d๐-๙]+(?:\s*\/\s*[\d๐-๙]+)?|[\d๐-๙]+\s*\/\s*[\d๐-๙]+)$/;
  const memoHeaderRe =
    /^(?:บันทึกข้อความ|ลับ|ลับมาก|ด่วนที่สุด|ด่วนมาก|ด่วน|ที่\s*[\d๐-๙./-]+|ส่วนราชการ\s+.+|(?:ลง)?วันที่\s+[\d๐-๙]+\s+.+|เรื่อง\s+.+|เรียน\s+.+|อ้างถึง\s+.+|สิ่งที่ส่งมาด้วย.*)$/;
  const signoffRe =
    /^(?:จึงเรียนมาเพื่อโปรดพิจารณา.*|ขอแสดงความนับถือ.*|\(ลงชื่อ\).*|สำเนาถูกต้อง.*|รับรองสำเนาถูกต้อง.*)$/;

  let inTopHeader = true;
  let topSeen = 0;
  for (const line of lines) {
    const s = line.trim();
    if (!s) {
      filtered.push("");
      continue;
    }
    if (pageNumRe.test(s)) continue;
    if (inTopHeader && topSeen < 10 && memoHeaderRe.test(s)) {
      topSeen += 1;
      continue;
    }
    if (s.length > 25) inTopHeader = false;
    filtered.push(s);
  }

  while (filtered.length > 0 && !filtered[filtered.length - 1].trim()) {
    filtered.pop();
  }
  let tailCut = -1;
  for (let i = filtered.length - 1; i >= Math.max(0, filtered.length - 8); i -= 1) {
    if (signoffRe.test(filtered[i].trim())) {
      tailCut = i;
      break;
    }
  }
  const finalLines = tailCut > 0 ? filtered.slice(0, tailCut) : filtered;
  const result = finalLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return result || text;
}

export function parseThaiDateToIso(dateText: string): string {
  if (!dateText) return "";
  const ar = toArabicDigits(dateText);
  const re = new RegExp(`(\\d{1,2})\\s*(${MONTH_PATTERN})\\s*(?:พ\\.ศ\\.?\\s*)?(\\d{4})`);
  const m = ar.match(re);
  if (!m) return "";
  const day = Number(m[1]);
  const month = THAI_MONTHS[m[2]] || 0;
  const yearBe = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || yearBe < 2450 || yearBe > 2700) {
    return "";
  }
  const yearCe = yearBe - 543;
  return `${String(yearCe).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function extractDocMetadata(text: string): {
  docDateText: string;
  docDateSort: string;
  docNumber: string;
  subject: string;
  petitionerPosition: string;
} {
  const out = {
    docDateText: "",
    docDateSort: "",
    docNumber: "",
    subject: "",
    petitionerPosition: "",
  };
  if (!text) return out;
  const head = text.slice(0, 2500);

  const mNo = head.match(/ที่\s*(?:ตช\s*)?([0-9๐-๙]{4}(?:\.[0-9๐-๙]+)?\/[0-9๐-๙]+)/);
  if (mNo) out.docNumber = toThaiDigits(mNo[1]);

  const dtRe = new RegExp(
    `(?:ลงวันที่|วันที่)\\s*([0-9๐-๙]{1,2})\\s*(${MONTH_PATTERN})\\s*(?:พ\\.ศ\\.?\\s*)?([0-9๐-๙]{4})`,
  );
  const mDt = head.match(dtRe);
  if (mDt) {
    out.docDateText = `${toThaiDigits(mDt[1])} ${mDt[2]} ${toThaiDigits(mDt[3])}`;
    out.docDateSort = parseThaiDateToIso(out.docDateText);
  }

  const mSub = head.match(/(?:^|\n)เรื่อง\s+([^\n]{6,220})/);
  if (mSub) out.subject = mSub[1].trim();

  const mPos = head.match(/ดำรงตำแหน่ง\s+([^\n,]{4,140}?)(?:\s+(?:มีหนังสือ|ร้องทุกข์|สังกัด|ตั้งแต่|ขอ)|$)/);
  if (mPos) out.petitionerPosition = mPos[1].trim();

  return out;
}

export function proofreadText(text: string): {
  issues: ProofreadIssue[];
  summary: {
    total: number;
    charCount: number;
    typo: number;
    sara_am: number;
    orthography: number;
    ocr_noise: number;
    digits: number;
    duplicate: number;
  };
} {
  const issues: ProofreadIssue[] = [];
  if (!text) {
    return {
      issues,
      summary: {
        total: 0,
        charCount: 0,
        typo: 0,
        sara_am: 0,
        orthography: 0,
        ocr_noise: 0,
        digits: 0,
        duplicate: 0,
      },
    };
  }

  // 1. Decomposed sara-am
  const saraRe = /[^\s]{0,12}\u0e4d[\u0e48-\u0e4b]?\u0e32[^\s]{0,12}/g;
  for (const m of text.matchAll(saraRe)) {
    const idx = m.index ?? 0;
    const raw = m[0];
    issues.push({
      type: "sara_am",
      severity: "warning",
      found: raw,
      suggestion: normalizeSaraAm(raw),
      reason: "สระอำแยกส่วน (◌ํ + า) ทำให้จัดบรรทัดและค้นหาใน Word เพี้ยน",
      offset: idx,
      context: text.slice(Math.max(0, idx - 20), Math.min(text.length, idx + raw.length + 20)),
    });
  }

  // 1b. Deep Thai character-level orthography checks
  // (a) Tone mark placed BEFORE above/below vowel (e.g. ก้ี -> กี้)
  const toneBeforeVowelRe = /[\u0e01-\u0e2e]([\u0e48-\u0e4b])([\u0e31\u0e34-\u0e3a\u0e47])/g;
  for (const m of text.matchAll(toneBeforeVowelRe)) {
    const idx = m.index ?? 0;
    const raw = m[0];
    const fixed = raw[0] + m[2] + m[1];
    issues.push({
      type: "orthography",
      severity: "critical",
      found: raw,
      suggestion: fixed,
      reason: "ลำดับอักขระไทยผิด (วรรณยุกต์วางก่อนสระบน/สระล่าง)",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  // (b) Stacked duplicate tone/vowel combining marks (e.g. ตีี, ก่่)
  const stackedMarkRe = /[\u0e01-\u0e2e]?([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e])\1+/g;
  for (const m of text.matchAll(stackedMarkRe)) {
    const idx = m.index ?? 0;
    const raw = m[0];
    const fixed = raw.replace(/([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e])\1+/g, "$1");
    issues.push({
      type: "orthography",
      severity: "critical",
      found: raw,
      suggestion: fixed,
      reason: "สระหรือวรรณยุกต์ซ้อนติดกันเกิน ๑ ตัว",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  // (c) Orphaned leading combining vowel/tone mark (floating mark without base consonant)
  const floatingMarkRe = /(?:^|[\s([{"'])([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e][^\s]{0,10})/g;
  for (const m of text.matchAll(floatingMarkRe)) {
    const raw = m[1];
    const idx = (m.index ?? 0) + (m[0].length - raw.length);
    issues.push({
      type: "orthography",
      severity: "critical",
      found: raw,
      suggestion: raw.replace(/^[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]+/, ""),
      reason: "สระหรือวรรณยุกต์ลอยไม่มีพยัญชนะต้น (มักเกิดจาก OCR อ่านพยัญชนะตกหล่น)",
      offset: idx,
      context: text.slice(Math.max(0, idx - 16), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  // (d) Legacy Thai PUA font glyphs or invisible zero-width characters
  const puaRe = /[\uf700-\uf8ff\u200b\u200c\u200d]+/g;
  for (const m of Array.from(text.matchAll(puaRe)).slice(0, 20)) {
    const idx = m.index ?? 0;
    issues.push({
      type: "orthography",
      severity: "warning",
      found: m[0],
      suggestion: "(ล้างอักขระซ่อน/ฟอนต์เก่า)",
      reason: "พบอักขระซ่อนหรือรหัสฟอนต์เก่า (PUA) อาจทำให้จัดบรรทัดใน Word เพี้ยน",
      offset: idx,
      context: text.slice(Math.max(0, idx - 16), Math.min(text.length, idx + m[0].length + 16)),
    });
  }

  // 1c. Character-level OCR noise inside Thai words (embedded Latin/symbol/digit between Thai consonants)
  const embeddedNoiseRe = /[\u0e01-\u0e2e\u0e30-\u0e4e]{1,8}[A-Za-z|][\u0e01-\u0e2e\u0e30-\u0e4e]{1,8}/g;
  for (const m of Array.from(text.matchAll(embeddedNoiseRe)).slice(0, 40)) {
    const idx = m.index ?? 0;
    const raw = m[0];
    issues.push({
      type: "ocr_noise",
      severity: "critical",
      found: raw,
      suggestion: "ตรวจเทียบภาพต้นฉบับ",
      reason: "พบตัวอักษรภาษาอังกฤษหรือสัญลักษณ์แทรกกลางคำไทย (สงสัย OCR อ่านอักขระเพี้ยน)",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  const isolatedDigitNoiseRe =
    /((?:หมู่ที่|ครั้งที่|ข้อ|มาตรา|ลำดับที่|ฉบับที่|ชุดที่|หน้า)\s+[ไวอZlIOSB])(?=\s|$|[.,/)])/g;
  for (const m of text.matchAll(isolatedDigitNoiseRe)) {
    const idx = m.index ?? 0;
    const raw = m[1];
    issues.push({
      type: "ocr_noise",
      severity: "critical",
      found: raw,
      suggestion: "ตรวจเลขเทียบต้นฉบับ",
      reason: "สงสัย OCR อ่านตัวเลขเดี่ยวเพี้ยนเป็นตัวอักษร (เช่น ไ/ว/อ/O/Z)",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  // 2. Police / ก.พ.ค.ตร. typo dictionary
  const seenSpans = new Set<string>();
  for (const [wrong, right, reason] of LEGAL_TYPO_RULES) {
    let start = 0;
    while (true) {
      const idx = text.indexOf(wrong, start);
      if (idx === -1) break;
      const key = `${idx}:${idx + wrong.length}`;
      if (!seenSpans.has(key)) {
        seenSpans.add(key);
        issues.push({
          type: "typo",
          severity: "critical",
          found: wrong.trim(),
          suggestion: right.trim(),
          reason,
          offset: idx,
          context: text.slice(Math.max(0, idx - 22), Math.min(text.length, idx + wrong.length + 22)),
        });
      }
      start = idx + wrong.length;
    }
  }

  // 3. Consecutive duplicated Thai words
  const dupRe = /([\u0e00-\u0e7f]{2,15})\s+\1(?=\s|$|[.,)])/g;
  for (const m of text.matchAll(dupRe)) {
    const idx = m.index ?? 0;
    issues.push({
      type: "duplicate",
      severity: "warning",
      found: m[0],
      suggestion: m[1],
      reason: "พบคำซ้ำติดกัน",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + m[0].length + 18)),
    });
  }

  // 4. Standalone Arabic digits mixed in Thai official prose (report true total, cap list at 60)
  const arRe = /(?<![A-Za-z])[0-9]+(?:[./,-][0-9]+)*(?![A-Za-z])/g;
  const allArabicMatches = Array.from(text.matchAll(arRe));
  const totalArabic = allArabicMatches.length;
  for (const m of allArabicMatches.slice(0, 60)) {
    const idx = m.index ?? 0;
    const raw = m[0];
    issues.push({
      type: "digits",
      severity: "warning",
      found: raw,
      suggestion: toThaiDigits(raw),
      reason: "พบเลขอารบิกในเนื้อหาคำวินิจฉัย (ควรใช้เลขไทยทั้งฉบับ)",
      offset: idx,
      context: text.slice(Math.max(0, idx - 18), Math.min(text.length, idx + raw.length + 18)),
    });
  }

  issues.sort((a, b) => a.offset - b.offset);
  const typoCount = issues.filter((i) => i.type === "typo").length;
  const saraCount = issues.filter((i) => i.type === "sara_am").length;
  const orthoCount = issues.filter((i) => i.type === "orthography").length;
  const noiseCount = issues.filter((i) => i.type === "ocr_noise").length;
  const dupCount = issues.filter((i) => i.type === "duplicate").length;
  return {
    issues,
    summary: {
      total: typoCount + saraCount + orthoCount + noiseCount + dupCount + totalArabic,
      charCount: text.replace(/\s+/g, "").length,
      typo: typoCount,
      sara_am: saraCount,
      orthography: orthoCount,
      ocr_noise: noiseCount,
      digits: totalArabic,
      duplicate: dupCount,
    },
  };
}

export function applySafeFixes(
  text: string,
  convertThaiDigits = true,
): { text: string; changes: Array<{ rule: string; count: number }> } {
  if (!text) return { text: "", changes: [] };
  const changes: Array<{ rule: string; count: number }> = [];
  let out = text;

  const saraMatches = out.match(/\u0e4d[\u0e48-\u0e4b]?\u0e32/g);
  if (saraMatches?.length) {
    out = normalizeSaraAm(out);
    changes.push({ rule: "สระอำแยกส่วน", count: saraMatches.length });
  }

  const toneInvRe = /([\u0e01-\u0e2e])([\u0e48-\u0e4b])([\u0e31\u0e34-\u0e3a\u0e47])/g;
  const toneInvMatches = out.match(toneInvRe);
  if (toneInvMatches?.length) {
    out = out.replace(toneInvRe, "$1$3$2");
    changes.push({ rule: "เรียงลำดับสระ-วรรณยุกต์ไทย", count: toneInvMatches.length });
  }

  const stackedRe = /([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e])\1+/g;
  const stackedMatches = out.match(stackedRe);
  if (stackedMatches?.length) {
    out = out.replace(stackedRe, "$1");
    changes.push({ rule: "ตัดสระ/วรรณยุกต์ซ้อน", count: stackedMatches.length });
  }

  for (const [wrong, right] of LEGAL_TYPO_RULES) {
    if (out.includes(wrong)) {
      const parts = out.split(wrong);
      const cnt = parts.length - 1;
      out = parts.join(right);
      changes.push({ rule: `${wrong.trim()} → ${right.trim()}`, count: cnt });
    }
  }

  const dupRe = /([\u0e00-\u0e7f]{2,15})\s+\1(?=\s|$|[.,)])/g;
  const dupMatches = out.match(dupRe);
  if (dupMatches?.length) {
    out = out.replace(dupRe, "$1");
    changes.push({ rule: "ตัดคำซ้ำติดกัน", count: dupMatches.length });
  }

  out = normalizeThaiText(out);

  if (convertThaiDigits) {
    const arRe = /(?<![A-Za-z])[0-9]+(?:[./,-][0-9]+)*(?![A-Za-z])/g;
    const arMatches = out.match(arRe);
    if (arMatches?.length) {
      out = out.replace(arRe, (m) => toThaiDigits(m));
      changes.push({ rule: "แปลงเลขอารบิกเป็นเลขไทย (๐-๙)", count: arMatches.length });
    }
  }

  return { text: out, changes };
}

function lookupLineConfidence(rawValue: string, lines: OcrLineEntry[]): number {
  if (!lines || !lines.length) return 1.0;
  const arVal = toArabicDigits(rawValue);
  let minConf = 1.0;
  let matched = false;
  for (const ln of lines) {
    if (ln.text.includes(rawValue) || toArabicDigits(ln.text).includes(arVal)) {
      minConf = Math.min(minConf, Number(ln.confidence ?? 1.0));
      matched = true;
    }
  }
  return matched ? minConf : 1.0;
}

export function extractNumericAudits(
  docId: string,
  pages: IntakePageRecord[],
  expectedYearBe = 2569,
  previousAudits: NumericAuditItem[] = [],
): NumericAuditItem[] {
  const prevVerified = new Set(
    previousAudits.filter((a) => a.verified).map((a) => `${a.pageNo}:${a.rawValue}`),
  );
  const d = "[0-9๐-๙]";
  const extractors: Array<[NumericCategory, RegExp]> = [
    ["date", new RegExp(`(?:วันที่\\s*)?(${d}{1,2}\\s*(?:${MONTH_PATTERN})\\s*(?:พ\\.ศ\\.?\\s*)?${d}{2,4})`, "g")],
    ["order_no", new RegExp(`(คำสั่ง[^\\n]{0,50}?ที่\\s*${d}+\\/${d}{2,4})`, "g")],
    ["letter_no", new RegExp(`(ที่\\s*(?:ตช\\s*)?${d}{4}(?:\\.${d}+)?\\/${d}+)`, "g")],
    ["case_no", new RegExp(`((?:รท\\.|อธ\\.|บ\\.|อ\\.)\\s*${d}+\\/${d}{2,4})`, "g")],
    ["seniority", new RegExp(`((?:อาวุโส)?ลำดับ(?:ที่)?\\s*${d}+(?:(?:\\s*ในจำนวน(?:ทั้งสิ้น)?|\\s*\\/)\\s*${d}+)?)`, "g")],
    ["percentage", new RegExp(`(ร้อยละ\\s*${d}+(?:\\.${d}+)?|${d}+(?:\\.${d}+)?\\s*%)`, "g")],
    ["quantity", new RegExp(`(จำนวน\\s*${d}+(?:,${d}{3})*(?:\\.${d}+)?\\s*(?:ราย|ตำแหน่ง|คน|นาย|วัน|เดือน|ปี|ฉบับ|ข้อ|เรื่อง|บาท))`, "g")],
    ["statute", new RegExp(`((?:มาตรา|ข้อ)\\s*${d}+(?:\\s*\\(${d}+\\))?(?:\\s*วรรค[\\u0e00-\\u0e7f]+)?)`, "g")],
    ["year", new RegExp(`((?:พ\\.ศ\\.|พุทธศักราช|วาระ(?:การแต่งตั้ง)?ประจำปี|ปีงบประมาณ)\\s*${d}{4})`, "g")],
  ];

  const items: NumericAuditItem[] = [];
  let seq = 1;

  for (const pg of pages) {
    const text = pg.text || "";
    const seen = new Set<string>();
    for (const [category, regex] of extractors) {
      regex.lastIndex = 0;
      for (const m of text.matchAll(regex)) {
        const rawVal = (m[1] || "").replace(/\s+/g, " ").trim();
        const idx = m.index ?? 0;
        const key = `${category}:${idx}`;
        if (!rawVal || seen.has(key)) continue;
        seen.add(key);

        const ctx = text
          .slice(Math.max(0, idx - 28), Math.min(text.length, idx + m[0].length + 28))
          .replace(/\s+/g, " ")
          .trim();
        const conf = lookupLineConfidence(rawVal, pg.lines);
        let severity: "critical" | "warning" | "info" = "info";
        const notes: string[] = [];
        const ar = toArabicDigits(rawVal);

        if (category === "date") {
          const md = ar.match(new RegExp(`(\\d{1,2})\\s*(${MONTH_PATTERN})\\s*(?:พ\\.ศ\\.?\\s*)?(\\d{2,4})`));
          if (md) {
            const day = Number(md[1]);
            const monNum = THAI_MONTHS[md[2]] || 0;
            let yr = Number(md[3]);
            if (yr < 100) yr += 2500;
            const maxDay = DAYS_IN_MONTH[monNum] || 31;
            if (day < 1 || day > maxDay) {
              severity = "critical";
              notes.push(`วันที่ผิดปฏิทิน (${day}/${monNum} เกินจำนวนวันของเดือน)`);
            }
            if (yr < 2520 || yr > expectedYearBe + 2) {
              severity = "critical";
              notes.push(`ปี พ.ศ. ผิดปกติ (${toThaiDigits(String(yr))}) — ตรวจสอบว่าพิมพ์ ๐/๖ หรือ ๕/๙ สลับหรือไม่`);
            }
          }
        }

        if (category === "year" || category === "order_no" || category === "case_no") {
          const isStatuteYear =
            category === "year" &&
            [
              "พระราชบัญญัติ",
              "ประมวลกฎหมาย",
              "พระราชกฤษฎีกา",
              "กฎกระทรวง",
              "กฎ ก.พ.",
              "กฎ ก.ตร.",
              "ระเบียบ",
              "ประกาศ",
              "รัฐธรรมนูญ",
            ].some((kw) => ctx.includes(kw));
          const minValidYear = isStatuteYear ? 2450 : 2520;
          for (const ym of ar.matchAll(/\b(\d{4})\b/g)) {
            const yr = Number(ym[1]);
            if ((yr >= 2400 && yr < minValidYear) || yr > expectedYearBe + 2) {
              severity = "critical";
              notes.push(`ปี พ.ศ. ผิดปกติ (${toThaiDigits(String(yr))}) — อาจสับสนเลข ๐/๖ หรือ ๕/๙`);
            }
          }
        }

        const thaiVal = toThaiDigits(rawVal);
        if (conf < 0.9) {
          if (severity !== "critical") severity = "warning";
          notes.push(`ความมั่นใจ OCR ต่ำ (${(conf * 100).toFixed(1)}%) โปรดตรวจเทียบภาพ PDF ต้นฉบับ`);
        } else if (conf < 0.95 && /[๕๙๐๖]/.test(thaiVal)) {
          if (severity === "info") severity = "warning";
          notes.push(`มีเลขเสี่ยงเพี้ยน (๕/๙ หรือ ๐/๖) ที่ความมั่นใจ ${(conf * 100).toFixed(1)}% โปรดตรวจยืนยัน`);
        }

        items.push({
          id: `${docId}_num_${seq++}`,
          docId,
          pageNo: pg.pageNo,
          category,
          rawValue: rawVal,
          normalizedThai: thaiVal,
          context: ctx,
          lineConfidence: Math.round(conf * 10000) / 10000,
          severity,
          note: notes.join(" · "),
          verified: prevVerified.has(`${pg.pageNo}:${rawVal}`),
        });
      }
    }

    // OpenThai 2.2 -> 2.3 isolated-digit guard: catch single-char lookalikes after numeric Thai labels
    // e.g. "หมู่ที่ ไ", "ครั้งที่ ว", "ข้อ อ", "มาตรา O" where OCR misread a digit as Thai/Latin letter
    const isolatedDigitMisreadRe =
      /((?:หมู่ที่|ครั้งที่|ข้อ|มาตรา|ลำดับที่|ฉบับที่|ชุดที่|หน้า)\s+[ไวอZlIOSB])(?=\s|$|[.,/)])/g;
    for (const m of text.matchAll(isolatedDigitMisreadRe)) {
      const rawVal = (m[1] || "").replace(/\s+/g, " ").trim();
      const idx = m.index ?? 0;
      const key = `ocr_digit_misread:${idx}`;
      if (!rawVal || seen.has(key)) continue;
      seen.add(key);
      const ctx = text
        .slice(Math.max(0, idx - 28), Math.min(text.length, idx + m[0].length + 28))
        .replace(/\s+/g, " ")
        .trim();
      const conf = lookupLineConfidence(rawVal, pg.lines);
      items.push({
        id: `${docId}_num_${seq++}`,
        docId,
        pageNo: pg.pageNo,
        category: "statute",
        rawValue: rawVal,
        normalizedThai: toThaiDigits(rawVal),
        context: ctx,
        lineConfidence: Math.round(conf * 10000) / 10000,
        severity: "critical",
        note: "สงสัย OCR อ่านตัวเลขเดี่ยวเพี้ยนเป็นตัวอักษร (เช่น ไ/ว/อ/O/Z แทนตัวเลข) โปรดตรวจเทียบภาพ PDF ต้นฉบับ",
        verified: prevVerified.has(`${pg.pageNo}:${rawVal}`),
      });
    }
  }
  return items;
}

export function detectCrossDocDiscrepancies(
  allAudits: NumericAuditItem[],
  docTitles: Record<string, string>,
): CrossDocDiscrepancy[] {
  const discrepancies: CrossDocDiscrepancy[] = [];
  const groups = new Map<string, Array<{ num: string; docId: string; item: NumericAuditItem }>>();

  for (const a of allAudits) {
    if (a.category !== "order_no" && a.category !== "case_no" && a.category !== "letter_no") continue;
    const m = toArabicDigits(a.rawValue).match(/(\d+)\/(\d{2,4})/);
    if (!m) continue;
    const gKey = `${a.category}:${m[2]}`;
    const arr = groups.get(gKey) || [];
    arr.push({ num: m[1], docId: a.docId, item: a });
    groups.set(gKey, arr);
  }

  const seenPairs = new Set<string>();
  for (const [gKey, entries] of groups.entries()) {
    const [cat, yr] = gKey.split(":");
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        if (a.docId === b.docId || a.num === b.num || a.num.length !== b.num.length || a.num.length < 2) {
          continue;
        }
        let diffs = 0;
        for (let k = 0; k < a.num.length; k += 1) {
          if (a.num[k] !== b.num[k]) diffs += 1;
        }
        if (diffs !== 1) continue;
        const pairKey = `${cat}:${a.num < b.num ? a.num : b.num}:${a.num < b.num ? b.num : a.num}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const valA = toThaiDigits(`${a.num}/${yr}`);
        const valB = toThaiDigits(`${b.num}/${yr}`);
        const titleA = docTitles[a.docId] || a.docId;
        const titleB = docTitles[b.docId] || b.docId;
        discrepancies.push({
          category: cat,
          valueA: valA,
          docA: titleA,
          pageA: a.item.pageNo,
          valueB: valB,
          docB: titleB,
          pageB: b.item.pageNo,
          message: `เลขต่างกัน ๑ หลักระหว่างเอกสาร: ${valA} (${titleA} หน้า ${toThaiDigits(String(a.item.pageNo))}) กับ ${valB} (${titleB} หน้า ${toThaiDigits(String(b.item.pageNo))})`,
        });
      }
    }
  }
  return discrepancies;
}
