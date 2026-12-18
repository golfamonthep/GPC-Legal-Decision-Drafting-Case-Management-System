# -*- coding: utf-8 -*-
"""SQLite WAL persistence layer for the GPC Decision Intake & Drafting Support App."""
from __future__ import annotations

import json
import shutil
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

APP_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = APP_ROOT / "data"

DEFAULT_COMMITTEE_MEMBERS: list[dict[str, str]] = [
    {"name": "พลตำรวจเอก วิเชียร  พจน์โพธิ์ศรี", "role": "กรรมการ ก.พ.ค.ตร.", "extra": "กรรมการเจ้าของสำนวน"},
    {"name": "นายสมรรถชัย  วิศาลาภรณ์", "role": "ประธานกรรมการ ก.พ.ค.ตร.", "extra": ""},
    {"name": "นายธวัชชัย  ไทยเขียว", "role": "กรรมการ ก.พ.ค.ตร.", "extra": ""},
    {"name": "นายวันชาติ  สันติกุญชร", "role": "กรรมการ ก.พ.ค.ตร.", "extra": ""},
    {"name": "พลตำรวจโท อาจิณ  โชติวงศ์", "role": "กรรมการ ก.พ.ค.ตร.", "extra": ""},
    {"name": "พลตำรวจเอก อำนาจ  อันอาตม์งาม", "role": "กรรมการ ก.พ.ค.ตร.", "extra": ""},
    {"name": "พลตำรวจโท ปัญญา  เอ่งฉ้วน", "role": "กรรมการและเลขานุการ ก.พ.ค.ตร.", "extra": ""},
]

