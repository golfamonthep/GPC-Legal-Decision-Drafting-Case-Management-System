"""Warm local HTTP worker for OpenThai 2.2.1 OCR Text (127.0.0.1 only).

Keeps LineOCR (det.onnx + rec.onnx + rec2.onnx + judge9.onnx) resident in RAM
so each PDF page is OCR'd in ~0.35-0.55s instead of cold-booting Python per page.
Uses only Python standard library + Pillow + existing scripts/ocr_processor.py.
"""

from __future__ import annotations

import io
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

WORKER_DIR = Path(__file__).resolve().parent
DRAFTER_DIR = WORKER_DIR.parent
REPO_ROOT = DRAFTER_DIR.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from PIL import Image
from ocr_processor import (  # type: ignore
    MODEL_TEXT_ID,
    MODEL_TEXT_VERSION,
    _build_openthai_ocr,
    _format_openthai_result,
)

HOST = "127.0.0.1"
PORT = int(os.environ.get("GPC_OCR_PORT") or os.environ.get("OCR_WORKER_PORT") or "4325")
THREADS = max(2, min(8, int(os.environ.get("OCR_WORKER_THREADS", "4"))))

_LOCK = threading.Lock()
_ENGINES: dict[bool, object] = {}


def _get_engine(dewarp: bool):
    if dewarp not in _ENGINES:
        _ENGINES[dewarp] = _build_openthai_ocr(threads=THREADS, paragraphs=False, dewarp=dewarp)
    return _ENGINES[dewarp]


class OcrHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A003
        # Keep console quiet unless error
        return

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            engine_std = _ENGINES.get(True) or _ENGINES.get(False)
            self._send_json(
                200,
                {
                    "ok": True,
                    "warm": engine_std is not None,
                    "engine": f"OpenThai 2.2.1 OCR Warm ({MODEL_TEXT_ID} · {MODEL_TEXT_VERSION})",
                    "judge9": bool(getattr(engine_std, "judge9", None)) if engine_std else True,
                    "rec2": bool(getattr(engine_std, "rec2", None)) if engine_std else True,
                    "threads": THREADS,
                },
            )
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/ocr":
            self._send_json(404, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > 25 * 1024 * 1024:
            self._send_json(400, {"error": "Invalid image payload size"})
            return

        qs = parse_qs(parsed.query)
        dewarp = qs.get("dewarp", ["0"])[0].lower() in ("1", "true", "yes")
        raw = self.rfile.read(length)

        try:
            img = Image.open(io.BytesIO(raw)).convert("RGB")
        except Exception as exc:
            self._send_json(400, {"error": f"Cannot decode image: {exc}"})
            return

        try:
            with _LOCK:
                ocr = _get_engine(dewarp=dewarp)
                t0 = time.perf_counter()
                res = ocr.read(img)
                elapsed = time.perf_counter() - t0
                formatted = _format_openthai_result(
                    res,
                    elapsed=elapsed,
                    rec2_enabled=getattr(ocr, "rec2", None) is not None,
                    judge9_enabled=getattr(ocr, "judge9", None) is not None,
                    backend=getattr(ocr, "backend", "onnxruntime"),
                    dpi=200,
                    rescued=False,
                )
            self._send_json(200, formatted)
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})
        finally:
            img.close()


def main() -> None:
    print(f"[OpenThai 2.2.1 Warm OCR] Loading model into RAM ({THREADS} threads)...", flush=True)
    t0 = time.perf_counter()
    with _LOCK:
        _get_engine(dewarp=True)
    print(
        f"[OpenThai 2.2.1 Warm OCR] Ready on http://{HOST}:{PORT} (loaded in {time.perf_counter() - t0:.2f}s)",
        flush=True,
    )
    server = ThreadingHTTPServer((HOST, PORT), OcrHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
