# -*- coding: utf-8 -*-
"""
Thai Legal Proofreader & Zero-Error Numeric Integrity Auditor for ก.พ.ค.ตร. Decisions.
Deterministic, 100% offline, zero hallucination.
"""
from __future__ import annotations

import re
from typing import Any

THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙"
ARABIC_DIGITS = "0123456789"
_ARABIC_TO_THAI = str.maketrans(ARABIC_DIGITS, THAI_DIGITS)
_THAI_TO_ARABIC = str.maketrans(THAI_DIGITS, ARABIC_DIGITS)

THAI_MONTHS: dict[str, int] = {
    "มกราคม": 1, "ม.ค.": 1, "มค": 1,
    "กุมภาพันธ์": 2, "ก.พ.": 2, "กพ": 2,
    "มีนาคม": 3, "มี.ค.": 3, "มีค": 3,
    "เมษายน": 4, "เม.ย.": 4, "เมย": 4,
    "พฤษภาคม": 5, "พ.ค.": 5, "พค": 5,
    "มิถุนายน": 6, "มิ.ย.": 6, "มิย": 6,
    "กรกฎาคม": 7, "ก.ค.": 7, "กค": 7,
    "สิงหาคม": 8, "ส.ค.": 8, "สค": 8,
    "กันยายน": 9, "ก.ย.": 9, "กย": 9,
    "ตุลาคม": 10, "ต.ค.": 10, "ตค": 10,
    "พฤศจิกายน": 11, "พ.ย.": 11, "พย": 11,
    "ธันวาคม": 12, "ธ.ค.": 12, "ธค": 12,
}

DAYS_IN_MONTH = {1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31}

MONTH_FULL_PATTERN = "|".join(
    sorted([re.escape(m) for m in THAI_MONTHS.keys()], key=len, reverse=True)
)

