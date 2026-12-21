# -*- coding: utf-8 -*-
"""
Local Standalone HTTP Server & Background OCR Queue (Python 3.11 stdlib, 0 pip deps).
Serves the REST API and Thai Legal Workspace Web UI on http://127.0.0.1:4320.
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import re
import threading
import traceback
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse

from .db import APP_ROOT, SLOT_CATALOG, Database
from .docx_exporter import export_case_to_docx
from .draft_composer import append_document_to_draft, assemble_full_preview_model
from .ocr_engine import process_document_file, resolve_model_dir
from .proofreader import (
    apply_safe_fixes,
    clean_document_body,
    detect_cross_doc_discrepancies,
    extract_doc_metadata,
    extract_numeric_audits,
    parse_thai_date_to_iso,
    proofread_text,
    to_arabic_digits,
)

WEB_DIR = APP_ROOT / "web"
ASSETS_DIR = APP_ROOT / "assets"
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB


def _safe_filename(name: str) -> str:
    base = Path(name or "document.pdf").name
    cleaned = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", base).strip(" .")
    return cleaned or "document.pdf"


def _validate_upload_bytes(filename: str, data: bytes) -> str:
    if not data:
        raise ValueError("ไฟล์ที่อัปโหลดว่างเปล่า")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError("ขนาดไฟล์เกิน 50 MB กรุณาแบ่งไฟล์ก่อนอัปโหลด")
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        if not data[:1024].lstrip().startswith(b"%PDF-"):
            raise ValueError("ไฟล์ .pdf ไม่ถูกต้อง (ไม่พบส่วนหัว %PDF-)")
        return ".pdf"
    if ext in (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"):
        return ext
    raise ValueError("รองรับเฉพาะไฟล์ PDF และไฟล์ภาพ (PNG, JPG, TIFF, WEBP) เท่านั้น")


def parse_multipart_form(content_type: str, body: bytes) -> tuple[dict[str, str], dict[str, tuple[str, bytes]]]:
    """Stdlib RFC-7578 multipart/form-data parser using email.parser.BytesParser."""
    if "multipart/form-data" not in content_type.lower():
        raise ValueError("Content-Type ต้องเป็น multipart/form-data")
    raw_msg = (
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
        + body
    )
    msg = BytesParser(policy=email_default_policy).parsebytes(raw_msg)
    fields: dict[str, str] = {}
    files: dict[str, tuple[str, bytes]] = {}
    if not msg.is_multipart():
        return fields, files
    for part in msg.iter_parts():
        cd = part.get("Content-Disposition", "")
        if "form-data" not in cd:
            continue
        name = part.get_param("name", header="Content-Disposition")
        filename = part.get_param("filename", header="Content-Disposition")
        payload = part.get_payload(decode=True) or b""
        if not name:
            continue
        if filename is not None:
            files[str(name)] = (str(filename), payload)
        else:
            fields[str(name)] = payload.decode("utf-8", errors="replace")
    return fields, files


def _expected_case_year_be(case_data: dict[str, Any] | None) -> int:
    if not case_data:
        return 2569
    y_ar = to_arabic_digits(str(case_data.get("decision_year_be") or "2569"))
    m = re.search(r"(\d{4})", y_ar)
    return int(m.group(1)) if m else 2569


def run_ocr_pipeline_for_document(db: Database, doc_id: str) -> None:
    """Execute OCR -> metadata extraction -> clean body -> numeric audit -> persist to SQLite."""
    doc = db.get_document(doc_id)
    if not doc:
        return
    case_data = db.get_case(doc["case_id"])
    expected_yr = _expected_case_year_be(case_data)
    db.update_document(doc_id, {"ocr_status": "processing", "ocr_error": "", "ocr_progress_done": 0})

    def _on_progress(done: int, total: int) -> None:
        db.update_document(doc_id, {"ocr_progress_done": done, "ocr_progress_total": total})

    try:
        stored_path = Path(doc["stored_path"])
        preview_dir = stored_path.parent / "pages"
        res = process_document_file(
            stored_path,
            preview_dir=preview_dir,
            force_ocr=bool(doc["force_ocr"]),
            dewarp=bool(doc["dewarp"]),
            progress_cb=_on_progress,
        )
        raw_text = res["raw_text"]
        cleaned = clean_document_body(raw_text, trim_boilerplate=bool(doc["trim_boilerplate"]))
        meta = extract_doc_metadata(raw_text)

        # Auto-fill empty document & case metadata from OCR without overwriting user entries
        doc_updates: dict[str, Any] = {
            "page_count": res["page_count"],
            "ocr_status": "done",
            "ocr_progress_done": res["page_count"],
            "ocr_progress_total": res["page_count"],
            "ocr_engine": res["ocr_engine"],
            "avg_confidence": res["avg_confidence"],
            "raw_text": raw_text,
            "cleaned_text": cleaned,
            "edited_text": cleaned,
        }
        if not doc["doc_date_text"] and meta["doc_date_text"]:
            doc_updates["doc_date_text"] = meta["doc_date_text"]
            doc_updates["doc_date_sort"] = meta["doc_date_sort"]
        if not doc["doc_number"] and meta["doc_number"]:
            doc_updates["doc_number"] = meta["doc_number"]

        db.replace_document_pages(doc_id, res["pages"])
        audits = extract_numeric_audits(res["pages"], expected_year_be=expected_yr)
        db.replace_numeric_audits(doc_id, doc["case_id"], audits)
        db.update_document(doc_id, doc_updates)

        # If Slot 1 (complaint) extracted subject/position and case fields are blank, pre-fill them
        if case_data and doc["slot_type"] == "complaint":
            case_patch: dict[str, Any] = {}
            if not case_data.get("subject") and meta["subject"]:
                case_patch["subject"] = meta["subject"]
            if not case_data.get("petitioner_position") and meta["petitioner_position"]:
                case_patch["petitioner_position"] = meta["petitioner_position"]
            if case_patch:
                db.update_case(case_data["id"], case_patch)

    except Exception as exc:
        db.update_document(
            doc_id,
            {
                "ocr_status": "error",
                "ocr_error": f"{type(exc).__name__}: {exc}",
            },
        )


def _rebuild_audits_from_edited_text(db: Database, doc_id: str) -> list[dict[str, Any]]:
    doc = db.get_document(doc_id)
    if not doc:
        return []
    case_data = db.get_case(doc["case_id"])
    expected_yr = _expected_case_year_be(case_data)
    pages = db.list_document_pages(doc_id)
    edited = doc.get("edited_text") or ""
    if not pages:
        pseudo_pages = [{"page_no": 1, "text": edited, "lines": []}]
    else:
        # Run audit against edited text as a single unified view + preserve per-page confidence lookup
        all_lines: list[dict[str, Any]] = []
        for p in pages:
            all_lines.extend(p.get("lines") or [])
        pseudo_pages = [{"page_no": 1, "text": edited, "lines": all_lines}]
        # Try mapping each item back to its matching page number
        audits = extract_numeric_audits(pseudo_pages, expected_year_be=expected_yr)
        for a in audits:
            ar_val = to_arabic_digits(a["raw_value"])
            for p in pages:
                if a["raw_value"] in p["text"] or ar_val in to_arabic_digits(p["text"]):
                    a["page_no"] = p["page_no"]
                    break
        return db.replace_numeric_audits(doc_id, doc["case_id"], audits)

    audits = extract_numeric_audits(pseudo_pages, expected_year_be=expected_yr)
    return db.replace_numeric_audits(doc_id, doc["case_id"], audits)


def _build_case_bundle(db: Database, case_id: str) -> dict[str, Any] | None:
    case_data = db.get_case(case_id)
    if not case_data:
        return None
    docs = db.list_documents(case_id)
    blocks = db.list_draft_blocks(case_id)
    all_audits = db.list_numeric_audits(case_id=case_id)
    doc_titles = {
        d["id"]: f"{SLOT_CATALOG.get(d['slot_type'], {}).get('short', d['slot_type'])} ({d['original_filename']})"
        for d in docs
    }
    discrepancies = detect_cross_doc_discrepancies(all_audits, doc_titles)
    exports = db.list_exports(case_id)
    preview = assemble_full_preview_model(case_data, blocks)
    return {
        "case": case_data,
        "documents": docs,
        "draft_blocks": blocks,
        "discrepancies": discrepancies,
        "exports": exports,
        "preview": preview,
        "slot_catalog": SLOT_CATALOG,
    }


def make_handler(db: Database):
    class DecisionIntakeHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            # Keep server stdout concise
            pass

        def _send_json(self, status: int, data: Any) -> None:
            raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _send_bytes(
            self,
            status: int,
            data: bytes,
            content_type: str,
            extra_headers: dict[str, str] | None = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def _read_body(self) -> bytes:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length > MAX_UPLOAD_BYTES + 1024 * 1024:
                raise ValueError("ขนาดคำขอเกินขีดจำกัด 50 MB")
            return self.rfile.read(length) if length > 0 else b""

        def _read_json(self) -> dict[str, Any]:
            raw = self._read_body()
            if not raw:
                return {}
            return json.loads(raw.decode("utf-8"))

        def _serve_static(self, rel_path: str) -> None:
            if rel_path == "" or rel_path == "/":
                target = WEB_DIR / "index.html"
            elif rel_path.startswith("/assets/"):
                sub = rel_path[len("/assets/"):]
                target = (ASSETS_DIR / sub).resolve()
                if not str(target).startswith(str(ASSETS_DIR.resolve())):
                    self._send_json(403, {"error": "Forbidden"})
                    return
            else:
                sub = rel_path.lstrip("/")
                target = (WEB_DIR / sub).resolve()
                if not str(target).startswith(str(WEB_DIR.resolve())):
                    self._send_json(403, {"error": "Forbidden"})
                    return

            if not target.exists() or not target.is_file():
                self._send_json(404, {"error": "ไม่พบไฟล์ที่ร้องขอ"})
                return
            ctype, _ = mimetypes.guess_type(str(target))
            if target.suffix == ".js":
                ctype = "application/javascript; charset=utf-8"
            elif target.suffix == ".css":
                ctype = "text/css; charset=utf-8"
            elif target.suffix == ".html":
                ctype = "text/html; charset=utf-8"
            self._send_bytes(200, target.read_bytes(), ctype or "application/octet-stream", {"Cache-Control": "no-cache"})

        # ---------- HTTP Verbs ----------

        def do_GET(self) -> None:
            try:
                parsed = urlparse(self.path)
                path = unquote(parsed.path)
                qs = parse_qs(parsed.query)

                if not path.startswith("/api/"):
                    self._serve_static(path)
                    return

                if path == "/api/health":
                    try:
                        mdir = str(resolve_model_dir())
                        ocr_ready = True
                    except Exception:
                        mdir = ""
                        ocr_ready = False
                    self._send_json(200, {
                        "ok": True,
                        "ocr_ready": ocr_ready,
                        "ocr_model_dir": mdir,
                        "db_path": str(db.db_path),
                        "slot_catalog": SLOT_CATALOG,
                    })
                    return

                if path == "/api/cases":
                    q = qs.get("q", [""])[0]
                    self._send_json(200, {"cases": db.list_cases(q), "slot_catalog": SLOT_CATALOG})
                    return

                # GET /api/cases/<id>
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)", path)
                if m:
                    bundle = _build_case_bundle(db, m.group(1))
                    if not bundle:
                        self._send_json(404, {"error": "ไม่พบงานสำนวนนี้"})
                        return
                    self._send_json(200, bundle)
                    return

                # GET /api/cases/<id>/export-docx
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/export-docx", path)
                if m:
                    exp = export_case_to_docx(db, m.group(1))
                    fname_utf8 = quote(exp["filename"])
                    self._send_bytes(
                        200,
                        exp["bytes"],
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        {
                            "Content-Disposition": f"attachment; filename=\"decision_draft.docx\"; filename*=UTF-8''{fname_utf8}",
                            "Cache-Control": "no-store",
                        },
                    )
                    return

                # GET /api/documents/<doc_id>
                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)", path)
                if m:
                    doc = db.get_document(m.group(1))
                    if not doc:
                        self._send_json(404, {"error": "ไม่พบเอกสารนี้"})
                        return
                    pages = db.list_document_pages(doc["id"])
                    audits = db.list_numeric_audits(doc_id=doc["id"])
                    active_text = doc.get("edited_text") or doc.get("cleaned_text") or doc.get("raw_text") or ""
                    proof = proofread_text(active_text)
                    self._send_json(200, {
                        "document": doc,
                        "pages": [
                            {
                                "page_no": p["page_no"],
                                "extraction_mode": p["extraction_mode"],
                                "avg_confidence": p["avg_confidence"],
                                "min_confidence": p["min_confidence"],
                                "text": p["text"],
                                "low_conf_count": sum(1 for ln in p["lines"] if ln.get("confidence", 1.0) < 0.90),
                                "dropped_count": len(p["dropped"]),
                                "image_url": f"/api/pages/{doc['id']}/{p['page_no']}.png",
                            }
                            for p in pages
                        ],
                        "proofread": proof,
                        "numeric_audits": audits,
                    })
                    return

                # GET /api/pages/<doc_id>/<page_no>.png
                m = re.fullmatch(r"/api/pages/([a-zA-Z0-9_-]+)/(\d+)\.png", path)
                if m:
                    doc_id, page_no = m.group(1), int(m.group(2))
                    pages = db.list_document_pages(doc_id)
                    pg = next((p for p in pages if p["page_no"] == page_no), None)
                    if not pg or not pg.get("image_path"):
                        self._send_json(404, {"error": "ไม่พบภาพหน้าเอกสาร"})
                        return
                    img_path = Path(pg["image_path"]).resolve()
                    if not str(img_path).startswith(str(db.uploads_dir.resolve())) or not img_path.exists():
                        self._send_json(404, {"error": "ไม่พบไฟล์ภาพ"})
                        return
                    self._send_bytes(200, img_path.read_bytes(), "image/png", {"Cache-Control": "private, max-age=3600"})
                    return

                self._send_json(404, {"error": "ไม่พบ API endpoint"})
            except ValueError as ve:
                self._send_json(400, {"error": str(ve)})
            except Exception as exc:
                traceback.print_exc()
                self._send_json(500, {"error": f"ข้อผิดพลาดภายในระบบ: {exc}"})

        def do_POST(self) -> None:
            try:
                parsed = urlparse(self.path)
                path = unquote(parsed.path)
                qs = parse_qs(parsed.query)

                # POST /api/cases
                if path == "/api/cases":
                    data = self._read_json()
                    created = db.create_case(data)
                    self._send_json(201, {"case": created})
                    return

                # POST /api/cases/<case_id>/documents (multipart upload + OCR)
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/documents", path)
                if m:
                    case_id = m.group(1)
                    if not db.get_case(case_id):
                        self._send_json(404, {"error": "ไม่พบงานสำนวนนี้"})
                        return
                    ctype = self.headers.get("Content-Type", "")
                    body = self._read_body()
                    fields, files = parse_multipart_form(ctype, body)
                    if "file" not in files:
                        self._send_json(400, {"error": "กรุณาเลือกไฟล์ PDF หรือภาพก่อนอัปโหลด"})
                        return
                    raw_fname, file_bytes = files["file"]
                    safe_name = _safe_filename(raw_fname)
                    ext = _validate_upload_bytes(safe_name, file_bytes)
                    sha = hashlib.sha256(file_bytes).hexdigest()

                    slot_type = fields.get("slot_type", "complaint").strip()
                    round_no = int(fields.get("round_no") or SLOT_CATALOG.get(slot_type, {}).get("default_round", 1))
                    resp_idx = int(fields.get("respondent_index") or 1)
                    doc_date_text = fields.get("doc_date_text", "").strip()
                    doc_date_sort = parse_thai_date_to_iso(doc_date_text)

                    # Reserve folder with temporary uuid then store cleanly under doc_id
                    tmp_dir = db.uploads_dir / case_id / f"pending_{sha[:10]}"
                    tmp_dir.mkdir(parents=True, exist_ok=True)
                    tmp_file = tmp_dir / f"source{ext}"
                    tmp_file.write_bytes(file_bytes)

                    doc = db.create_document(
                        case_id=case_id,
                        slot_type=slot_type,
                        original_filename=safe_name,
                        stored_path=str(tmp_file),
                        sha256=sha,
                        respondent_index=resp_idx,
                        respondent_name=fields.get("respondent_name", ""),
                        representative_name=fields.get("representative_name", ""),
                        round_no=round_no,
                        doc_date_text=doc_date_text,
                        doc_date_sort=doc_date_sort,
                        doc_number=fields.get("doc_number", ""),
                        verb_style=fields.get("verb_style", "โต้แย้ง"),
                        force_ocr=fields.get("force_ocr", "").lower() in ("1", "true", "yes", "on"),
                        dewarp=fields.get("dewarp", "").lower() in ("1", "true", "yes", "on"),
                        trim_boilerplate=fields.get("trim_boilerplate", "1").lower() not in ("0", "false", "no"),
                    )

                    # Move into canonical doc_id folder
                    final_dir = db.uploads_dir / case_id / doc["id"]
                    final_dir.mkdir(parents=True, exist_ok=True)
                    final_file = final_dir / f"source{ext}"
                    tmp_file.replace(final_file)
                    try:
                        tmp_dir.rmdir()
                    except OSError:
                        pass
                    with db.connect() as conn:
                        conn.execute("UPDATE documents SET stored_path = ? WHERE id = ?", (str(final_file), doc["id"]))

                    sync_mode = qs.get("sync", ["0"])[0] == "1"
                    if sync_mode:
                        run_ocr_pipeline_for_document(db, doc["id"])
                        doc = db.get_document(doc["id"])
                    else:
                        t = threading.Thread(
                            target=run_ocr_pipeline_for_document,
                            args=(db, doc["id"]),
                            daemon=True,
                        )
                        t.start()

                    self._send_json(201, {"document": doc})
                    return

                # POST /api/documents/<doc_id>/autofix
                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)/autofix", path)
                if m:
                    doc_id = m.group(1)
                    doc = db.get_document(doc_id)
                    if not doc:
                        self._send_json(404, {"error": "ไม่พบเอกสาร"})
                        return
                    data = self._read_json()
                    convert_digits = bool(data.get("convert_thai_digits", True))
                    source_txt = data.get("text")
                    if source_txt is None:
                        source_txt = doc.get("edited_text") or doc.get("cleaned_text") or doc.get("raw_text") or ""
                    fixed = apply_safe_fixes(source_txt, convert_thai_digits=convert_digits)
                    updated = db.update_document(doc_id, {"edited_text": fixed["text"]})
                    audits = _rebuild_audits_from_edited_text(db, doc_id)
                    proof = proofread_text(fixed["text"])
                    self._send_json(200, {
                        "document": updated,
                        "changes": fixed["changes"],
                        "proofread": proof,
                        "numeric_audits": audits,
                    })
                    return

                # POST /api/documents/<doc_id>/reocr
                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)/reocr", path)
                if m:
                    doc_id = m.group(1)
                    doc = db.get_document(doc_id)
                    if not doc:
                        self._send_json(404, {"error": "ไม่พบเอกสาร"})
                        return
                    data = self._read_json()
                    upd: dict[str, Any] = {"ocr_status": "queued", "ocr_error": ""}
                    if "force_ocr" in data:
                        upd["force_ocr"] = 1 if data["force_ocr"] else 0
                    if "dewarp" in data:
                        upd["dewarp"] = 1 if data["dewarp"] else 0
                    if "trim_boilerplate" in data:
                        upd["trim_boilerplate"] = 1 if data["trim_boilerplate"] else 0
                    db.update_document(doc_id, upd)
                    sync_mode = qs.get("sync", ["0"])[0] == "1"
                    if sync_mode:
                        run_ocr_pipeline_for_document(db, doc_id)
                    else:
                        threading.Thread(target=run_ocr_pipeline_for_document, args=(db, doc_id), daemon=True).start()
                    self._send_json(200, {"document": db.get_document(doc_id)})
                    return

                # POST /api/documents/<doc_id>/verify-all-numbers
                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)/verify-all-numbers", path)
                if m:
                    doc_id = m.group(1)
                    data = self._read_json()
                    verified = bool(data.get("verified", True))
                    cnt = db.verify_all_doc_numbers(doc_id, verified=verified)
                    self._send_json(200, {"updated": cnt, "numeric_audits": db.list_numeric_audits(doc_id=doc_id)})
                    return

                # POST /api/cases/<case_id>/draft/append
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/draft/append", path)
                if m:
                    case_id = m.group(1)
                    data = self._read_json()
                    doc_id = data.get("doc_id")
                    if not doc_id:
                        self._send_json(400, {"error": "กรุณาระบุ doc_id"})
                        return
                    res = append_document_to_draft(
                        db,
                        case_id=case_id,
                        doc_id=str(doc_id),
                        replace_existing=bool(data.get("replace_existing", False)),
                    )
                    bundle = _build_case_bundle(db, case_id)
                    self._send_json(200, {**res, "preview": bundle["preview"] if bundle else None})
                    return

                # POST /api/cases/<case_id>/draft/blocks
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/draft/blocks", path)
                if m:
                    case_id = m.group(1)
                    data = self._read_json()
                    blk = db.create_draft_block(
                        case_id=case_id,
                        block_type=str(data.get("block_type") or "transition"),
                        title=str(data.get("title") or "ข้อความกระบวนพิจารณา"),
                        content=str(data.get("content") or ""),
                        is_locked=True,
                    )
                    self._send_json(201, {"block": blk, "blocks": db.list_draft_blocks(case_id)})
                    return

                # POST /api/cases/<case_id>/draft/reorder
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/draft/reorder", path)
                if m:
                    case_id = m.group(1)
                    data = self._read_json()
                    ids = data.get("block_ids") or []
                    blocks = db.reorder_draft_blocks(case_id, [str(x) for x in ids])
                    self._send_json(200, {"blocks": blocks})
                    return

                # POST /api/cases/<case_id>/documents/reorder
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)/documents/reorder", path)
                if m:
                    case_id = m.group(1)
                    data = self._read_json()
                    ids = data.get("doc_ids") or []
                    docs = db.reorder_documents(case_id, [str(x) for x in ids])
                    self._send_json(200, {"documents": docs})
                    return

                self._send_json(404, {"error": "ไม่พบ API endpoint"})
            except ValueError as ve:
                self._send_json(400, {"error": str(ve)})
            except Exception as exc:
                traceback.print_exc()
                self._send_json(500, {"error": f"ข้อผิดพลาดภายในระบบ: {exc}"})

        def do_PATCH(self) -> None:
            try:
                parsed = urlparse(self.path)
                path = unquote(parsed.path)
                data = self._read_json()

                # PATCH /api/cases/<id>
                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)", path)
                if m:
                    updated = db.update_case(m.group(1), data)
                    if not updated:
                        self._send_json(404, {"error": "ไม่พบงานสำนวนนี้"})
                        return
                    self._send_json(200, {"case": updated})
                    return

                # PATCH /api/documents/<doc_id>
                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)", path)
                if m:
                    doc_id = m.group(1)
                    if "doc_date_text" in data:
                        data["doc_date_sort"] = parse_thai_date_to_iso(str(data["doc_date_text"] or ""))
                    updated = db.update_document(doc_id, data)
                    if not updated:
                        self._send_json(404, {"error": "ไม่พบเอกสารนี้"})
                        return
                    audits = _rebuild_audits_from_edited_text(db, doc_id) if "edited_text" in data else db.list_numeric_audits(doc_id=doc_id)
                    proof = proofread_text(updated.get("edited_text") or "")
                    self._send_json(200, {"document": updated, "proofread": proof, "numeric_audits": audits})
                    return

                # PATCH /api/audits/<audit_id>
                m = re.fullmatch(r"/api/audits/([a-zA-Z0-9_-]+)", path)
                if m:
                    updated = db.set_numeric_audit_verified(m.group(1), bool(data.get("verified", True)))
                    if not updated:
                        self._send_json(404, {"error": "ไม่พบรายการตัวเลขนี้"})
                        return
                    self._send_json(200, {"audit": updated})
                    return

                # PATCH /api/draft/blocks/<block_id>
                m = re.fullmatch(r"/api/draft/blocks/([a-zA-Z0-9_-]+)", path)
                if m:
                    is_locked = data.get("is_locked")
                    if "content" in data and is_locked is None:
                        is_locked = True  # Auto-lock human edits so future imports never overwrite!
                    updated = db.update_draft_block(
                        m.group(1),
                        content=data.get("content"),
                        title=data.get("title"),
                        is_locked=is_locked,
                        sort_order=data.get("sort_order"),
                    )
                    if not updated:
                        self._send_json(404, {"error": "ไม่พบส่วนของฉบับร่างนี้"})
                        return
                    self._send_json(200, {"block": updated})
                    return

                self._send_json(404, {"error": "ไม่พบ API endpoint"})
            except ValueError as ve:
                self._send_json(400, {"error": str(ve)})
            except Exception as exc:
                traceback.print_exc()
                self._send_json(500, {"error": f"ข้อผิดพลาดภายในระบบ: {exc}"})

        def do_DELETE(self) -> None:
            try:
                path = unquote(urlparse(self.path).path)

                m = re.fullmatch(r"/api/cases/([a-zA-Z0-9_-]+)", path)
                if m:
                    ok = db.delete_case(m.group(1))
                    self._send_json(200 if ok else 404, {"deleted": ok})
                    return

                m = re.fullmatch(r"/api/documents/([a-zA-Z0-9_-]+)", path)
                if m:
                    ok = db.delete_document(m.group(1))
                    self._send_json(200 if ok else 404, {"deleted": ok})
                    return

                m = re.fullmatch(r"/api/draft/blocks/([a-zA-Z0-9_-]+)", path)
                if m:
                    ok = db.delete_draft_block(m.group(1))
                    self._send_json(200 if ok else 404, {"deleted": ok})
                    return

                self._send_json(404, {"error": "ไม่พบ API endpoint"})
            except Exception as exc:
                traceback.print_exc()
                self._send_json(500, {"error": f"ข้อผิดพลาดภายในระบบ: {exc}"})

    return DecisionIntakeHandler


def create_server(host: str = "127.0.0.1", port: int = 4320, data_dir: Path | str | None = None) -> tuple[ThreadingHTTPServer, Database]:
    db = Database(data_dir=data_dir)
    # Recover any OCR job interrupted by an unexpected restart so nothing stays stuck
    with db.connect() as conn:
        conn.execute(
            """
            UPDATE documents
            SET ocr_status = 'error',
                ocr_error = 'การอ่าน OCR หยุดชะงักจากการปิด/รีสตาร์ตเครื่อง กรุณากด "อ่าน OCR ใหม่" เพื่อดำเนินการต่อ'
            WHERE ocr_status IN ('queued', 'processing')
            """
        )
    handler_cls = make_handler(db)
    server = ThreadingHTTPServer((host, port), handler_cls)
    server.daemon_threads = True
    return server, db


def main() -> None:
    host = os.environ.get("GPC_INTAKE_HOST", "127.0.0.1")
    port = int(os.environ.get("GPC_INTAKE_PORT", "4320"))
    server, db = create_server(host=host, port=port)
    print(f"[GPC Decision Intake] Server ready at http://{host}:{port}", flush=True)
    print(f"[GPC Decision Intake] SQLite DB: {db.db_path}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[GPC Decision Intake] Stopping server...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
