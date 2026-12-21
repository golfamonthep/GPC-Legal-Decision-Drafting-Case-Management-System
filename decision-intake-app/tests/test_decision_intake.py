# -*- coding: utf-8 -*-
"""Comprehensive end-to-end test suite for GPC Decision Intake & Drafting Support App."""
from __future__ import annotations

import io
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from app.db import Database
from app.docx_exporter import export_case_to_docx
from app.draft_composer import append_document_to_draft
from app.ocr_engine import is_clean_thai_text_layer, process_document_file, resolve_model_dir
from app.proofreader import (
    apply_safe_fixes,
    clean_document_body,
    detect_cross_doc_discrepancies,
    extract_doc_metadata,
    extract_numeric_audits,
    proofread_text,
    to_thai_digits,
)
from app.server import create_server


def _build_multipart(fields: dict[str, str], file_field: str, filename: str, content: bytes, mime: str) -> tuple[str, bytes]:
    boundary = "----GPCTestBoundary7MA4YWxkTrZu0gW"
    buf = io.BytesIO()
    for k, v in fields.items():
        buf.write(f"--{boundary}\r\n".encode())
        buf.write(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode())
        buf.write(v.encode("utf-8"))
        buf.write(b"\r\n")
    buf.write(f"--{boundary}\r\n".encode())
    buf.write(f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'.encode("utf-8"))
    buf.write(f"Content-Type: {mime}\r\n\r\n".encode())
    buf.write(content)
    buf.write(b"\r\n")
    buf.write(f"--{boundary}--\r\n".encode())
    return f"multipart/form-data; boundary={boundary}", buf.getvalue()


def _make_thai_sample_image(path: Path, lines: list[str]) -> Path:
    """Render a crisp Thai legal sample image using Windows Tahoma/Sarabun for real OpenThai 2.2 OCR testing."""
    img = Image.new("RGB", (1400, 900), "white")
    draw = ImageDraw.Draw(img)
    font = None
    for candidate in (
        r"C:\Windows\Fonts\THSarabunNew.ttf",
        r"C:\Windows\Fonts\thsarabunnew.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
        r"C:\Windows\Fonts\cordia.ttf",
    ):
        if Path(candidate).exists():
            font = ImageFont.truetype(candidate, 40 if "tahoma" in candidate.lower() else 52)
            break
    if font is None:
        font = ImageFont.load_default()
    y = 70
    for ln in lines:
        draw.text((80, y), ln, fill="black", font=font)
        y += 72
    img.save(path, format="PNG")
    return path


class TestProofreaderAndNumericAudit(unittest.TestCase):
    def test_catches_real_gpc_typos_sara_am_and_mixed_digits(self) -> None:
        sample = (
            "พันต\u0e4dารวจเอก สมชาย ร้องทุกข์ต่อคณะกรมการข้าราชการตำรวจ "
            "ปรากฎว่าในการแต่งตั้งวาระประปี 2568 คำแก้คร้องทุกข์ของข้าราชการนตำรวจ "
            "กรรรมการเจ้าของสำนวนได้พิจารณา ที่ ที่ ผู้เหมาะสมสม"
        )
        pr = proofread_text(sample)
        self.assertGreaterEqual(pr["summary"]["typo"], 5)
        self.assertGreaterEqual(pr["summary"]["sara_am"], 1)
        self.assertGreaterEqual(pr["summary"]["digits"], 1)
        self.assertGreaterEqual(pr["summary"]["duplicate"], 1)

        fixed = apply_safe_fixes(sample, convert_thai_digits=True)
        txt = fixed["text"]
        self.assertIn("พันตำรวจเอก", txt)
        self.assertIn("คณะกรรมการข้าราชการตำรวจ", txt)
        self.assertIn("ปรากฏว่า", txt)
        self.assertIn("วาระประจำปี ๒๕๖๘", txt)
        self.assertIn("คำแก้คำร้องทุกข์", txt)
        self.assertIn("ข้าราชการตำรวจ", txt)
        self.assertIn("กรรมการเจ้าของสำนวน", txt)
        self.assertIn("ผู้เหมาะสม", txt)
        self.assertNotIn("ที่ ที่", txt)

    def test_catches_abnormal_year_impossible_date_and_cross_doc_mismatch(self) -> None:
        pages_a = [{
            "page_no": 1,
            "text": (
                "เมื่อวันที่ ๓๐ มกราคม ๒๕๐๘ มีคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๘ "
                "และวันที่ ๓๑ กุมภาพันธ์ ๒๕๖๙ อาวุโสลำดับที่ ๕๙ จำนวน ๙ ราย"
            ),
            "lines": [
                {"text": "อาวุโสลำดับที่ ๕๙ จำนวน ๙ ราย", "confidence": 0.86, "row": 1},
            ],
        }]
        audits_a = extract_numeric_audits(pages_a, expected_year_be=2569)
        severities = {a["raw_value"]: a["severity"] for a in audits_a}

        # Year ๒๕๐๘ (0 swapped for 6) MUST be flagged critical, while historical statute พ.ศ. ๒๕๐๒ MUST NOT!
        pages_statute = [{
            "page_no": 1,
            "text": "ตามพระราชบัญญัติวิธีพิจารณา พ.ศ. ๒๕๐๒ มาตรา ๑๐ แต่มีวาระประจำปี ๒๕๐๘",
            "lines": [],
        }]
        audits_stat = extract_numeric_audits(pages_statute, expected_year_be=2569)
        self.assertFalse(
            any(a["severity"] == "critical" and "๒๕๐๒" in a["raw_value"] for a in audits_stat),
            f"Historical statute year ๒๕๐๒ should not be critical: {audits_stat}",
        )
        self.assertTrue(
            any(a["severity"] == "critical" and "๒๕๐๘" in a["raw_value"] for a in audits_stat),
            f"Abnormal annual round year ๒๕๐๘ MUST be critical: {audits_stat}",
        )

        self.assertTrue(
            any(a["severity"] == "critical" and "๒๕๐๘" in a["raw_value"] for a in audits_a),
            f"Expected critical flag for year ๒๕๐๘, got: {audits_a}",
        )
        # Impossible date 31 Feb MUST be flagged critical!
        self.assertTrue(
            any(a["severity"] == "critical" and "๓๑ กุมภาพันธ์" in a["raw_value"] for a in audits_a),
            f"Expected critical flag for 31 Feb, got: {audits_a}",
        )
        # Low-confidence line with ๕/๙ MUST be flagged warning!
        self.assertTrue(
            any(a["severity"] == "warning" and ("๕๙" in a["raw_value"] or "๙" in a["raw_value"]) for a in audits_a),
            f"Expected warning flag for low-conf ๕/๙, got: {audits_a}",
        )

        # Cross-document 1-digit order mismatch (256/2568 vs 258/2568)
        for a in audits_a:
            a["doc_id"] = "doc_1"
        audits_b = [{
            "doc_id": "doc_2",
            "page_no": 2,
            "category": "order_no",
            "raw_value": "คำสั่ง ตร. ที่ ๒๕๘/๒๕๖๘",
        }]
        discs = detect_cross_doc_discrepancies(
            audits_a + audits_b,
            {"doc_1": "คำร้องทุกข์", "doc_2": "คำแก้คำร้องทุกข์"},
        )
        self.assertEqual(len(discs), 1)
        self.assertIn("๒๕๖/๒๕๖๘", discs[0]["message"])
        self.assertIn("๒๕๘/๒๕๖๘", discs[0]["message"])

    def test_mojibake_pdf_text_layer_guard_and_metadata_extraction(self) -> None:
        garbled = "L G -- -- , tt 4l gntutgtdl,K['e, uttdePrurulL^tdggUoLgL-td nrup mLgnftLsnnu]Gt"
        self.assertFalse(is_clean_thai_text_layer(garbled))

        clean = (
            "บันทึกข้อความ\nส่วนราชการ สำนักงานกำลังพล\nที่ ๐๐๐๙.๒๓๑/๕๖๗๘\n"
            "วันที่ ๔ มีนาคม ๒๕๖๙\n"
            "เรื่อง ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งข้าราชการตำรวจ\n"
            "เรียน ประธานกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ\n"
            "ผู้ร้องทุกข์ดำรงตำแหน่ง รองผู้บังคับการ ตำรวจภูธรจังหวัดสุโขทัย "
            "ขอร้องทุกข์ว่าไม่ได้รับความเป็นธรรมตามคำสั่ง ที่ ๒๕๖/๒๕๖๘\n"
            "- ๑ -\nจึงเรียนมาเพื่อโปรดพิจารณา\n"
        )
        self.assertTrue(is_clean_thai_text_layer(clean))
        meta = extract_doc_metadata(clean)
        self.assertEqual(meta["doc_number"], "๐๐๐๙.๒๓๑/๕๖๗๘")
        self.assertEqual(meta["doc_date_text"], "๔ มีนาคม ๒๕๖๙")
        self.assertEqual(meta["doc_date_sort"], "2026-03-04")
        self.assertIn("ไม่ได้รับความเป็นธรรม", meta["subject"])
        self.assertIn("รองผู้บังคับการ", meta["petitioner_position"])

        trimmed = clean_document_body(clean, trim_boilerplate=True)
        self.assertNotIn("บันทึกข้อความ", trimmed)
        self.assertNotIn("- ๑ -", trimmed)
        self.assertNotIn("จึงเรียนมาเพื่อโปรดพิจารณา", trimmed)
        self.assertIn("ผู้ร้องทุกข์ดำรงตำแหน่ง", trimmed)


class TestEndToEndServerAndDocx(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.tmp.name) / "data"
        self.server, self.db = create_server(host="127.0.0.1", port=0, data_dir=self.data_dir)
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body: bytes | dict | None = None, content_type: str = "application/json"):
        data = None
        headers = {}
        if isinstance(body, dict):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        elif isinstance(body, bytes):
            data = body
            headers["Content-Type"] = content_type
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
            ct = resp.headers.get("Content-Type", "")
            if "application/json" in ct:
                return resp.status, json.loads(raw.decode("utf-8"))
            return resp.status, raw

    def test_real_openthai22_ocr_incremental_append_and_official_18pt_docx(self) -> None:
        # Verify OpenThai 2.2 model exists on this machine
        self.assertTrue(resolve_model_dir().exists())

        # 1. Create a new case with 2 respondents
        st, created = self._req("POST", "/api/cases", {
            "petitioner_name": "พันตำรวจเอก ทดสอบ  ระบบงาน",
            "petitioner_position": "รองผู้บังคับการ ตำรวจภูธรจังหวัดตัวอย่าง",
            "black_number": "๙๙/๒๕๖๙",
            "subject": "ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งข้าราชการตำรวจ วาระประจำปี ๒๕๖๙",
            "decision_month_text": "ธันวาคม",
            "decision_year_be": "๒๕๖๙",
            "respondents": [
                {"name": "คณะกรรมการข้าราชการตำรวจ", "representative": "ผู้บัญชาการสำนักงานคณะกรรมการข้าราชการตำรวจ"},
                {"name": "ผู้บัญชาการตำรวจแห่งชาติ", "representative": "ผู้บัญชาการสำนักงานกำลังพล"},
            ],
        })
        self.assertEqual(st, 201)
        case_id = created["case"]["id"]

        # 2. Upload Box 1 (คำร้องทุกข์) as a rendered Thai legal PNG and run REAL OpenThai 2.2 OCR!
        img1_path = Path(self.tmp.name) / "complaint_01.png"
        _make_thai_sample_image(img1_path, [
            "ลงวันที่ ๔ มีนาคม ๒๕๖๙",
            "ผู้ร้องทุกข์ไม่ได้รับความเป็นธรรมจากการแต่งตั้งตามคำสั่ง ตร. ที่ ๒๕๖/๒๕๖๙",
            "อาวุโสลำดับที่ ๕๙ จึงขอให้ ก.พ.ค.ตร. เพิกถอนคำสั่งดังกล่าว",
        ])
        ct, payload = _build_multipart(
            {"slot_type": "complaint", "round_no": "1", "doc_date_text": "๔ มีนาคม ๒๕๖๙"},
            "file", "คำร้องทุกข์.png", img1_path.read_bytes(), "image/png",
        )
        st, up1 = self._req("POST", f"/api/cases/{case_id}/documents?sync=1", payload, ct)
        self.assertEqual(st, 201)
        doc1_id = up1["document"]["id"]
        self.assertEqual(up1["document"]["ocr_status"], "done")
        self.assertIn("OpenThai 2.2.1", up1["document"]["ocr_engine"])
        self.assertGreater(up1["document"]["avg_confidence"], 0.70)

        # Verify page preview PNG is served over HTTP
        st, png_bytes = self._req("GET", f"/api/pages/{doc1_id}/1.png")
        self.assertEqual(st, 200)
        self.assertTrue(png_bytes.startswith(b"\x89PNG"))

        # Append Box 1 to draft
        st, app1 = self._req("POST", f"/api/cases/{case_id}/draft/append", {"doc_id": doc1_id})
        self.assertEqual(st, 200)
        self.assertEqual(app1["action"], "appended")
        blk1_id = app1["block"]["id"]

        # Human officer edits Box 1 in draft -> MUST lock and NEVER be overwritten by later uploads!
        human_sentinel = "ผู้ร้องทุกข์ดำรงตำแหน่ง รองผู้บังคับการ มีหนังสือลงวันที่ ๔ มีนาคม ๒๕๖๙ [ตรวจทานโดยนิติกรแล้ว]"
        st, edited_blk = self._req("PATCH", f"/api/draft/blocks/{blk1_id}", {"content": human_sentinel})
        self.assertEqual(st, 200)
        self.assertEqual(edited_blk["block"]["is_locked"], 1)

        # 3. Weeks later, Box 2 (คำแก้คำร้องทุกข์ คู่กรณีที่ ๑ ครั้งที่ ๑) arrives
        doc2 = self.db.create_document(
            case_id=case_id,
            slot_type="response_1",
            original_filename="คำแก้_กตร_ครั้งที่1.pdf",
            stored_path=str(self.data_dir / "dummy2.pdf"),
            sha256="abc",
            respondent_index=1,
            respondent_name="คณะกรรมการข้าราชการตำรวจ",
            representative_name="ผู้บัญชาการสำนักงานคณะกรรมการข้าราชการตำรวจ",
            round_no=1,
            doc_date_text="๒๐ มีนาคม ๒๕๖๙",
        )
        self.db.update_document(doc2["id"], {
            "ocr_status": "done",
            "edited_text": "การพิจารณาแต่งตั้งเป็นไปตามมาตรา ๗๘ และกฎ ก.ตร. ทุกประการ",
        })
        st, app2 = self._req("POST", f"/api/cases/{case_id}/draft/append", {"doc_id": doc2["id"]})
        self.assertEqual(st, 200)
        self.assertEqual(app2["action"], "appended")

        # 4. Box 4 (คำโต้แย้งคำแก้คำร้องทุกข์ ของผู้ร้องทุกข์) arrives later
        doc4 = self.db.create_document(
            case_id=case_id,
            slot_type="rebuttal_1",
            original_filename="คำโต้แย้ง_ครั้งที่1.pdf",
            stored_path=str(self.data_dir / "dummy4.pdf"),
            sha256="def",
            respondent_index=1,
            respondent_name="คณะกรรมการข้าราชการตำรวจ",
            round_no=1,
            doc_date_text="๕ เมษายน ๒๕๖๙",
            verb_style="โต้แย้ง",
        )
        self.db.update_document(doc4["id"], {
            "ocr_status": "done",
            "edited_text": "ผู้ร้องทุกข์เห็นว่าข้อมูลผลงานของผู้ร้องทุกข์มิได้ถูกนำเสนอต่อที่ประชุม",
        })
        st, app4 = self._req("POST", f"/api/cases/{case_id}/draft/append", {"doc_id": doc4["id"]})
        self.assertEqual(st, 200)

        # Verify order and NON-DESTRUCTIVE preservation of human-edited Block 1!
        st, bundle = self._req("GET", f"/api/cases/{case_id}")
        blocks = bundle["draft_blocks"]
        texts = [b["content"] for b in blocks]
        self.assertEqual(blocks[0]["content"], human_sentinel)
        self.assertEqual(blocks[0]["is_locked"], 1)
        self.assertTrue(any("คู่กรณีในการร้องทุกข์ ทำคำแก้คำร้องทุกข์ ดังนี้" in t for t in texts))
        self.assertTrue(any("กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ" in t for t in texts))
        self.assertTrue(any("โต้แย้งคำแก้คำร้องทุกข์ของคณะกรรมการข้าราชการตำรวจ คู่กรณีในการร้องทุกข์ที่ ๑" in t for t in texts))

        # 5. Export Official Word (.docx) and verify OOXML anatomy!
        st, docx_bytes = self._req("GET", f"/api/cases/{case_id}/export-docx")
        self.assertEqual(st, 200)
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
            names = zf.namelist()
            self.assertIn("word/media/image1.png", names)  # Garuda emblem embedded
            self.assertIn("word/header1.xml", names)      # Running page number header

            ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
            doc_xml = ET.fromstring(zf.read("word/document.xml"))
            full_text = "".join(t.text or "" for t in doc_xml.findall(".//w:t", ns))

            # Verify exact official elements & sequence
            self.assertIn("คำวินิจฉัย", full_text)
            self.assertIn("เรื่องดำที่ รท.๙๙/๒๕๖๙", full_text)
            self.assertIn("คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ", full_text)
            self.assertIn("ระหว่าง", full_text)
            self.assertIn("คู่กรณีในการร้องทุกข์", full_text)
            self.assertIn(human_sentinel, full_text)
            self.assertIn("คู่กรณีในการร้องทุกข์ ทำคำแก้คำร้องทุกข์ ดังนี้", full_text)
            self.assertIn("กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบ", full_text)
            self.assertIn("ศาลปกครองสูงสุด", full_text)
            self.assertIn("พลตำรวจเอก วิเชียร", full_text)
            # Verify 18 pt (36 half-points) & 22 pt (44 half-points) & TH SarabunPSK & thaiDistribute & titlePg
            sz_vals = {el.attrib.get(f"{{{ns['w']}}}val") for el in doc_xml.findall(".//w:szCs", ns)}
            self.assertIn("36", sz_vals)
            self.assertIn("44", sz_vals)
            fonts = {el.attrib.get(f"{{{ns['w']}}}cs") for el in doc_xml.findall(".//w:rFonts", ns)}
            self.assertIn("TH SarabunPSK", fonts)
            jcs = {el.attrib.get(f"{{{ns['w']}}}val") for el in doc_xml.findall(".//w:jc", ns)}
            self.assertIn("thaiDistribute", jcs)
            self.assertIsNotNone(doc_xml.find(".//w:sectPr/w:titlePg", ns))
            # Zero Arabic digits in official Thai decision body!
            self.assertFalse(any(ch in "0123456789" for ch in full_text), "Found Arabic digits in exported DOCX!")

    def test_real_multipage_scanned_pdf_ocr_autofix_and_invalid_pdf_rejection(self) -> None:
        st, created = self._req("POST", "/api/cases", {
            "petitioner_name": "พันตำรวจโท ทดสอบ  สแกนเอกสาร",
            "black_number": "๑๐๕/๒๕๖๙",
        })
        self.assertEqual(st, 201)
        case_id = created["case"]["id"]

        # 1. Invalid .pdf (no %PDF- header) must return HTTP 400
        ct_bad, pay_bad = _build_multipart(
            {"slot_type": "complaint"},
            "file", "fake.pdf", b"not a real pdf", "application/pdf",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._req("POST", f"/api/cases/{case_id}/documents?sync=1", pay_bad, ct_bad)
        self.assertEqual(ctx.exception.code, 400)

        # 2. Real 2-page scanned PDF generated via Pillow -> processed by OpenThai 2.2 OCR
        p1_img = _make_thai_sample_image(
            Path(self.tmp.name) / "p1.png",
            ["ลงวันที่ ๑๕ มีนาคม ๒๕๖๙", "ผู้ร้องทุกข์ขอร้องทุกข์ต่อ ก.พ.ค.ตร."],
        )
        p2_img = _make_thai_sample_image(
            Path(self.tmp.name) / "p2.png",
            ["คำสั่ง ตำรวจภูธรภาค ๕ ที่ ๕๙/๒๕๖๙", "จึงขอให้เพิกถอนคำสั่งดังกล่าว"],
        )
        pdf_path = Path(self.tmp.name) / "scanned_2pages.pdf"
        im1 = Image.open(p1_img).convert("RGB")
        im2 = Image.open(p2_img).convert("RGB")
        try:
            im1.save(pdf_path, format="PDF", save_all=True, append_images=[im2])
        finally:
            im1.close()
            im2.close()

        ct_ok, pay_ok = _build_multipart(
            {"slot_type": "complaint", "round_no": "1"},
            "file", "คำร้องทุกข์_สแกน2หน้า.pdf", pdf_path.read_bytes(), "application/pdf",
        )
        st, up = self._req("POST", f"/api/cases/{case_id}/documents?sync=1", pay_ok, ct_ok)
        self.assertEqual(st, 201)
        doc = up["document"]
        self.assertEqual(doc["ocr_status"], "done")
        self.assertEqual(doc["page_count"], 2)

        # Verify both preview PNG pages exist and serve cleanly
        for pno in (1, 2):
            st_img, b_img = self._req("GET", f"/api/pages/{doc['id']}/{pno}.png")
            self.assertEqual(st_img, 200)
            self.assertTrue(b_img.startswith(b"\x89PNG"))

        # Verify autofix endpoint works
        st_fix, fixed = self._req("POST", f"/api/documents/{doc['id']}/autofix", {
            "text": "ปรากฎว่าคณะกรมการฯ ออกคำสั่งที่ 59/2569 วาระประปี 2569",
            "convert_thai_digits": True,
        })
        self.assertEqual(st_fix, 200)
        self.assertIn("ปรากฏว่าคณะกรรมการฯ", fixed["document"]["edited_text"])
        self.assertIn("๕๙/๒๕๖๙", fixed["document"]["edited_text"])
        self.assertIn("วาระประจำปี ๒๕๖๙", fixed["document"]["edited_text"])


if __name__ == "__main__":
    unittest.main()