# Real-world typos observed in ก.พ.ค.ตร. drafts + Royal Institute Thai official spelling fixes
LEGAL_TYPO_RULES: list[tuple[str, str, str]] = [
    ("ปรากฎ", "ปรากฏ", "สะกดผิดตามพจนานุกรม (ใช้ ฏ)"),
    ("กฏหมาย", "กฎหมาย", "สะกดผิด (ใช้ ฎ ชฎา)"),
    ("กฏ ก.ตร.", "กฎ ก.ตร.", "สะกดผิด (ใช้ ฎ ชฎา)"),
    ("กฏ ก.พ.ค.ตร.", "กฎ ก.พ.ค.ตร.", "สะกดผิด (ใช้ ฎ ชฎา)"),
    ("กฏกระทรวง", "กฎกระทรวง", "สะกดผิด (ใช้ ฎ ชฎา)"),
    ("อนุญาติ", "อนุญาต", "สะกดผิด (ไม่มีสระอิ)"),
    ("โอกาศ", "โอกาส", "สะกดผิด (ใช้ ส เสือ)"),
    ("สังเกตุ", "สังเกต", "สะกดผิด (ไม่มีสระอุ)"),
    ("ผูกพันธ์", "ผูกพัน", "สะกดผิด (ไม่มี ธ การันต์)"),
    ("กระทันหัน", "กะทันหัน", "สะกดผิด (ไม่มี ร)"),
    ("เซ็นต์", "เซ็น", "สะกดผิด (ลายเซ็น ไม่มี ต์)"),
    ("กรณีย์", "กรณี", "สะกดผิด"),
    ("สัมฤทธิผล", "สัมฤทธิ์ผล", "สะกดผิด"),
    ("คณะกรมการ", "คณะกรรมการ", "ตก ร เรือ (คำผิดที่พบบ่อยในร่าง)"),
    ("กรรรมการ", "กรรมการ", "ร เกิน (คำผิดที่พบบ่อยในร่าง)"),
    ("คำแก้คร้องทุกข์", "คำแก้คำร้องทุกข์", "ตกสระอำ (คำผิดที่พบบ่อยในร่าง)"),
    ("คร้องทุกข์", "คำร้องทุกข์", "ตกสระอำ"),
    ("ร้องทุกข ", "ร้องทุกข์ ", "ตกการันต์"),
    ("วาระประปี", "วาระประจำปี", "ตกคำว่า จำ (คำผิดที่พบบ่อยในร่าง)"),
    ("วาระประบี", "วาระประจำปี", "อ่าน OCR เพี้ยนจาก วาระประจำปี"),
    ("ข้าราชการนตำรวจ", "ข้าราชการตำรวจ", "น เกิน (คำผิดที่พบบ่อยในร่าง)"),
    ("ผู้เหมาะสมสม", "ผู้เหมาะสม", "คำซ้ำ สม"),
    ("วินิฉัย", "วินิจฉัย", "ตก จ จาน"),
    ("วิจิฉัย", "วินิจฉัย", "พิมพ์สลับอักษร"),
    ("พิเคราะห ", "พิเคราะห์ ", "ตกการันต์"),
    ("อุทรณ์", "อุทธรณ์", "ตก ธ ธง"),
    ("อุทธร ", "อุทธรณ์ ", "ตก ณ การันต์"),
    ("คำสัง ", "คำสั่ง ", "ตกไม้เอกในคำว่า คำสั่ง"),
    ("คำสั่งที ", "คำสั่งที่ ", "ตกไม้เอก"),
    ("อ้างอิ้ง", "อ้างอิง", "ไม้โทเกิน"),
    ("เกณฑ์์", "เกณฑ์", "การันต์ซ้อน"),
    ("ประจํา", "ประจำ", "สระอำแยกส่วน"),
    ("ตํารวจ", "ตำรวจ", "สระอำแยกส่วน"),
    ("คําร้อง", "คำร้อง", "สระอำแยกส่วน"),
    ("คําแก้", "คำแก้", "สระอำแยกส่วน"),
    ("คําสั่ง", "คำสั่ง", "สระอำแยกส่วน"),
    ("คําวินิจฉัย", "คำวินิจฉัย", "สระอำแยกส่วน"),
    ("ตําแหน่ง", "ตำแหน่ง", "สระอำแยกส่วน"),
    ("ดํารง", "ดำรง", "สระอำแยกส่วน"),
    ("ดําเนินการ", "ดำเนินการ", "สระอำแยกส่วน"),
    ("ลําดับ", "ลำดับ", "สระอำแยกส่วน"),
    ("จํานวน", "จำนวน", "สระอำแยกส่วน"),
    ("กําลังพล", "กำลังพล", "สระอำแยกส่วน"),
    ("อํานาจ", "อำนาจ", "สระอำแยกส่วน"),
    ("สํานักงาน", "สำนักงาน", "สระอำแยกส่วน"),
    ("สําเนา", "สำเนา", "สระอำแยกส่วน"),
    ("สํานวน", "สำนวน", "สระอำแยกส่วน"),
    ("ความเป้นธรรม", "ความเป็นธรรม", "ไม้โทแทนไม้ไต่คู้"),
    ("เป็นทธรรม", "เป็นธรรม", "ท เกิน"),
    ("ไม่เป็นธรรรม", "ไม่เป็นธรรม", "ร เกิน"),
    ("ผู้บัญชาการตํารวจ", "ผู้บัญชาการตำรวจ", "สระอำแยกส่วน"),
    ("ผู้กำกับกร", "ผู้กำกับการ", "ตกสระอา"),
    ("รองผู้บังคับกร", "รองผู้บังคับการ", "ตกสระอา"),
    ("สารวัตรตร", "สารวัตร", "ตร ซ้ำ"),
    ("ฎีกาฯ", "ฎีกา", "ตรวจการใช้ไปยาลน้อย"),
    ("พ.ศ.25", "พ.ศ. ๒๕", "ใช้เลขอารบิกหลัง พ.ศ."),
    ("มติ กตร.", "มติ ก.ตร.", "ตกจุดใน ก.ตร."),
    ("กพค.ตร.", "ก.พ.ค.ตร.", "ตกจุดใน ก.พ.ค.ตร."),
    ("ก.พ.ค.ตร ", "ก.พ.ค.ตร. ", "ตกจุดท้าย ก.พ.ค.ตร."),
]

