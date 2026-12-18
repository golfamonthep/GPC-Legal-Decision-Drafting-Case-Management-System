# -*- coding: utf-8 -*-
"""
Chronological Official ก.พ.ค.ตร. Decision Draft Composer (Incremental & Non-Destructive).
Formats uploaded PDFs (Slots 1–6, multi-respondent, multi-round) into official ก.พ.ค.ตร. prose
and appends new documents to the draft without overwriting human-edited blocks.
"""
from __future__ import annotations

import re
from typing import Any

from .db import DEFAULT_COMMITTEE_MEMBERS, SLOT_CATALOG, Database
from .proofreader import normalize_thai_text, to_thai_digits

COURT_RIGHT_STANDARD_TEXT = (
    "ทั้งนี้ หากผู้ร้องทุกข์ไม่พอใจในผลการพิจารณาของ ก.พ.ค.ตร. มีสิทธิอุทธรณ์ต่อศาลปกครองสูงสุด "
    "โดยวิธีการยื่นฟ้องต่อพนักงานเจ้าหน้าที่ของศาลหรือยื่นฟ้องโดยส่งทางไปรษณีย์ลงทะเบียน"
    "ภายในระยะเวลาเก้าสิบวันนับแต่วันที่ได้รับแจ้งผลการพิจารณา"
)


def _resolve_respondent_label(case_data: dict[str, Any], doc: dict[str, Any]) -> str:
    respondents = case_data.get("respondents") or []
    multi = len(respondents) > 1
    r_idx = int(doc.get("respondent_index") or 1)
    r_name = (doc.get("respondent_name") or "").strip()

    if not r_name and 1 <= r_idx <= len(respondents):
        r_name = (respondents[r_idx - 1].get("name") or "").strip()

    suffix = f"คู่กรณีในการร้องทุกข์ที่ {to_thai_digits(str(r_idx))}" if multi else "คู่กรณีในการร้องทุกข์"
    if r_name:
        if "คู่กรณีในการร้องทุกข์" in r_name:
            return r_name
        return f"{r_name} {suffix}"
    return suffix


def _resolve_representative(case_data: dict[str, Any], doc: dict[str, Any]) -> str:
    rep = (doc.get("representative_name") or "").strip()
    if rep:
        return rep
    respondents = case_data.get("respondents") or []
    r_idx = int(doc.get("respondent_index") or 1)
    if 1 <= r_idx <= len(respondents):
        return (respondents[r_idx - 1].get("representative") or "").strip()
    return ""


def _split_paragraphs(text: str) -> list[str]:
    clean = normalize_thai_text(text)
    if not clean:
        return []
    parts = [p.strip() for p in re.split(r"\n\s*\n", clean) if p.strip()]
    if len(parts) == 1 and "\n" in parts[0]:
        # Keep intentional numbered/bulleted lines as separate paragraphs
        lines = [ln.strip() for ln in parts[0].split("\n") if ln.strip()]
        merged: list[str] = []
        num_start_re = re.compile(r"^(?:[\d๐-๙]+[.)]\s*|\([\d๐-๙]+\)\s*|ข้อ\s*[\d๐-๙]+|จึง(?:ขอ|มีความประสงค์)|ขอให้)")
        for ln in lines:
            if not merged or num_start_re.match(ln):
                merged.append(ln)
            else:
                merged[-1] = f"{merged[-1]} {ln}"
        return merged
    return parts


def _join_with_lead_in(lead_in: str, body_text: str) -> str:
    paras = _split_paragraphs(body_text)
    if not paras:
        return lead_in.strip()
    first = paras[0]
    # Avoid duplicating lead-in if user already typed 'สรุปความได้ว่า' at start of body
    if first.startswith("สรุปความได้ว่า"):
        first = first[len("สรุปความได้ว่า"):].strip()
    out = [f"{lead_in.rstrip()} {first}".strip()]
    out.extend(paras[1:])
    return "\n\n".join(out)


