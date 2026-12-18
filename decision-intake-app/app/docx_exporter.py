# -*- coding: utf-8 -*-
"""
Official ก.พ.ค.ตร. Decision Word (.docx) Exporter.
Matches real 2568–2569 ก.พ.ค.ตร. decision documents:
- A4 Portrait (21.0 x 29.7 cm), Margins: Left 3.0 cm, Top 2.5 cm, Right 2.2 cm, Bottom 3.2 cm
- Font: TH SarabunPSK 18 pt body, 22 pt bold heading, thaiDistribute, 1.15 line spacing
- Garuda emblem centered at top of Page 1 + Black/Red case numbers aligned right
- Centered header page number (suppressed on Page 1 via different_first_page_header_footer)
- 100% Thai numerals (๐–๙) throughout
"""
from __future__ import annotations

import hashlib
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt

from .db import APP_ROOT, Database
from .draft_composer import assemble_full_preview_model
from .proofreader import to_thai_digits

FONT_NAME = "TH SarabunPSK"
GARUDA_PATH = APP_ROOT / "assets" / "garuda.png"


def _set_run_font(run, size_pt: float = 18.0, bold: bool = False, italic: bool = False) -> None:
    run.font.name = FONT_NAME
    run.font.size = Pt(size_pt)
    run.bold = bold
    run.italic = italic
    rPr = run._r.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:ascii"), FONT_NAME)
    rFonts.set(qn("w:hAnsi"), FONT_NAME)
    rFonts.set(qn("w:cs"), FONT_NAME)
    rFonts.set(qn("w:eastAsia"), FONT_NAME)
    szCs = rPr.find(qn("w:szCs"))
    if szCs is None:
        szCs = OxmlElement("w:szCs")
        rPr.append(szCs)
    szCs.set(qn("w:val"), str(int(size_pt * 2)))


def _set_thai_distribute(paragraph) -> None:
    pPr = paragraph._p.get_or_add_pPr()
    jc = pPr.find(qn("w:jc"))
    if jc is None:
        jc = OxmlElement("w:jc")
        pPr.append(jc)
    jc.set(qn("w:val"), "thaiDistribute")


def _remove_table_borders(table) -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def _add_page_number_field(paragraph) -> None:
    """Insert Word PAGE field formatted with TH SarabunPSK 16 pt centered."""
    run = paragraph.add_run()
    _set_run_font(run, size_pt=16.0)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE \\* thai1 "
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin)
    run._r.append(instr)
    run._r.append(fld_sep)
    run._r.append(fld_end)


def _add_body_paragraph(
    doc: Document,
    text: str,
    indent_cm: float = 1.25,
    space_before: float = 0.0,
    space_after: float = 4.0,
    bold: bool = False,
    italic: bool = False,
    distribute: bool = True,
) -> Any:
    p = doc.add_paragraph()
    if distribute:
        _set_thai_distribute(p)
    p.paragraph_format.first_line_indent = Cm(indent_cm)
    p.paragraph_format.line_spacing = 1.15
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.space_after = Pt(space_after)
    run = p.add_run(to_thai_digits(text))
    _set_run_font(run, size_pt=18.0, bold=bold, italic=italic)
    return p