_PYTHAINLP_NORM = None


def _get_pythainlp_normalize():
    global _PYTHAINLP_NORM
    if _PYTHAINLP_NORM is None:
        try:
            from pythainlp.util import normalize as thai_normalize
            _PYTHAINLP_NORM = thai_normalize
        except Exception:
            _PYTHAINLP_NORM = lambda s: s  # noqa: E731
    return _PYTHAINLP_NORM


def to_thai_digits(text: str) -> str:
    return (text or "").translate(_ARABIC_TO_THAI)


def to_arabic_digits(text: str) -> str:
    return (text or "").translate(_THAI_TO_ARABIC)


def normalize_sara_am(text: str) -> str:
    """Fix decomposed sara-am (U+0E4D + U+0E32 -> U+0E33) and tone-mark ordering."""
    if not text:
        return ""
    # Tone mark between nikhahit and sara aa -> move tone mark after sara am
    text = re.sub(r"\u0e4d([\u0e48-\u0e4b])\u0e32", lambda m: m.group(1) + "\u0e33", text)
    text = text.replace("\u0e4d\u0e32", "\u0e33")
    # Standardize tone mark before sara am -> sara am + tone mark? Wait: in Thai Unicode,
    # canonical order is consonant + tone mark + sara am? NO! In Thai Unicode (TIS-620/NFC),
    # tone mark goes AFTER sara am ONLY? Actually consonant + tone + ำ vs consonant + ำ + tone:
    # Let's rely on PyThaiNLP's normalize per paragraph to keep canonical Thai order!
    return text


def normalize_thai_text(text: str) -> str:
    """Clean Unicode artifacts line-by-line while preserving paragraph breaks."""
    if not text:
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\ufeff\u200b\u200c\u200d]", "", text)
    text = normalize_sara_am(text)
    norm_fn = _get_pythainlp_normalize()
    out_lines = []
    for line in text.split("\n"):
        cleaned = re.sub(r"[ \t]+", " ", line).strip()
        if cleaned:
            cleaned = norm_fn(cleaned)
        out_lines.append(cleaned)
    # Collapse 3+ consecutive blank lines into double newline (paragraph break)
    joined = "\n".join(out_lines)
    joined = re.sub(r"\n{3,}", "\n\n", joined)
    return joined.strip()


def clean_document_body(raw_text: str, trim_boilerplate: bool = True) -> str:
    """
    Remove standalone page numbers / routine Thai memo headers & closing sign-offs
    when trim_boilerplate=True, preserving 100% of substantive text and numbers.
    """
    text = normalize_thai_text(raw_text)
    if not trim_boilerplate or not text:
        return text

    lines = text.split("\n")
    filtered: list[str] = []

    page_num_re = re.compile(
        r"^(?:[-–—\s]*[\d๐-๙]{1,3}[-–—\s]*|หน้า\s*[\d๐-๙]+(?:\s*/\s*[\d๐-๙]+)?|[\d๐-๙]+\s*/\s*[\d๐-๙]+)$"
    )
    memo_header_re = re.compile(
        r"^(?:บันทึกข้อความ|ลับ|ลับมาก|ด่วนที่สุด|ด่วนมาก|ด่วน|ที่\s*[\d๐-๙./-]+|"
        r"ส่วนราชการ\s+.+|(?:ลง)?วันที่\s+[\d๐-๙]+\s+.+|เรื่อง\s+.+|เรียน\s+.+|อ้างถึง\s+.+|สิ่งที่ส่งมาด้วย.*)$"
    )
    signoff_re = re.compile(
        r"^(?:จึงเรียนมาเพื่อโปรดพิจารณา.*|ขอแสดงความนับถือ.*|\(ลงชื่อ\).*|"
        r"สำเนาถูกต้อง.*|รับรองสำเนาถูกต้อง.*)$"
    )

    in_top_header = True
    top_seen = 0
    for line in lines:
        s = line.strip()
        if not s:
            filtered.append("")
            continue
        if page_num_re.match(s):
            continue
        if in_top_header and top_seen < 10 and memo_header_re.match(s):
            top_seen += 1
            continue
        if len(s) > 25:
            in_top_header = False
        filtered.append(s)

    # Trim trailing sign-off lines only from the tail (last 8 non-empty lines)
    while filtered and not filtered[-1].strip():
        filtered.pop()
    tail_cut = 0
    for idx in range(len(filtered) - 1, max(-1, len(filtered) - 9), -1):
        s = filtered[idx].strip()
        if signoff_re.match(s):
            tail_cut = idx
            break
    if tail_cut > 0 and tail_cut >= len(filtered) - 8:
        filtered = filtered[:tail_cut]

    result = "\n".join(filtered)
    result = re.sub(r"\n{3,}", "\n\n", result).strip()
    return result or text