def format_document_block_text(case_data: dict[str, Any], doc: dict[str, Any]) -> tuple[str, str]:
    """
    Build (block_title, official_thai_prose) matching the real ก.พ.ค.ตร. decision format.
    Uses Thai numerals consistently throughout the generated prose.
    """
    slot = doc.get("slot_type", "complaint")
    round_no = int(doc.get("round_no") or 1)
    round_th = to_thai_digits(str(round_no))
    doc_date = to_thai_digits((doc.get("doc_date_text") or "").strip())
    doc_no = to_thai_digits((doc.get("doc_number") or "").strip())
    verb = (doc.get("verb_style") or "โต้แย้ง").strip()
    if verb not in ("โต้แย้ง", "คัดค้าน"):
        verb = "โต้แย้ง"

    body = (doc.get("edited_text") or doc.get("cleaned_text") or doc.get("raw_text") or "").strip()
    body = to_thai_digits(body)

    date_clause = f"มีหนังสือลงวันที่ {doc_date} " if doc_date else ""
    if doc_no and doc_date:
        date_clause = f"มีหนังสือที่ {doc_no} ลงวันที่ {doc_date} "
    elif doc_no:
        date_clause = f"มีหนังสือที่ {doc_no} "

    if slot == "complaint":
        pos = to_thai_digits((case_data.get("petitioner_position") or "").strip())
        if round_no <= 1:
            # Avoid repeating petitioner position clause if body already begins with it
            body_starts_pos = body.startswith("ผู้ร้องทุกข์ดำรงตำแหน่ง") or body.startswith("ผู้ร้องทุกข์ ดำรงตำแหน่ง")
            if body_starts_pos:
                lead = f"ผู้ร้องทุกข์{date_clause}ร้องทุกข์ต่อ ก.พ.ค.ตร. สรุปความได้ว่า"
            else:
                pos_clause = f"ดำรงตำแหน่ง {pos} " if pos else ""
                lead = f"ผู้ร้องทุกข์{pos_clause}{date_clause}ร้องทุกข์ต่อ ก.พ.ค.ตร. สรุปความได้ว่า"
            title = "คำร้องทุกข์"
        else:
            lead = f"ผู้ร้องทุกข์{date_clause}ร้องทุกข์เพิ่มเติม (ครั้งที่ {round_th}) สรุปความได้ว่า"
            title = f"คำร้องทุกข์เพิ่มเติม (ครั้งที่ {round_th})"
        return title, _join_with_lead_in(lead, body)

    r_label = to_thai_digits(_resolve_respondent_label(case_data, doc))
    rep = to_thai_digits(_resolve_representative(case_data, doc))
    rep_clause = f"โดย{rep} " if rep else ""

    if slot == "response_1":
        lead = f"{r_label} {rep_clause}{date_clause}แก้คำร้องทุกข์สรุปความได้ว่า"
        title = f"คำแก้คำร้องทุกข์ — {r_label} (ครั้งที่ ๑)"
        return title, _join_with_lead_in(lead, body)

    if slot == "explanation":
        extra = f"เพิ่มเติม (ครั้งที่ {round_th})" if round_no > 1 else ""
        lead = f"{r_label} {rep_clause}{date_clause}ชี้แจงคำร้องทุกข์{extra} สรุปความได้ว่า"
        title = f"คำชี้แจงคำร้องทุกข์ — {r_label}" + (f" (ครั้งที่ {round_th})" if round_no > 1 else "")
        return title, _join_with_lead_in(lead, body)

    if slot == "rebuttal_1":
        lead = f"ผู้ร้องทุกข์{date_clause}{verb}คำแก้คำร้องทุกข์ของ{r_label} สรุปความได้ว่า"
        title = f"คำ{verb}คำแก้คำร้องทุกข์ของ{r_label}"
        return title, _join_with_lead_in(lead, body)

    if slot == "response_next":
        lead = f"{r_label} {rep_clause}{date_clause}แก้คำร้องทุกข์เพิ่มเติม (ครั้งที่ {round_th}) สรุปความได้ว่า"
        title = f"คำแก้คำร้องทุกข์เพิ่มเติม — {r_label} (ครั้งที่ {round_th})"
        return title, _join_with_lead_in(lead, body)

    # rebuttal_next
    lead = f"ผู้ร้องทุกข์{date_clause}{verb}คำแก้คำร้องทุกข์เพิ่มเติมของ{r_label} (ครั้งที่ {round_th}) สรุปความได้ว่า"
    title = f"คำ{verb}คำแก้คำร้องทุกข์เพิ่มเติมของ{r_label} (ครั้งที่ {round_th})"
    return title, _join_with_lead_in(lead, body)


def _actor_of_slot(slot_type: str) -> str:
    return SLOT_CATALOG.get(slot_type, {}).get("actor", "ผู้ร้องทุกข์")


