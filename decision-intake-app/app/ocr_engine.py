# -*- coding: utf-8 -*-
"""
Offline High-Accuracy OCR Engine using OpenThai 2.2.1 (LineOCR + rec2 + judge9.onnx).
Smart per-page digital Thai text detection with Mojibake guard + 200/250 DPI adaptive rescue
+ persistent preview PNG rendering for side-by-side human verification.
"""
from __future__ import annotations

import logging
import re
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable

logging.getLogger("pypdf").setLevel(logging.ERROR)

from .proofreader import normalize_thai_text

APP_ROOT = Path(__file__).resolve().parent.parent

CANDIDATE_MODEL_DIRS = [
    APP_ROOT.parent / "tools" / "openthai2-ocr-text",
    Path(r"C:\Users\polic\.codex\skills\openthai-ocr\models\openthai2-ocr-text"),
    APP_ROOT / "models" / "openthai2-ocr-text",
]

_OCR_LOCK = threading.Lock()
_OCR_INSTANCES: dict[bool, Any] = {}


def resolve_model_dir() -> Path:
    for p in CANDIDATE_MODEL_DIRS:
        if (p / "det.onnx").exists() and (p / "rec.onnx").exists():
            return p
    raise FileNotFoundError(
        "ไม่พบไฟล์โมเดล OpenThai 2.2 OCR (det.onnx / rec.onnx) ในเครื่อง"
    )


def get_ocr_engine(dewarp: bool = False) -> tuple[Any, dict[str, Any]]:
    """Thread-safe lazy singleton for OpenThai 2.2.1 LineOCR."""
    with _OCR_LOCK:
        if dewarp in _OCR_INSTANCES:
            inst = _OCR_INSTANCES[dewarp]
        else:
            model_dir = resolve_model_dir()
            md_str = str(model_dir)
            if md_str not in sys.path:
                sys.path.insert(0, md_str)
            from runtime.line_engine import LineOCR

            overrides: dict[str, Any] = {
                "det": {"rescan_below": 16.0},
                "join": {"paragraphs": True},
            }
            if dewarp and (model_dir / "dewarp" / "inference.onnx").exists():
                overrides["pre"] = {"dewarp": True}

            inst = LineOCR(md_str, threads=4, **overrides)
            _OCR_INSTANCES[dewarp] = inst

        info = {
            "engine": "OpenThai 2.2.1 OCR-Text (Offline CPU ONNX)",
            "rec2_enabled": getattr(inst, "rec2", None) is not None,
            "judge9_enabled": getattr(inst, "judge9", None) is not None,
            "dewarp_enabled": bool(dewarp),
        }
        return inst, info


def is_clean_thai_text_layer(text: str) -> bool:
    """
    Detect whether a PDF page's embedded text layer is genuinely readable Thai
    (rejects scanned pages AND legacy Mojibake PDFs where Thai glyphs decode as garbled ASCII).
    """
    s = (text or "").strip()
    if len(s) < 40:
        return False
    thai_chars = len(re.findall(r"[\u0e00-\u0e7f]", s))
    if thai_chars < 25:
        return False
    non_space = re.sub(r"\s+", "", s)
    if not non_space:
        return False
    # Reject high ratio of PUA glyphs or garbled ASCII punctuation
    pua = len(re.findall(r"[\uf700-\uf8ff]", non_space))
    if pua / len(non_space) > 0.03:
        return False
    weird_ascii = len(re.findall(r"[`~^|\\\[\]{}<>@#$*_+=]", non_space))
    if weird_ascii / len(non_space) > 0.04:
        return False
    valid = len(re.findall(r"[\u0e00-\u0e7f0-9A-Za-z.,/()\-:\"'%–—]", non_space))
    return (valid / len(non_space)) >= 0.85


def _needs_rescue(res: dict[str, Any]) -> bool:
    lines = res.get("lines", [])
    dropped = res.get("dropped", [])
    if not lines:
        return True
    confs = [float(l.get("confidence", 0.0)) for l in lines]
    avg_c = sum(confs) / len(confs)
    total = len(lines) + len(dropped)
    drop_ratio = len(dropped) / total if total else 0.0
    return avg_c < 0.88 or (len(dropped) >= 4 and drop_ratio > 0.25)


def _quality_score(res: dict[str, Any]) -> float:
    lines = res.get("lines", [])
    if not lines:
        return 0.0
    confs = [float(l.get("confidence", 0.0)) for l in lines]
    avg_c = sum(confs) / len(confs)
    thai = len(re.findall(r"[\u0e00-\u0e7f]", res.get("text", "") or ""))
    return avg_c * (1.0 + min(thai, 500) / 5000.0)


def _format_ocr_lines(res: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], float, float]:
    lines_out: list[dict[str, Any]] = []
    confs: list[float] = []
    for ln in res.get("lines", []):
        conf = round(float(ln.get("confidence", 0.0)), 4)
        confs.append(conf)
        lines_out.append({
            "text": str(ln.get("text", "")),
            "confidence": conf,
            "row": int(ln.get("row", 0)),
        })
    dropped_out = [
        {
            "text": str(d.get("text", "")),
            "confidence": round(float(d.get("confidence", 0.0)), 4),
            "reason": str(d.get("reason", "")),
        }
        for d in res.get("dropped", [])
    ]
    avg_c = round(sum(confs) / len(confs), 4) if confs else 0.0
    min_c = round(min(confs), 4) if confs else 0.0
    return lines_out, dropped_out, avg_c, min_c