def parse_thai_date_to_iso(date_text: str) -> str:
    """Convert Thai date text (e.g. '๔ มีนาคม ๒๕๖๘') to sortable ISO '2025-03-04'."""
    if not date_text:
        return ""
    ar = to_arabic_digits(date_text)
    m = re.search(rf"(\d{{1,2}})\s*({MONTH_FULL_PATTERN})\s*(?:พ\.ศ\.?\s*)?(\d{{4}})", ar)
    if not m:
        return ""
    day = int(m.group(1))
    month = THAI_MONTHS.get(m.group(2), 0)
    year_be = int(m.group(3))
    if not (1 <= month <= 12 and 1 <= day <= 31 and 2450 <= year_be <= 2700):
        return ""
    year_ce = year_be - 543
    return f"{year_ce:04d}-{month:02d}-{day:02d}"


def extract_doc_metadata(text: str) -> dict[str, str]:
    """Deterministically extract date, official letter no., subject, and petitioner position."""
    out = {
        "doc_date_text": "",
        "doc_date_sort": "",
        "doc_number": "",
        "subject": "",
        "petitioner_position": "",
    }
    if not text:
        return out
    head = text[:2500]
    ar_head = to_arabic_digits(head)

    # 1. Official letter number (ที่ 0023.112/5261 or ที่ 0009.231/...)
    m_no = re.search(r"ที่\s*(?:ตช\s*)?([0-9๐-๙]{4}(?:\.[0-9๐-๙]+)?/[0-9๐-๙]+)", head)
    if m_no:
        out["doc_number"] = to_thai_digits(m_no.group(1))

    # 2. Document date (ลงวันที่ / วันที่)
    m_dt = re.search(
        rf"(?:ลงวันที่|วันที่)\s*([0-9๐-๙]{{1,2}})\s*({MONTH_FULL_PATTERN})\s*(?:พ\.ศ\.?\s*)?([0-9๐-๙]{{4}})",
        head,
    )
    if m_dt:
        d_thai = to_thai_digits(m_dt.group(1))
        mon = m_dt.group(2)
        y_thai = to_thai_digits(m_dt.group(3))
        out["doc_date_text"] = f"{d_thai} {mon} {y_thai}"
        out["doc_date_sort"] = parse_thai_date_to_iso(out["doc_date_text"])

    # 3. Subject line
    m_sub = re.search(r"(?:^|\n)เรื่อง\s+([^\n]{6,220})", head)
    if m_sub:
        out["subject"] = m_sub.group(1).strip()

    # 4. Petitioner position (ดำรงตำแหน่ง ...)
    m_pos = re.search(r"ดำรงตำแหน่ง\s+([^\n,]{4,140}?)(?:\s+(?:มีหนังสือ|ร้องทุกข์|สังกัด|ตั้งแต่|ขอ|$))", head)
    if m_pos:
        out["petitioner_position"] = m_pos.group(1).strip()

    return out