def append_document_to_draft(
    db: Database,
    case_id: str,
    doc_id: str,
    replace_existing: bool = False,
) -> dict[str, Any]:
    """
    Append a verified document to the case draft WITHOUT modifying any previously
    appended or human-edited (is_locked=1) blocks. Automatically inserts official
    ก.พ.ค.ตร. procedural transition sentences when actors alternate.
    """
    case_data = db.get_case(case_id)
    if not case_data:
        raise ValueError("ไม่พบงานสำนวนนี้ในฐานข้อมูล")
    doc = db.get_document(doc_id)
    if not doc or doc["case_id"] != case_id:
        raise ValueError("ไม่พบเอกสารนี้ในสำนวน")

    title, formatted_content = format_document_block_text(case_data, doc)
    existing_blocks = db.list_draft_blocks(case_id)

    # Check if already present in draft
    existing_doc_block = next(
        (b for b in existing_blocks if b.get("document_id") == doc_id and b.get("block_type") == "doc_section"),
        None,
    )
    if existing_doc_block:
        if not replace_existing:
            return {
                "action": "already_in_draft",
                "block": existing_doc_block,
                "blocks": existing_blocks,
                "message": "เอกสารนี้อยู่ในฉบับร่างแล้ว (กดอัปเดตเฉพาะเอกสารนี้หากต้องการแทนที่)",
            }
        updated = db.update_draft_block(
            existing_doc_block["id"],
            title=title,
            content=formatted_content,
            is_locked=False,
        )
        db.update_document(doc_id, {"is_in_draft": 1})
        return {
            "action": "updated",
            "block": updated,
            "blocks": db.list_draft_blocks(case_id),
            "message": "อัปเดตข้อความของเอกสารนี้ในฉบับร่างแล้ว (ส่วนอื่นคงเดิม)",
        }

    # Determine automatic procedural intro / transition blocks right before appending
    inserted_helpers: list[dict[str, Any]] = []
    slot = doc["slot_type"]
    respondents = case_data.get("respondents") or []

    # Find last document block already in draft to check actor handoff
    last_doc_block = None
    for b in reversed(existing_blocks):
        if b.get("block_type") == "doc_section" and b.get("document_id"):
            last_doc_block = b
            break
    last_block = existing_blocks[-1] if existing_blocks else None

    # 1. Multi-respondent lead sentence before first response_1 block
    if slot == "response_1" and len(respondents) > 1:
        has_multi_intro = any(b.get("block_type") == "multi_respondent_intro" for b in existing_blocks)
        if not has_multi_intro:
            inserted_helpers.append(
                db.create_draft_block(
                    case_id=case_id,
                    block_type="multi_respondent_intro",
                    title="ข้อความนำคำแก้คำร้องทุกข์ (หลายคู่กรณี)",
                    content="คู่กรณีในการร้องทุกข์ ทำคำแก้คำร้องทุกข์ ดังนี้",
                    document_id=None,
                )
            )

    # 2. Official procedural notice transition between opposing actors
    if last_doc_block and (not last_block or last_block.get("block_type") != "transition"):
        prev_doc = db.get_document(last_doc_block["document_id"])
        if prev_doc:
            prev_slot = prev_doc["slot_type"]
            prev_actor = _actor_of_slot(prev_slot)
            curr_actor = _actor_of_slot(slot)
            if prev_actor == "คู่กรณี" and curr_actor == "ผู้ร้องทุกข์":
                if prev_slot == "explanation":
                    trans_text = "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำชี้แจงคำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ"
                elif prev_slot == "response_next":
                    trans_text = "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์เพิ่มเติมให้ผู้ร้องทุกข์ทราบ"
                else:
                    trans_text = "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ"
                inserted_helpers.append(
                    db.create_draft_block(
                        case_id=case_id,
                        block_type="transition",
                        title="กระบวนพิจารณาส่งสำเนาให้ผู้ร้องทุกข์ทราบ",
                        content=trans_text,
                        document_id=None,
                    )
                )
            elif prev_actor == "ผู้ร้องทุกข์" and curr_actor == "คู่กรณี" and prev_slot in ("rebuttal_1", "rebuttal_next"):
                verb_prev = (prev_doc.get("verb_style") or "โต้แย้ง").strip()
                trans_text = f"กรรมการเจ้าของสำนวนได้ส่งสำเนาคำ{verb_prev}คำแก้คำร้องทุกข์ให้คู่กรณีในการร้องทุกข์ทราบ"
                inserted_helpers.append(
                    db.create_draft_block(
                        case_id=case_id,
                        block_type="transition",
                        title="กระบวนพิจารณาส่งสำเนาให้คู่กรณีทราบ",
                        content=trans_text,
                        document_id=None,
                    )
                )

    new_block = db.create_draft_block(
        case_id=case_id,
        block_type="doc_section",
        title=title,
        content=formatted_content,
        document_id=doc_id,
        is_locked=False,
    )
    db.update_document(doc_id, {"is_in_draft": 1})

    return {
        "action": "appended",
        "block": new_block,
        "helper_blocks": inserted_helpers,
        "blocks": db.list_draft_blocks(case_id),
        "message": "นำเอกสารต่อท้ายฉบับร่างเรียบร้อยแล้ว (ข้อมูลเดิมที่จัดทำไว้ยังคงอยู่ครบ)",
    }