def process_document_file(
    file_path: Path | str,
    preview_dir: Path | str,
    force_ocr: bool = False,
    dewarp: bool = False,
    progress_cb: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    """
    Process a PDF or image file page-by-page:
    - Always saves a crisp 150-DPI PNG preview per page in preview_dir for side-by-side audit.
    - Uses digital Thai text layer if clean (and force_ocr=False), otherwise OpenThai 2.2.1 OCR
      at 200 DPI with automatic 250 DPI rescue on low-confidence pages.
    """
    src = Path(file_path)
    out_dir = Path(preview_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower()
    t_start = time.perf_counter()

    pages_out: list[dict[str, Any]] = []
    engine_label = "Digital PDF Text"
    used_ocr = False

    if ext in (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"):
        from PIL import Image

        if progress_cb:
            progress_cb(0, 1)
        preview_path = out_dir / "page_001.png"
        with Image.open(src) as im:
            im.convert("RGB").save(preview_path, format="PNG")

        ocr_inst, ocr_info = get_ocr_engine(dewarp=dewarp)
        with _OCR_LOCK:
            res = ocr_inst.read(str(preview_path))
        lines, dropped, avg_c, min_c = _format_ocr_lines(res)
        txt = normalize_thai_text(res.get("text", ""))
        pages_out.append({
            "page_no": 1,
            "image_path": str(preview_path),
            "extraction_mode": "ocr_200dpi",
            "avg_confidence": avg_c,
            "min_confidence": min_c,
            "text": txt,
            "lines": lines,
            "dropped": dropped,
        })
        used_ocr = True
        engine_label = ocr_info["engine"]
        if progress_cb:
            progress_cb(1, 1)

    elif ext == ".pdf":
        import pypdf
        import pypdfium2 as pdfium

        try:
            pypdf_reader = pypdf.PdfReader(str(src), strict=False)
        except Exception:
            pypdf_reader = None
        pdf_doc = pdfium.PdfDocument(str(src))
        total_pages = len(pdf_doc)
        if progress_cb:
            progress_cb(0, total_pages)

        try:
            for idx in range(total_pages):
                page_no = idx + 1
                preview_path = out_dir / f"page_{page_no:03d}.png"

                # 1. Always render preview PNG at 150 DPI for visual number verification
                page = pdf_doc[idx]
                bm_prev = page.render(scale=150 / 72.0)
                pil_prev = bm_prev.to_pil()
                try:
                    pil_prev.save(preview_path, format="PNG")
                finally:
                    pil_prev.close()
                    bm_prev.close()
                    page.close()

                # 2. Try clean embedded Thai text layer unless force_ocr=True
                digital_txt = ""
                if not force_ocr and pypdf_reader is not None and idx < len(pypdf_reader.pages):
                    try:
                        digital_txt = pypdf_reader.pages[idx].extract_text() or ""
                    except Exception:
                        digital_txt = ""

                if not force_ocr and is_clean_thai_text_layer(digital_txt):
                    clean_txt = normalize_thai_text(digital_txt)
                    lines = [
                        {"text": ln, "confidence": 1.0, "row": r_i}
                        for r_i, ln in enumerate(clean_txt.split("\n"))
                        if ln.strip()
                    ]
                    pages_out.append({
                        "page_no": page_no,
                        "image_path": str(preview_path),
                        "extraction_mode": "digital_pdf",
                        "avg_confidence": 1.0,
                        "min_confidence": 1.0,
                        "text": clean_txt,
                        "lines": lines,
                        "dropped": [],
                    })
                else:
                    # 3. OpenThai 2.2.1 OCR at 200 DPI + adaptive 250 DPI rescue
                    ocr_inst, ocr_info = get_ocr_engine(dewarp=dewarp)
                    used_ocr = True
                    engine_label = ocr_info["engine"]

                    def _run_page_ocr(target_dpi: int) -> dict[str, Any]:
                        pg_obj = pdf_doc[idx]
                        bm = pg_obj.render(scale=target_dpi / 72.0)
                        im = bm.to_pil()
                        try:
                            with _OCR_LOCK:
                                return ocr_inst.read(im)
                        finally:
                            im.close()
                            bm.close()
                            pg_obj.close()

                    res = _run_page_ocr(200)
                    mode = "ocr_200dpi"
                    if _needs_rescue(res):
                        res_hi = _run_page_ocr(250)
                        if _quality_score(res_hi) > _quality_score(res):
                            res = res_hi
                            mode = "ocr_250dpi_rescue"

                    lines, dropped, avg_c, min_c = _format_ocr_lines(res)
                    clean_txt = normalize_thai_text(res.get("text", ""))
                    pages_out.append({
                        "page_no": page_no,
                        "image_path": str(preview_path),
                        "extraction_mode": mode,
                        "avg_confidence": avg_c,
                        "min_confidence": min_c,
                        "text": clean_txt,
                        "lines": lines,
                        "dropped": dropped,
                    })

                if progress_cb:
                    progress_cb(page_no, total_pages)
        finally:
            pdf_doc.close()
    else:
        raise ValueError(f"รองรับเฉพาะไฟล์ PDF หรือภาพ (PNG/JPG) เท่านั้น (ได้รับ: {ext})")

    all_confs = [p["avg_confidence"] for p in pages_out if p["text"].strip()]
    avg_doc_conf = round(sum(all_confs) / len(all_confs), 4) if all_confs else 0.0
    combined_text = "\n\n".join(p["text"] for p in pages_out if p["text"].strip())
    if used_ocr and any(p["extraction_mode"] == "digital_pdf" for p in pages_out):
        engine_label = f"Hybrid (Digital PDF + {engine_label})"

    return {
        "page_count": len(pages_out),
        "pages": pages_out,
        "raw_text": combined_text,
        "avg_confidence": avg_doc_conf,
        "ocr_engine": engine_label,
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
    }