def proofread_text(text: str) -> dict[str, Any]:
    """
    Detect spelling mistakes, decomposed sara-am, mixed digits, duplicate words,
    and formatting issues in Thai ก.พ.ค.ตร. legal prose.
    """
    issues: list[dict[str, Any]] = []
    if not text:
        return {"issues": [], "summary": {"total": 0, "typo": 0, "sara_am": 0, "digits": 0, "duplicate": 0}}

    # 1. Decomposed sara-am (U+0E4D + U+0E32)
    for m in re.finditer(r"[^\s]{0,12}\u0e4d[\u0e48-\u0e4b]?\u0e32[^\s]{0,12}", text):
        raw = m.group(0)
        fixed = normalize_sara_am(raw)
        issues.append({
            "type": "sara_am",
            "severity": "warning",
            "found": raw,
            "suggestion": fixed,
            "reason": "สระอำแยกส่วน (◌ํ + า) ทำให้คำค้นหาและจัดบรรทัดใน Word เพี้ยน",
            "offset": m.start(),
            "context": text[max(0, m.start() - 20): min(len(text), m.end() + 20)],
        })

    # 2. Curated Police & ก.พ.ค.ตร. spelling/typo dictionary
    seen_spans: set[tuple[int, int]] = set()
    for wrong, right, reason in LEGAL_TYPO_RULES:
        start = 0
        while True:
            idx = text.find(wrong, start)
            if idx == -1:
                break
            span = (idx, idx + len(wrong))
            if span not in seen_spans:
                seen_spans.add(span)
                issues.append({
                    "type": "typo",
                    "severity": "critical",
                    "found": wrong.strip(),
                    "suggestion": right.strip(),
                    "reason": reason,
                    "offset": idx,
                    "context": text[max(0, idx - 22): min(len(text), idx + len(wrong) + 22)],
                })
            start = idx + len(wrong)

    # 3. Consecutive duplicated Thai words (e.g. 'ที่ ที่', 'การ การ', 'ได้ ได้')
    for m in re.finditer(r"([\u0e00-\u0e7f]{2,15})\s+\1(?=\s|$|[.,)])", text):
        issues.append({
            "type": "duplicate",
            "severity": "warning",
            "found": m.group(0),
            "suggestion": m.group(1),
            "reason": "พบคำซ้ำติดกัน",
            "offset": m.start(),
            "context": text[max(0, m.start() - 18): min(len(text), m.end() + 18)],
        })

    # 4. Mixed Arabic digits inside Thai official document (report true count, cap rendered rows at 60)
    arabic_matches = list(re.finditer(r"(?<![A-Za-z])[0-9]+(?:[./,-][0-9]+)*(?![A-Za-z])", text))
    total_arabic_digits = len(arabic_matches)
    if arabic_matches:
        for m in arabic_matches[:60]:
            raw = m.group(0)
            issues.append({
                "type": "digits",
                "severity": "warning",
                "found": raw,
                "suggestion": to_thai_digits(raw),
                "reason": "พบเลขอารบิกในเนื้อหาคำวินิจฉัย (ควรใช้เลขไทยทั้งฉบับ)",
                "offset": m.start(),
                "context": text[max(0, m.start() - 18): min(len(text), m.end() + 18)],
            })

    issues.sort(key=lambda x: x["offset"])
    typo_cnt = sum(1 for i in issues if i["type"] == "typo")
    sara_cnt = sum(1 for i in issues if i["type"] == "sara_am")
    dup_cnt = sum(1 for i in issues if i["type"] == "duplicate")
    summary = {
        "total": typo_cnt + sara_cnt + dup_cnt + total_arabic_digits,
        "typo": typo_cnt,
        "sara_am": sara_cnt,
        "digits": total_arabic_digits,
        "duplicate": dup_cnt,
    }
    return {"issues": issues, "summary": summary}