def assemble_full_preview_model(
    case_data: dict[str, Any],
    blocks: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Single source of truth shared between the Live A4 Web Preview and the Official DOCX Exporter.
    Strictly intake + structural skeleton ONLY (no legal discretion/judgment fabricated).
    """
    black_no = to_thai_digits((case_data.get("black_number") or "......../๒๕๖๙").strip())
    if not black_no.startswith("รท."):
        black_display = f"เรื่องดำที่ รท.{black_no}"
    else:
        black_display = f"เรื่องดำที่ {black_no}"

    red_no = to_thai_digits((case_data.get("red_number") or "").strip())
    if red_no:
        red_display = f"เรื่องแดงที่ {red_no}" if red_no.startswith("รท.") else f"เรื่องแดงที่ รท.{red_no}"
    else:
        year_be = to_thai_digits((case_data.get("decision_year_be") or "๒๕๖๙").strip())
        red_display = f"เรื่องแดงที่ รท. ......./{year_be}"

    month_txt = (case_data.get("decision_month_text") or "....................").strip()
    year_be = to_thai_digits((case_data.get("decision_year_be") or "๒๕๖๙").strip())
    date_line = f"วันที่ ........ เดือน {month_txt} พุทธศักราช {year_be}"

    respondents = case_data.get("respondents") or []
    respondent_lines: list[dict[str, str]] = []
    if len(respondents) > 1:
        for idx, r in enumerate(respondents, start=1):
            nm = to_thai_digits((r.get("name") or "").strip())
            respondent_lines.append({
                "name": f"{nm}  ที่ {to_thai_digits(str(idx))}",
                "role": "คู่กรณีในการร้องทุกข์" if idx == len(respondents) else "",
            })
    elif len(respondents) == 1:
        nm = to_thai_digits((respondents[0].get("name") or "").strip())
        respondent_lines.append({"name": nm, "role": "คู่กรณีในการร้องทุกข์"})
    else:
        respondent_lines.append({"name": "[ระบุคู่กรณีในการร้องทุกข์]", "role": "คู่กรณีในการร้องทุกข์"})

    subject_raw = to_thai_digits((case_data.get("subject") or "[ระบุเรื่องที่ร้องทุกข์]").strip())
    meeting_no = to_thai_digits((case_data.get("meeting_no") or "......../๒๕๖๙").strip())
    meeting_date = to_thai_digits((case_data.get("meeting_date_text") or "........................................").strip())

    # Flatten body blocks into paragraphs while preserving Thai numerals
    narrative_blocks = []
    for b in blocks:
        paras = [to_thai_digits(p) for p in _split_paragraphs(b.get("content") or "")]
        narrative_blocks.append({
            "id": b["id"],
            "block_type": b["block_type"],
            "title": b.get("title") or "",
            "is_locked": bool(b.get("is_locked")),
            "paragraphs": paras,
        })

    members = case_data.get("committee_members") or list(DEFAULT_COMMITTEE_MEMBERS)

    return {
        "header": {
            "heading": "คำวินิจฉัย",
            "black_display": black_display,
            "red_display": red_display,
            "committee_title": "คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ",
            "date_line": date_line,
            "petitioner_name": to_thai_digits((case_data.get("petitioner_name") or "").strip()),
            "petitioner_role": "ผู้ร้องทุกข์",
            "respondents": respondent_lines,
            "subject": subject_raw,
        },
        "narrative_blocks": narrative_blocks,
        "closing_skeleton": {
            "meeting_line": (
                f"คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ (ก.พ.ค.ตร.) "
                f"ได้พิจารณาวินิจฉัยเรื่องร้องทุกข์นี้ ในการประชุมครั้งที่ {meeting_no} เมื่อวันที่ {meeting_date}"
            ),
            "issues_placeholder": (
                "มีประเด็นที่จะต้องวินิจฉัยพร้อมด้วยเหตุผลในการวินิจฉัย "
                "ในประเด็นอำนาจของ ก.พ.ค.ตร. เกี่ยวกับเงื่อนไขในการร้องทุกข์และที่เป็นเนื้อหาของเรื่องร้องทุกข์ตามลำดับ ดังนี้"
            ),
            "law_placeholder": "พิเคราะห์แล้วเห็นว่า [เว้นไว้ให้นิติกร/กรรมการจัดทำข้อกฎหมายและหลักเกณฑ์ที่เกี่ยวข้อง]",
            "fact_placeholder": "พิจารณาแล้วเห็นว่า [เว้นไว้ให้นิติกร/กรรมการจัดทำข้อเท็จจริงและเหตุผลประกอบดุลยพินิจ]",
            "verdict_placeholder": "จึงวินิจฉัย [เว้นไว้ให้นิติกร/กรรมการระบุผลคำวินิจฉัย]",
            "court_right": COURT_RIGHT_STANDARD_TEXT,
            "committee_members": members,
        },
    }