def build_decision_docx_bytes(
    case_data: dict[str, Any],
    blocks: list[dict[str, Any]],
    output_path: Path | str,
) -> Path:
    """Render the official ก.พ.ค.ตร. decision draft to a .docx file at output_path."""
    model = assemble_full_preview_model(case_data, blocks)
    hdr = model["header"]
    closing = model["closing_skeleton"]

    doc = Document()

    # Configure default Normal style to TH SarabunPSK 18 pt
    normal_style = doc.styles["Normal"]
    normal_style.font.name = FONT_NAME
    normal_style.font.size = Pt(18)
    rPr = normal_style.element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    for attr in ("ascii", "hAnsi", "cs", "eastAsia"):
        rFonts.set(qn(f"w:{attr}"), FONT_NAME)

    # Page Setup — A4 Portrait with exact verified official ก.พ.ค.ตร. margins
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.left_margin = Cm(3.0)
    section.right_margin = Cm(2.2)
    section.top_margin = Cm(2.5)
    section.bottom_margin = Cm(3.2)
    section.header_distance = Cm(1.0)
    section.footer_distance = Cm(1.5)
    section.different_first_page_header_footer = True

    # Running Header (Page 2+): centered Thai page number
    header_p = section.header.paragraphs[0]
    header_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _add_page_number_field(header_p)

    # --- Top Block: Garuda Emblem + คำวินิจฉัย (center) + เรื่องดำ/เรื่องแดง (right) ---
    top_tbl = doc.add_table(rows=1, cols=3)
    top_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _remove_table_borders(top_tbl)
    col_widths = [Cm(4.5), Cm(5.3), Cm(6.0)]
    for i, w in enumerate(col_widths):
        top_tbl.columns[i].width = w
        top_tbl.rows[0].cells[i].width = w
        top_tbl.rows[0].cells[i].vertical_alignment = WD_ALIGN_VERTICAL.TOP

    # Center cell: Garuda + คำวินิจฉัย
    c_mid = top_tbl.rows[0].cells[1]
    p_mid = c_mid.paragraphs[0]
    p_mid.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_mid.paragraph_format.space_before = Pt(0)
    p_mid.paragraph_format.space_after = Pt(2)
    if GARUDA_PATH.exists():
        p_mid.add_run().add_picture(str(GARUDA_PATH), height=Cm(2.7))
    p_title = c_mid.add_paragraph()
    p_title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_title.paragraph_format.space_before = Pt(2)
    p_title.paragraph_format.space_after = Pt(0)
    r_title = p_title.add_run(hdr["heading"])
    _set_run_font(r_title, size_pt=22.0, bold=True)

    # Right cell: เรื่องดำที่ / เรื่องแดงที่
    c_right = top_tbl.rows[0].cells[2]
    p_blk = c_right.paragraphs[0]
    p_blk.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_blk.paragraph_format.space_before = Pt(28)
    p_blk.paragraph_format.space_after = Pt(2)
    _set_run_font(p_blk.add_run(hdr["black_display"]), size_pt=18.0, bold=False)

    p_red = c_right.add_paragraph()
    p_red.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_red.paragraph_format.space_before = Pt(0)
    p_red.paragraph_format.space_after = Pt(0)
    _set_run_font(p_red.add_run(hdr["red_display"]), size_pt=18.0, bold=False)

    # --- Committee Name & Date ---
    p_comm = doc.add_paragraph()
    p_comm.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_comm.paragraph_format.space_before = Pt(4)
    p_comm.paragraph_format.space_after = Pt(4)
    _set_run_font(p_comm.add_run(hdr["committee_title"]), size_pt=18.0, bold=True)

    p_date = doc.add_paragraph()
    p_date.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_date.paragraph_format.space_before = Pt(0)
    p_date.paragraph_format.space_after = Pt(12)
    _set_run_font(p_date.add_run(hdr["date_line"]), size_pt=18.0)

    # --- Party Block (Borderless 2-Column Table matching official ก.พ.ค.ตร. layout) ---
    party_tbl = doc.add_table(rows=2 + len(hdr["respondents"]), cols=2)
    party_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _remove_table_borders(party_tbl)
    p_widths = [Cm(10.8), Cm(5.0)]

    def _fill_party_row(row_idx: int, left_txt: str, right_txt: str, left_indent_cm: float = 1.6, bold_left: bool = False):
        row = party_tbl.rows[row_idx]
        for ci, w in enumerate(p_widths):
            row.cells[ci].width = w
        pl = row.cells[0].paragraphs[0]
        pl.paragraph_format.left_indent = Cm(left_indent_cm)
        pl.paragraph_format.space_before = Pt(2)
        pl.paragraph_format.space_after = Pt(2)
        pl.paragraph_format.line_spacing = 1.1
        _set_run_font(pl.add_run(left_txt), size_pt=18.0, bold=bold_left)

        pr = row.cells[1].paragraphs[0]
        pr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        pr.paragraph_format.space_before = Pt(2)
        pr.paragraph_format.space_after = Pt(2)
        pr.paragraph_format.line_spacing = 1.1
        _set_run_font(pr.add_run(right_txt), size_pt=18.0)

    _fill_party_row(0, hdr["petitioner_name"], hdr["petitioner_role"])
    _fill_party_row(1, "ระหว่าง", "", left_indent_cm=0.0, bold_left=True)
    for i, resp in enumerate(hdr["respondents"]):
        _fill_party_row(2 + i, resp["name"], resp["role"])

    # --- Subject Line (เรื่อง ...) ---
    p_subj = doc.add_paragraph()
    _set_thai_distribute(p_subj)
    p_subj.paragraph_format.space_before = Pt(12)
    p_subj.paragraph_format.space_after = Pt(10)
    p_subj.paragraph_format.line_spacing = 1.15
    _set_run_font(p_subj.add_run("เรื่อง  "), size_pt=18.0, bold=True)
    _set_run_font(p_subj.add_run(hdr["subject"]), size_pt=18.0)

    # --- Chronological Narrative Blocks (Documents 1–6 + Procedural Transitions) ---
    if not model["narrative_blocks"]:
        _add_body_paragraph(
            doc,
            "[ยังไม่มีเอกสารที่นำเข้าสู่ฉบับร่าง กรุณาอัปโหลดไฟล์ PDF และกดนำเข้าต่อท้ายฉบับร่าง]",
            italic=True,
        )
    else:
        for blk in model["narrative_blocks"]:
            is_trans = blk["block_type"] in ("transition", "multi_respondent_intro")
            for p_idx, para_txt in enumerate(blk["paragraphs"]):
                _add_body_paragraph(
                    doc,
                    para_txt,
                    indent_cm=1.25,
                    space_before=6.0 if (p_idx == 0 and not is_trans) else 2.0,
                    space_after=4.0,
                )

    # --- Closing Skeleton (Structure ONLY — Zero Discretion Fabricated) ---
    _add_body_paragraph(doc, closing["meeting_line"], indent_cm=1.25, space_before=12.0, space_after=6.0)
    _add_body_paragraph(doc, closing["issues_placeholder"], indent_cm=1.25, space_before=4.0, space_after=6.0)
    _add_body_paragraph(doc, closing["law_placeholder"], indent_cm=1.25, space_before=4.0, space_after=6.0, italic=True)
    _add_body_paragraph(doc, closing["fact_placeholder"], indent_cm=1.25, space_before=4.0, space_after=6.0, italic=True)
    _add_body_paragraph(doc, closing["verdict_placeholder"], indent_cm=1.25, space_before=6.0, space_after=8.0, bold=True)
    _add_body_paragraph(doc, closing["court_right"], indent_cm=1.25, space_before=4.0, space_after=18.0)

    # --- Official 7-Commissioner Signature Block ---
    sig_tbl = doc.add_table(rows=len(closing["committee_members"]), cols=2)
    sig_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _remove_table_borders(sig_tbl)
    s_widths = [Cm(10.5), Cm(5.3)]
    for idx, mem in enumerate(closing["committee_members"]):
        row = sig_tbl.rows[idx]
        for ci, w in enumerate(s_widths):
            row.cells[ci].width = w
        c0 = row.cells[0]
        p_name = c0.paragraphs[0]
        p_name.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_name.paragraph_format.space_before = Pt(28)
        p_name.paragraph_format.space_after = Pt(0)
        p_name.paragraph_format.line_spacing = 1.05
        _set_run_font(p_name.add_run(mem.get("name", "")), size_pt=18.0)

        p_role = c0.add_paragraph()
        p_role.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_role.paragraph_format.space_before = Pt(0)
        p_role.paragraph_format.space_after = Pt(4)
        p_role.paragraph_format.line_spacing = 1.05
        _set_run_font(p_role.add_run(mem.get("role", "")), size_pt=18.0)

        extra = (mem.get("extra") or "").strip()
        p_ext = row.cells[1].paragraphs[0]
        p_ext.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p_ext.paragraph_format.space_before = Pt(28)
        p_ext.paragraph_format.space_after = Pt(0)
        if extra:
            _set_run_font(p_ext.add_run(extra), size_pt=18.0)

    out_p = Path(output_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out_p))
    return out_p