def apply_safe_fixes(text: str, convert_thai_digits: bool = True) -> dict[str, Any]:
    """Apply deterministic safe spelling/orthography fixes and return change log."""
    if not text:
        return {"text": "", "changes": []}
    changes: list[dict[str, Any]] = []
    out = text

    # 1. Normalize decomposed sara-am & tone marks
    sara_count = len(re.findall(r"\u0e4d[\u0e48-\u0e4b]?\u0e32", out))
    if sara_count:
        out = normalize_sara_am(out)
        changes.append({"rule": "สระอำแยกส่วน", "count": sara_count})

    # 2. Apply curated legal typo fixes
    for wrong, right, _reason in LEGAL_TYPO_RULES:
        if wrong in out:
            c = out.count(wrong)
            out = out.replace(wrong, right)
            changes.append({"rule": f"{wrong.strip()} → {right.strip()}", "count": c})

    # 3. Remove consecutive duplicated Thai words
    dup_re = re.compile(r"([\u0e00-\u0e7f]{2,15})\s+\1(?=\s|$|[.,)])")
    dup_count = len(dup_re.findall(out))
    if dup_count:
        out = dup_re.sub(r"\1", out)
        changes.append({"rule": "ตัดคำซ้ำติดกัน", "count": dup_count})

    # 4. Normalize Thai Unicode (floating/duplicate marks)
    out = normalize_thai_text(out)

    # 5. Convert standalone Arabic digits to Thai numerals (keep English model/codes intact)
    if convert_thai_digits:
        ar_re = re.compile(r"(?<![A-Za-z])[0-9]+(?:[./,-][0-9]+)*(?![A-Za-z])")
        ar_count = len(ar_re.findall(out))
        if ar_count:
            out = ar_re.sub(lambda m: to_thai_digits(m.group(0)), out)
            changes.append({"rule": "แปลงเลขอารบิกเป็นเลขไทย (๐-๙)", "count": ar_count})

    return {"text": out, "changes": changes}


# ---------- Zero-Error Numeric Integrity Auditor ("ตัวเลขห้ามผิด") ----------

def _lookup_line_confidence(raw_value: str, lines: list[dict[str, Any]]) -> float:
    if not lines:
        return 1.0
    ar_val = to_arabic_digits(raw_value)
    matches = []
    for ln in lines:
        lt = str(ln.get("text", ""))
        if raw_value in lt or ar_val in to_arabic_digits(lt):
            matches.append(float(ln.get("confidence", 1.0)))
    return min(matches) if matches else 1.0