SLOT_CATALOG: dict[str, dict[str, Any]] = {
    "complaint": {
        "order": 1,
        "label": "๑. คำร้องทุกข์",
        "short": "คำร้องทุกข์",
        "actor": "ผู้ร้องทุกข์",
        "default_round": 1,
        "needs_respondent": False,
        "description": "คำร้องทุกข์ต้นเรื่อง หรือคำร้องทุกข์เพิ่มเติม / แก้ไขคำร้องทุกข์",
    },
    "response_1": {
        "order": 2,
        "label": "๒. คำแก้คำร้องทุกข์ (ครั้งที่ ๑)",
        "short": "คำแก้คำร้องทุกข์ ครั้งที่ ๑",
        "actor": "คู่กรณี",
        "default_round": 1,
        "needs_respondent": True,
        "description": "คำแก้คำร้องทุกข์ของคู่กรณีในการร้องทุกข์ที่ ๑, ๒, ๓... ครั้งที่ ๑",
    },
    "explanation": {
        "order": 3,
        "label": "๓. คำชี้แจงคำร้องทุกข์ (ถ้ามี)",
        "short": "คำชี้แจงคำร้องทุกข์",
        "actor": "คู่กรณี",
        "default_round": 1,
        "needs_respondent": True,
        "description": "คำชี้แจงคำร้องทุกข์ หรือคำชี้แจงข้อเท็จจริงเพิ่มเติมของคู่กรณี/หน่วยงาน",
    },
    "rebuttal_1": {
        "order": 4,
        "label": "๔. คำโต้แย้งคำแก้คำร้องทุกข์ (ผู้ร้องทุกข์จัดทำ)",
        "short": "คำโต้แย้งคำแก้คำร้องทุกข์",
        "actor": "ผู้ร้องทุกข์",
        "default_round": 1,
        "needs_respondent": True,
        "description": "คำโต้แย้งหรือคำคัดค้านคำแก้คำร้องทุกข์ของคู่กรณีที่ ... (ผู้ร้องทุกข์จัดทำ)",
    },
    "response_next": {
        "order": 5,
        "label": "๕. คำแก้คำร้องทุกข์ / ชี้แจงเพิ่มเติม (ครั้งที่ ๒, ๓...)",
        "short": "คำแก้คำร้องทุกข์ ครั้งถัดไป",
        "actor": "คู่กรณี",
        "default_round": 2,
        "needs_respondent": True,
        "description": "คำแก้คำร้องทุกข์หรือคำชี้แจงเพิ่มเติมของคู่กรณีในการร้องทุกข์ที่ ... ครั้งที่ ๒, ๓... (ถ้ามี)",
    },
    "rebuttal_next": {
        "order": 6,
        "label": "๖. คำโต้แย้งคำแก้คำร้องทุกข์ ครั้งถัดไป (ถ้ามี)",
        "short": "คำโต้แย้งฯ ครั้งถัดไป",
        "actor": "ผู้ร้องทุกข์",
        "default_round": 2,
        "needs_respondent": True,
        "description": "คำโต้แย้ง/คำคัดค้านคำแก้คำร้องทุกข์หรือคำชี้แจงเพิ่มเติมรอบถัดไป (ผู้ร้องทุกข์จัดทำ)",
    },
}


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class Database:
    """Thread-safe SQLite store (each operation opens a short-lived WAL connection)."""

    def __init__(self, data_dir: Path | str | None = None):
        self.data_dir = Path(data_dir) if data_dir else DEFAULT_DATA_DIR
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.uploads_dir = self.data_dir / "uploads"
        self.uploads_dir.mkdir(parents=True, exist_ok=True)
        self.exports_dir = self.data_dir / "exports"
        self.exports_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "decision_intake.db"
        self._init_schema()

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS cases (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    petitioner_name TEXT NOT NULL,
                    petitioner_position TEXT NOT NULL DEFAULT '',
                    black_number TEXT NOT NULL DEFAULT '',
                    red_number TEXT NOT NULL DEFAULT '',
                    subject TEXT NOT NULL DEFAULT '',
                    decision_month_text TEXT NOT NULL DEFAULT '',
                    decision_year_be TEXT NOT NULL DEFAULT '๒๕๖๙',
                    meeting_no TEXT NOT NULL DEFAULT '',
                    meeting_date_text TEXT NOT NULL DEFAULT '',
                    respondents_json TEXT NOT NULL DEFAULT '[]',
                    committee_members_json TEXT NOT NULL DEFAULT '[]',
                    status TEXT NOT NULL DEFAULT 'collecting',
                    notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY,
                    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
                    slot_type TEXT NOT NULL,
                    respondent_index INTEGER NOT NULL DEFAULT 1,
                    respondent_name TEXT NOT NULL DEFAULT '',
                    representative_name TEXT NOT NULL DEFAULT '',
                    round_no INTEGER NOT NULL DEFAULT 1,
                    doc_date_text TEXT NOT NULL DEFAULT '',
                    doc_date_sort TEXT NOT NULL DEFAULT '',
                    doc_number TEXT NOT NULL DEFAULT '',
                    verb_style TEXT NOT NULL DEFAULT 'โต้แย้ง',
                    original_filename TEXT NOT NULL,
                    stored_path TEXT NOT NULL,
                    sha256 TEXT NOT NULL DEFAULT '',
                    page_count INTEGER NOT NULL DEFAULT 0,
                    ocr_status TEXT NOT NULL DEFAULT 'queued',
                    ocr_progress_done INTEGER NOT NULL DEFAULT 0,
                    ocr_progress_total INTEGER NOT NULL DEFAULT 0,
                    ocr_error TEXT NOT NULL DEFAULT '',
                    ocr_engine TEXT NOT NULL DEFAULT '',
                    avg_confidence REAL NOT NULL DEFAULT 0.0,
                    force_ocr INTEGER NOT NULL DEFAULT 0,
                    dewarp INTEGER NOT NULL DEFAULT 0,
                    trim_boilerplate INTEGER NOT NULL DEFAULT 1,
                    raw_text TEXT NOT NULL DEFAULT '',
                    cleaned_text TEXT NOT NULL DEFAULT '',
                    edited_text TEXT NOT NULL DEFAULT '',
                    is_in_draft INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS document_pages (
                    id TEXT PRIMARY KEY,
                    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                    page_no INTEGER NOT NULL,
                    image_path TEXT NOT NULL DEFAULT '',
                    extraction_mode TEXT NOT NULL DEFAULT 'ocr',
                    avg_confidence REAL NOT NULL DEFAULT 0.0,
                    min_confidence REAL NOT NULL DEFAULT 0.0,
                    text TEXT NOT NULL DEFAULT '',
                    lines_json TEXT NOT NULL DEFAULT '[]',
                    dropped_json TEXT NOT NULL DEFAULT '[]',
                    UNIQUE(doc_id, page_no)
                );

                CREATE TABLE IF NOT EXISTS numeric_audits (
                    id TEXT PRIMARY KEY,
                    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
                    page_no INTEGER NOT NULL DEFAULT 1,
                    category TEXT NOT NULL,
                    raw_value TEXT NOT NULL,
                    normalized_thai TEXT NOT NULL,
                    context TEXT NOT NULL DEFAULT '',
                    line_confidence REAL NOT NULL DEFAULT 1.0,
                    severity TEXT NOT NULL DEFAULT 'info',
                    note TEXT NOT NULL DEFAULT '',
                    verified INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS draft_blocks (
                    id TEXT PRIMARY KEY,
                    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
                    document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
                    block_type TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '',
                    content TEXT NOT NULL DEFAULT '',
                    is_locked INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS export_history (
                    id TEXT PRIMARY KEY,
                    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
                    filename TEXT NOT NULL,
                    stored_path TEXT NOT NULL,
                    sha256 TEXT NOT NULL DEFAULT '',
                    block_count INTEGER NOT NULL DEFAULT 0,
                    unverified_numbers INTEGER NOT NULL DEFAULT 0,
                    exported_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_docs_case ON documents(case_id, sort_order);
                CREATE INDEX IF NOT EXISTS idx_pages_doc ON document_pages(doc_id, page_no);
                CREATE INDEX IF NOT EXISTS idx_audits_doc ON numeric_audits(doc_id, page_no);
                CREATE INDEX IF NOT EXISTS idx_audits_case ON numeric_audits(case_id);
                CREATE INDEX IF NOT EXISTS idx_blocks_case ON draft_blocks(case_id, sort_order);
                """
            )

    # ---------- Cases ----------

    def _hydrate_case(self, row: sqlite3.Row | None) -> dict[str, Any] | None:
        if row is None:
            return None
        d = dict(row)
        d["respondents"] = json.loads(d.pop("respondents_json", "[]") or "[]")
        d["committee_members"] = json.loads(
            d.pop("committee_members_json", "[]") or "[]"
        ) or list(DEFAULT_COMMITTEE_MEMBERS)
        return d

    def list_cases(self, query: str = "") -> list[dict[str, Any]]:
        q = (query or "").strip()
        with self.connect() as conn:
            if q:
                like = f"%{q}%"
                rows = conn.execute(
                    """
                    SELECT c.*,
                        (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id) AS doc_count,
                        (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id AND d.is_in_draft = 1) AS drafted_doc_count,
                        (SELECT COUNT(*) FROM draft_blocks b WHERE b.case_id = c.id) AS block_count,
                        (SELECT COUNT(*) FROM numeric_audits a WHERE a.case_id = c.id AND a.verified = 0 AND a.severity IN ('critical','warning')) AS pending_alerts
                    FROM cases c
                    WHERE c.title LIKE ? OR c.petitioner_name LIKE ? OR c.black_number LIKE ? OR c.subject LIKE ?
                    ORDER BY c.updated_at DESC
                    """,
                    (like, like, like, like),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT c.*,
                        (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id) AS doc_count,
                        (SELECT COUNT(*) FROM documents d WHERE d.case_id = c.id AND d.is_in_draft = 1) AS drafted_doc_count,
                        (SELECT COUNT(*) FROM draft_blocks b WHERE b.case_id = c.id) AS block_count,
                        (SELECT COUNT(*) FROM numeric_audits a WHERE a.case_id = c.id AND a.verified = 0 AND a.severity IN ('critical','warning')) AS pending_alerts
                    FROM cases c
                    ORDER BY c.updated_at DESC
                    """
                ).fetchall()
        return [self._hydrate_case(r) for r in rows if r is not None]

    def create_case(self, payload: dict[str, Any]) -> dict[str, Any]:
        petitioner = (payload.get("petitioner_name") or "").strip()
        if not petitioner:
            raise ValueError("กรุณาระบุชื่อผู้ร้องทุกข์ (ชื่องาน)")
        title = (payload.get("title") or petitioner).strip()
        respondents = payload.get("respondents")
        if not isinstance(respondents, list):
            respondents = []
        clean_respondents = [
            {
                "index": i + 1,
                "name": (r.get("name") if isinstance(r, dict) else str(r)).strip(),
                "representative": (r.get("representative", "") if isinstance(r, dict) else "").strip(),
            }
            for i, r in enumerate(respondents)
            if (r.get("name") if isinstance(r, dict) else str(r)).strip()
        ]
        members = payload.get("committee_members")
        if not isinstance(members, list) or not members:
            members = list(DEFAULT_COMMITTEE_MEMBERS)
        cid = new_id("case")
        ts = now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO cases (
                    id, title, petitioner_name, petitioner_position,
                    black_number, red_number, subject,
                    decision_month_text, decision_year_be,
                    meeting_no, meeting_date_text,
                    respondents_json, committee_members_json,
                    status, notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cid,
                    title,
                    petitioner,
                    (payload.get("petitioner_position") or "").strip(),
                    (payload.get("black_number") or "").strip(),
                    (payload.get("red_number") or "").strip(),
                    (payload.get("subject") or "").strip(),
                    (payload.get("decision_month_text") or "").strip(),
                    (payload.get("decision_year_be") or "๒๕๖๙").strip(),
                    (payload.get("meeting_no") or "").strip(),
                    (payload.get("meeting_date_text") or "").strip(),
                    json.dumps(clean_respondents, ensure_ascii=False),
                    json.dumps(members, ensure_ascii=False),
                    "collecting",
                    (payload.get("notes") or "").strip(),
                    ts,
                    ts,
                ),
            )
        return self.get_case(cid)  # type: ignore[return-value]

    def get_case(self, case_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone()
        return self._hydrate_case(row)

    def update_case(self, case_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        existing = self.get_case(case_id)
        if not existing:
            return None
        fields: dict[str, Any] = {}
        for k in (
            "title",
            "petitioner_name",
            "petitioner_position",
            "black_number",
            "red_number",
            "subject",
            "decision_month_text",
            "decision_year_be",
            "meeting_no",
            "meeting_date_text",
            "status",
            "notes",
        ):
            if k in payload and payload[k] is not None:
                fields[k] = str(payload[k]).strip()
        if "respondents" in payload and isinstance(payload["respondents"], list):
            clean_respondents = [
                {
                    "index": i + 1,
                    "name": (r.get("name") if isinstance(r, dict) else str(r)).strip(),
                    "representative": (r.get("representative", "") if isinstance(r, dict) else "").strip(),
                }
                for i, r in enumerate(payload["respondents"])
                if (r.get("name") if isinstance(r, dict) else str(r)).strip()
            ]
            fields["respondents_json"] = json.dumps(clean_respondents, ensure_ascii=False)
        if "committee_members" in payload and isinstance(payload["committee_members"], list):
            fields["committee_members_json"] = json.dumps(payload["committee_members"], ensure_ascii=False)
        if not fields:
            return existing
        fields["updated_at"] = now_iso()
        cols = ", ".join(f"{k} = ?" for k in fields)
        vals = list(fields.values()) + [case_id]
        with self.connect() as conn:
            conn.execute(f"UPDATE cases SET {cols} WHERE id = ?", vals)
        return self.get_case(case_id)

    def delete_case(self, case_id: str) -> bool:
        with self.connect() as conn:
            cur = conn.execute("DELETE FROM cases WHERE id = ?", (case_id,))
            deleted = cur.rowcount > 0
        if deleted:
            case_dir = self.uploads_dir / case_id
            if case_dir.exists():
                shutil.rmtree(case_dir, ignore_errors=True)
        return deleted

    def touch_case(self, case_id: str) -> None:
        with self.connect() as conn:
            conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (now_iso(), case_id))

    # ---------- Documents ----------

    def list_documents(self, case_id: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT d.*,
                    (SELECT COUNT(*) FROM numeric_audits a WHERE a.doc_id = d.id) AS total_numbers,
                    (SELECT COUNT(*) FROM numeric_audits a WHERE a.doc_id = d.id AND a.verified = 1) AS verified_numbers,
                    (SELECT COUNT(*) FROM numeric_audits a WHERE a.doc_id = d.id AND a.verified = 0 AND a.severity IN ('critical','warning')) AS alert_numbers
                FROM documents d
                WHERE d.case_id = ?
                ORDER BY d.sort_order ASC, d.created_at ASC
                """,
                (case_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_document(self, doc_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return dict(row) if row else None

    def create_document(
        self,
        case_id: str,
        slot_type: str,
        original_filename: str,
        stored_path: str,
        sha256: str,
        respondent_index: int = 1,
        respondent_name: str = "",
        representative_name: str = "",
        round_no: int = 1,
        doc_date_text: str = "",
        doc_date_sort: str = "",
        doc_number: str = "",
        verb_style: str = "โต้แย้ง",
        force_ocr: bool = False,
        dewarp: bool = False,
        trim_boilerplate: bool = True,
    ) -> dict[str, Any]:
        if slot_type not in SLOT_CATALOG:
            raise ValueError(f"ประเภทเอกสารไม่ถูกต้อง: {slot_type}")
        did = new_id("doc")
        ts = now_iso()
        with self.connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(sort_order), 0) AS mx FROM documents WHERE case_id = ?",
                (case_id,),
            ).fetchone()
            next_order = int(row["mx"]) + 10
            conn.execute(
                """
                INSERT INTO documents (
                    id, case_id, slot_type, respondent_index, respondent_name,
                    representative_name, round_no, doc_date_text, doc_date_sort,
                    doc_number, verb_style, original_filename, stored_path, sha256,
                    ocr_status, force_ocr, dewarp, trim_boilerplate, sort_order,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)
                """,
                (
                    did,
                    case_id,
                    slot_type,
                    int(respondent_index or 1),
                    respondent_name.strip(),
                    representative_name.strip(),
                    int(round_no or SLOT_CATALOG[slot_type]["default_round"]),
                    doc_date_text.strip(),
                    doc_date_sort.strip(),
                    doc_number.strip(),
                    verb_style.strip() or "โต้แย้ง",
                    original_filename,
                    stored_path,
                    sha256,
                    1 if force_ocr else 0,
                    1 if dewarp else 0,
                    1 if trim_boilerplate else 0,
                    next_order,
                    ts,
                    ts,
                ),
            )
            conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (ts, case_id))
        return self.get_document(did)  # type: ignore[return-value]

    def update_document(self, doc_id: str, fields: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {
            "slot_type",
            "respondent_index",
            "respondent_name",
            "representative_name",
            "round_no",
            "doc_date_text",
            "doc_date_sort",
            "doc_number",
            "verb_style",
            "page_count",
            "ocr_status",
            "ocr_progress_done",
            "ocr_progress_total",
            "ocr_error",
            "ocr_engine",
            "avg_confidence",
            "force_ocr",
            "dewarp",
            "trim_boilerplate",
            "raw_text",
            "cleaned_text",
            "edited_text",
            "is_in_draft",
            "sort_order",
        }
        clean = {k: v for k, v in fields.items() if k in allowed}
        if not clean:
            return self.get_document(doc_id)
        ts = now_iso()
        clean["updated_at"] = ts
        cols = ", ".join(f"{k} = ?" for k in clean)
        vals = list(clean.values()) + [doc_id]
        with self.connect() as conn:
            conn.execute(f"UPDATE documents SET {cols} WHERE id = ?", vals)
            row = conn.execute("SELECT case_id FROM documents WHERE id = ?", (doc_id,)).fetchone()
            if row:
                conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (ts, row["case_id"]))
        return self.get_document(doc_id)

    def delete_document(self, doc_id: str) -> bool:
        doc = self.get_document(doc_id)
        if not doc:
            return False
        with self.connect() as conn:
            conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
            conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (now_iso(), doc["case_id"]))
        doc_dir = Path(doc["stored_path"]).parent
        if doc_dir.exists() and doc_dir.name == doc_id:
            shutil.rmtree(doc_dir, ignore_errors=True)
        return True

    def reorder_documents(self, case_id: str, doc_ids: list[str]) -> list[dict[str, Any]]:
        with self.connect() as conn:
            for idx, did in enumerate(doc_ids):
                conn.execute(
                    "UPDATE documents SET sort_order = ?, updated_at = ? WHERE id = ? AND case_id = ?",
                    ((idx + 1) * 10, now_iso(), did, case_id),
                )
        return self.list_documents(case_id)

    # ---------- Document Pages ----------

    def replace_document_pages(self, doc_id: str, pages: list[dict[str, Any]]) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM document_pages WHERE doc_id = ?", (doc_id,))
            for p in pages:
                conn.execute(
                    """
                    INSERT INTO document_pages (
                        id, doc_id, page_no, image_path, extraction_mode,
                        avg_confidence, min_confidence, text, lines_json, dropped_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        new_id("pg"),
                        doc_id,
                        int(p["page_no"]),
                        str(p.get("image_path", "")),
                        str(p.get("extraction_mode", "ocr")),
                        float(p.get("avg_confidence", 0.0)),
                        float(p.get("min_confidence", 0.0)),
                        str(p.get("text", "")),
                        json.dumps(p.get("lines", []), ensure_ascii=False),
                        json.dumps(p.get("dropped", []), ensure_ascii=False),
                    ),
                )

    def list_document_pages(self, doc_id: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM document_pages WHERE doc_id = ? ORDER BY page_no ASC",
                (doc_id,),
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["lines"] = json.loads(d.pop("lines_json", "[]") or "[]")
            d["dropped"] = json.loads(d.pop("dropped_json", "[]") or "[]")
            out.append(d)
        return out

    # ---------- Numeric Audits ----------

    def replace_numeric_audits(self, doc_id: str, case_id: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        # Preserve previous verified checkmarks for identical (page_no, raw_value) pairs
        prev_verified: set[tuple[int, str]] = set()
        with self.connect() as conn:
            old_rows = conn.execute(
                "SELECT page_no, raw_value FROM numeric_audits WHERE doc_id = ? AND verified = 1",
                (doc_id,),
            ).fetchall()
            for r in old_rows:
                prev_verified.add((int(r["page_no"]), str(r["raw_value"])))
            conn.execute("DELETE FROM numeric_audits WHERE doc_id = ?", (doc_id,))
            for it in items:
                pno = int(it.get("page_no", 1))
                raw_val = str(it.get("raw_value", ""))
                is_ver = 1 if (pno, raw_val) in prev_verified or it.get("verified") else 0
                conn.execute(
                    """
                    INSERT INTO numeric_audits (
                        id, doc_id, case_id, page_no, category, raw_value,
                        normalized_thai, context, line_confidence, severity, note, verified
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        new_id("num"),
                        doc_id,
                        case_id,
                        pno,
                        str(it.get("category", "number")),
                        raw_val,
                        str(it.get("normalized_thai", raw_val)),
                        str(it.get("context", "")),
                        float(it.get("line_confidence", 1.0)),
                        str(it.get("severity", "info")),
                        str(it.get("note", "")),
                        is_ver,
                    ),
                )
        return self.list_numeric_audits(doc_id=doc_id)

    def list_numeric_audits(self, doc_id: str | None = None, case_id: str | None = None) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if doc_id:
                rows = conn.execute(
                    "SELECT * FROM numeric_audits WHERE doc_id = ? ORDER BY page_no ASC, id ASC",
                    (doc_id,),
                ).fetchall()
            elif case_id:
                rows = conn.execute(
                    "SELECT * FROM numeric_audits WHERE case_id = ? ORDER BY doc_id ASC, page_no ASC, id ASC",
                    (case_id,),
                ).fetchall()
            else:
                rows = []
        return [dict(r) for r in rows]

    def set_numeric_audit_verified(self, audit_id: str, verified: bool) -> dict[str, Any] | None:
        with self.connect() as conn:
            conn.execute(
                "UPDATE numeric_audits SET verified = ? WHERE id = ?",
                (1 if verified else 0, audit_id),
            )
            row = conn.execute("SELECT * FROM numeric_audits WHERE id = ?", (audit_id,)).fetchone()
        return dict(row) if row else None

    def verify_all_doc_numbers(self, doc_id: str, verified: bool = True) -> int:
        with self.connect() as conn:
            cur = conn.execute(
                "UPDATE numeric_audits SET verified = ? WHERE doc_id = ?",
                (1 if verified else 0, doc_id),
            )
            return cur.rowcount

    # ---------- Draft Blocks ----------

    def list_draft_blocks(self, case_id: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM draft_blocks WHERE case_id = ? ORDER BY sort_order ASC, created_at ASC",
                (case_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def create_draft_block(
        self,
        case_id: str,
        block_type: str,
        content: str,
        title: str = "",
        document_id: str | None = None,
        is_locked: bool = False,
        sort_order: int | None = None,
    ) -> dict[str, Any]:
        bid = new_id("blk")
        ts = now_iso()
        with self.connect() as conn:
            if sort_order is None:
                row = conn.execute(
                    "SELECT COALESCE(MAX(sort_order), 0) AS mx FROM draft_blocks WHERE case_id = ?",
                    (case_id,),
                ).fetchone()
                sort_order = int(row["mx"]) + 10
            conn.execute(
                """
                INSERT INTO draft_blocks (
                    id, case_id, document_id, block_type, title, content,
                    is_locked, sort_order, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    bid,
                    case_id,
                    document_id,
                    block_type,
                    title,
                    content,
                    1 if is_locked else 0,
                    sort_order,
                    ts,
                    ts,
                ),
            )
            conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (ts, case_id))
            row = conn.execute("SELECT * FROM draft_blocks WHERE id = ?", (bid,)).fetchone()
        return dict(row)

    def update_draft_block(
        self,
        block_id: str,
        content: str | None = None,
        title: str | None = None,
        is_locked: bool | None = None,
        sort_order: int | None = None,
    ) -> dict[str, Any] | None:
        fields: dict[str, Any] = {}
        if content is not None:
            fields["content"] = content
        if title is not None:
            fields["title"] = title
        if is_locked is not None:
            fields["is_locked"] = 1 if is_locked else 0
        if sort_order is not None:
            fields["sort_order"] = int(sort_order)
        if not fields:
            with self.connect() as conn:
                r = conn.execute("SELECT * FROM draft_blocks WHERE id = ?", (block_id,)).fetchone()
                return dict(r) if r else None
        ts = now_iso()
        fields["updated_at"] = ts
        cols = ", ".join(f"{k} = ?" for k in fields)
        vals = list(fields.values()) + [block_id]
        with self.connect() as conn:
            conn.execute(f"UPDATE draft_blocks SET {cols} WHERE id = ?", vals)
            row = conn.execute("SELECT * FROM draft_blocks WHERE id = ?", (block_id,)).fetchone()
            if row:
                conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (ts, row["case_id"]))
        return dict(row) if row else None

    def delete_draft_block(self, block_id: str) -> bool:
        with self.connect() as conn:
            row = conn.execute("SELECT case_id, document_id FROM draft_blocks WHERE id = ?", (block_id,)).fetchone()
            if not row:
                return False
            conn.execute("DELETE FROM draft_blocks WHERE id = ?", (block_id,))
            if row["document_id"]:
                remaining = conn.execute(
                    "SELECT COUNT(*) AS c FROM draft_blocks WHERE document_id = ? AND block_type = 'doc_section'",
                    (row["document_id"],),
                ).fetchone()["c"]
                if remaining == 0:
                    conn.execute("UPDATE documents SET is_in_draft = 0 WHERE id = ?", (row["document_id"],))
            conn.execute("UPDATE cases SET updated_at = ? WHERE id = ?", (now_iso(), row["case_id"]))
        return True

    def reorder_draft_blocks(self, case_id: str, block_ids: list[str]) -> list[dict[str, Any]]:
        with self.connect() as conn:
            for idx, bid in enumerate(block_ids):
                conn.execute(
                    "UPDATE draft_blocks SET sort_order = ?, updated_at = ? WHERE id = ? AND case_id = ?",
                    ((idx + 1) * 10, now_iso(), bid, case_id),
                )
        return self.list_draft_blocks(case_id)

    # ---------- Exports ----------

    def record_export(
        self,
        case_id: str,
        filename: str,
        stored_path: str,
        sha256: str,
        block_count: int,
        unverified_numbers: int,
    ) -> dict[str, Any]:
        eid = new_id("exp")
        ts = now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO export_history (
                    id, case_id, filename, stored_path, sha256,
                    block_count, unverified_numbers, exported_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (eid, case_id, filename, stored_path, sha256, block_count, unverified_numbers, ts),
            )
            row = conn.execute("SELECT * FROM export_history WHERE id = ?", (eid,)).fetchone()
        return dict(row)

    def list_exports(self, case_id: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM export_history WHERE case_id = ? ORDER BY exported_at DESC",
                (case_id,),
            ).fetchall()
        return [dict(r) for r in rows]