def export_case_to_docx(db: Database, case_id: str) -> dict[str, Any]:
    """Generate and persist a versioned .docx export for a case, logging audit metadata."""
    case_data = db.get_case(case_id)
    if not case_data:
        raise ValueError("ไม่พบงานสำนวนที่ต้องการส่งออก")
    blocks = db.list_draft_blocks(case_id)
    audits = db.list_numeric_audits(case_id=case_id)
    unverified_alerts = sum(
        1 for a in audits if not a["verified"] and a["severity"] in ("critical", "warning")
    )

    safe_name = re.sub(r'[\\/:*?"<>|\s]+', "_", case_data["petitioner_name"]).strip("_")[:48] or case_id
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"ร่างคำวินิจฉัย_{safe_name}_{stamp}.docx"
    out_path = db.exports_dir / filename

    build_decision_docx_bytes(case_data, blocks, out_path)
    raw_bytes = out_path.read_bytes()
    sha = hashlib.sha256(raw_bytes).hexdigest()

    rec = db.record_export(
        case_id=case_id,
        filename=filename,
        stored_path=str(out_path),
        sha256=sha,
        block_count=len(blocks),
        unverified_numbers=unverified_alerts,
    )
    return {
        "export": rec,
        "path": out_path,
        "filename": filename,
        "bytes": raw_bytes,
    }