def extract_numeric_audits(
    pages: list[dict[str, Any]],
    expected_year_be: int = 2569,
) -> list[dict[str, Any]]:
    """
    Extract every critical number, date, year, order/letter/case number, seniority rank,
    quantity, percentage, and statute section per page — flagging anomalies and OCR risk.
    """
    items: list[dict[str, Any]] = []
    digit_pat = r"[0-9๐-๙]"

    extractors: list[tuple[str, re.Pattern[str]]] = [
        (
            "date",
            re.compile(
                rf"(?:วันที่\s*)?({digit_pat}{{1,2}}\s*(?:{MONTH_FULL_PATTERN})\s*(?:พ\.ศ\.?\s*)?{digit_pat}{{2,4}})"
            ),
        ),
        (
            "order_no",
            re.compile(
                rf"(คำสั่ง[^\n]{{0,50}}?ที่\s*{digit_pat}+/{digit_pat}{{2,4}})"
            ),
        ),
        (
            "letter_no",
            re.compile(
                rf"(ที่\s*(?:ตช\s*)?{digit_pat}{{4}}(?:\.{digit_pat}+)?/{digit_pat}+)"
            ),
        ),
        (
            "case_no",
            re.compile(
                rf"((?:รท\.|อธ\.|บ\.|อ\.)\s*{digit_pat}+/{digit_pat}{{2,4}})"
            ),
        ),
        (
            "seniority",
            re.compile(
                rf"((?:อาวุโส)?ลำดับ(?:ที่)?\s*{digit_pat}+(?:(?:\s*ในจำนวน(?:ทั้งสิ้น)?|\s*/)\s*{digit_pat}+)?)"
            ),
        ),
        (
            "percentage",
            re.compile(
                rf"(ร้อยละ\s*{digit_pat}+(?:\.{digit_pat}+)?|{digit_pat}+(?:\.{digit_pat}+)?\s*%)"
            ),
        ),
        (
            "quantity",
            re.compile(
                rf"(จำนวน\s*{digit_pat}+(?:,{digit_pat}{{3}})*(?:\.{digit_pat}+)?\s*(?:ราย|ตำแหน่ง|คน|นาย|วัน|เดือน|ปี|ฉบับ|ข้อ|เรื่อง|บาท))"
            ),
        ),
        (
            "statute",
            re.compile(
                rf"((?:มาตรา|ข้อ)\s*{digit_pat}+(?:\s*\({digit_pat}+\))?(?:\s*วรรค[\u0e00-\u0e7f]+)?)"
            ),
        ),
        (
            "year",
            re.compile(
                rf"((?:พ\.ศ\.|พุทธศักราช|วาระ(?:การแต่งตั้ง)?ประจำปี|ปีงบประมาณ)\s*{digit_pat}{{4}})"
            ),
        ),
    ]

    for pg in pages:
        pno = int(pg.get("page_no", 1))
        text = str(pg.get("text", "") or "")
        lines = pg.get("lines") or []
        seen_in_page: set[tuple[str, int]] = set()

        for category, pattern in extractors:
            for m in pattern.finditer(text):
                raw_val = re.sub(r"\s+", " ", m.group(1)).strip()
                key = (category, m.start())
                if key in seen_in_page or not raw_val:
                    continue
                seen_in_page.add(key)

                ctx = re.sub(r"\s+", " ", text[max(0, m.start() - 28): min(len(text), m.end() + 28)]).strip()
                conf = _lookup_line_confidence(raw_val, lines)
                severity = "info"
                notes: list[str] = []

                ar = to_arabic_digits(raw_val)

                # Check impossible calendar dates & abnormal B.E. years (catches ๒๕๐๘ vs ๒๕๖๘!)
                if category == "date":
                    md = re.search(rf"(\d{{1,2}})\s*({MONTH_FULL_PATTERN})\s*(?:พ\.ศ\.?\s*)?(\d{{2,4}})", ar)
                    if md:
                        day = int(md.group(1))
                        mon_num = THAI_MONTHS.get(md.group(2), 0)
                        yr = int(md.group(3))
                        if yr < 100:
                            yr += 2500
                        max_d = DAYS_IN_MONTH.get(mon_num, 31)
                        if day < 1 or day > max_d:
                            severity = "critical"
                            notes.append(f"วันที่ผิดปฏิทิน ({day}/{mon_num} เกินจำนวนวันของเดือน)")
                        if yr < 2520 or yr > expected_year_be + 2:
                            severity = "critical"
                            notes.append(
                                f"ปี พ.ศ. ผิดปกติ ({to_thai_digits(str(yr))}) — ตรวจสอบว่าพิมพ์ ๐/๖ หรือ ๕/๙ สลับหรือไม่"
                            )

                if category in ("year", "order_no", "case_no"):
                    is_statute_year = category == "year" and any(
                        kw in ctx
                        for kw in (
                            "พระราชบัญญัติ", "ประมวลกฎหมาย", "พระราชกฤษฎีกา",
                            "กฎกระทรวง", "กฎ ก.พ.", "กฎ ก.ตร.", "ระเบียบ", "ประกาศ", "รัฐธรรมนูญ",
                        )
                    )
                    min_valid_yr = 2450 if is_statute_year else 2520
                    for y_str in re.findall(r"\b(\d{4})\b", ar):
                        yr = int(y_str)
                        if (2400 <= yr < min_valid_yr) or yr > expected_year_be + 2:
                            severity = "critical"
                            notes.append(
                                f"ปี พ.ศ. ผิดปกติ ({to_thai_digits(str(yr))}) — อาจสับสนเลข ๐/๖ หรือ ๕/๙"
                            )

                # Flag OCR low confidence or confusing Thai glyphs (๕/๙, ๐/๖) when conf < 0.95
                thai_val = to_thai_digits(raw_val)
                if conf < 0.90:
                    if severity != "critical":
                        severity = "warning"
                    notes.append(f"ความมั่นใจ OCR ต่ำ ({conf*100:.1f}%) โปรดตรวจเทียบภาพ PDF ต้นฉบับ")
                elif conf < 0.95 and any(ch in thai_val for ch in ("๕", "๙", "๐", "๖")):
                    if severity == "info":
                        severity = "warning"
                    notes.append(f"มีเลขเสี่ยงเพี้ยน (๕/๙ หรือ ๐/๖) ที่ความมั่นใจ {conf*100:.1f}% โปรดตรวจยืนยัน")

                items.append({
                    "page_no": pno,
                    "category": category,
                    "raw_value": raw_val,
                    "normalized_thai": thai_val,
                    "context": ctx,
                    "line_confidence": round(conf, 4),
                    "severity": severity,
                    "note": " · ".join(notes),
                    "verified": 0,
                })

        # OpenThai 2.2 -> 2.3 isolated-digit guard: catch single-char lookalikes after numeric Thai labels
        iso_re = re.compile(
            r"((?:หมู่ที่|ครั้งที่|ข้อ|มาตรา|ลำดับที่|ฉบับที่|ชุดที่|หน้า)\s+[ไวอZlIOSB])(?=\s|$|[.,/)])"
        )
        for m in iso_re.finditer(text):
            raw_val = re.sub(r"\s+", " ", m.group(1)).strip()
            key = ("ocr_digit_misread", m.start())
            if key in seen_in_page or not raw_val:
                continue
            seen_in_page.add(key)
            ctx = re.sub(r"\s+", " ", text[max(0, m.start() - 28): min(len(text), m.end() + 28)]).strip()
            conf = _lookup_line_confidence(raw_val, lines)
            items.append({
                "page_no": pno,
                "category": "statute",
                "raw_value": raw_val,
                "normalized_thai": to_thai_digits(raw_val),
                "context": ctx,
                "line_confidence": round(conf, 4),
                "severity": "critical",
                "note": "สงสัย OCR อ่านตัวเลขเดี่ยวเพี้ยนเป็นตัวอักษร (เช่น ไ/ว/อ/O/Z แทนตัวเลข) โปรดตรวจเทียบภาพ PDF ต้นฉบับ",
                "verified": 0,
            })

    return items


def detect_cross_doc_discrepancies(
    all_case_audits: list[dict[str, Any]],
    doc_titles: dict[str, str],
) -> list[dict[str, Any]]:
    """
    Compare order numbers & case numbers across documents in the same case.
    Flags pairs sharing the same year & length that differ by exactly 1 digit (likely typo/OCR slip).
    """
    discrepancies: list[dict[str, Any]] = []
    by_year_cat: dict[tuple[str, str], list[tuple[str, str, dict[str, Any]]]] = {}

    for a in all_case_audits:
        if a["category"] not in ("order_no", "case_no", "letter_no"):
            continue
        ar = to_arabic_digits(a["raw_value"])
        m = re.search(r"(\d+)/(\d{2,4})", ar)
        if not m:
            continue
        num_part, year_part = m.group(1), m.group(2)
        by_year_cat.setdefault((a["category"], year_part), []).append((num_part, a["doc_id"], a))

    seen_pairs: set[tuple[str, str, str]] = set()
    for (cat, yr), entries in by_year_cat.items():
        for i in range(len(entries)):
            n1, d1, a1 = entries[i]
            for j in range(i + 1, len(entries)):
                n2, d2, a2 = entries[j]
                if d1 == d2 or n1 == n2 or len(n1) != len(n2) or len(n1) < 2:
                    continue
                diffs = sum(c1 != c2 for c1, c2 in zip(n1, n2))
                if diffs == 1:
                    pair_key = (cat, min(n1, n2), max(n1, n2))
                    if pair_key in seen_pairs:
                        continue
                    seen_pairs.add(pair_key)
                    discrepancies.append({
                        "category": cat,
                        "value_a": to_thai_digits(f"{n1}/{yr}"),
                        "doc_a": doc_titles.get(d1, d1),
                        "page_a": a1["page_no"],
                        "value_b": to_thai_digits(f"{n2}/{yr}"),
                        "doc_b": doc_titles.get(d2, d2),
                        "page_b": a2["page_no"],
                        "message": (
                            f"เลขต่างกัน ๑ หลักระหว่างเอกสาร: {to_thai_digits(f'{n1}/{yr}')} "
                            f"({doc_titles.get(d1, '')} หน้า {to_thai_digits(str(a1['page_no']))}) "
                            f"กับ {to_thai_digits(f'{n2}/{yr}')} "
                            f"({doc_titles.get(d2, '')} หน้า {to_thai_digits(str(a2['page_no']))})"
                        ),
                    })
    return discrepancies
