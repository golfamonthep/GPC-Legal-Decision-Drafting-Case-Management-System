/* GPC Decision Intake & Drafting Support App — Client Controller */
(() => {
  "use strict";

  const CATEGORY_LABELS = {
    date: "วันที่",
    order_no: "เลขคำสั่ง",
    letter_no: "เลขที่หนังสือ",
    case_no: "เลขคดี",
    seniority: "ลำดับอาวุโส",
    quantity: "จำนวน",
    percentage: "ร้อยละ",
    statute: "มาตรา/ข้อ",
    year: "ปี พ.ศ.",
  };

  const state = {
    slotCatalog: {},
    cases: [],
    activeCaseId: null,
    bundle: null,
    selectedSlot: null,
    activeDocId: null,
    docDetail: null,
    currentPageNo: 1,
    imageZoom: 100,
    pollTimer: null,
    activeTab: "intake",
    numFilter: "all",
  };

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toThaiDigits(val) {
    const th = "๐๑๒๓๔๕๖๗๘๙";
    return String(val ?? "").replace(/[0-9]/g, (d) => th[Number(d)]);
  }

  function toast(msg, kind = "info") {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    $("toastStack").appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // ---------- Health & Cases ----------

  async function init() {
    try {
      const health = await api("/api/health");
      state.slotCatalog = health.slot_catalog || {};
      const badge = $("ocrEngineBadge");
      if (health.ocr_ready) {
        badge.textContent = "OpenThai 2.2 OCR พร้อมใช้งาน (judge9.onnx)";
        badge.className = "pill pill-ok";
      } else {
        badge.textContent = "ไม่พบโมเดล OpenThai OCR";
        badge.className = "pill pill-neutral";
      }
      populateSlotSelects();
      await refreshCases();
    } catch (err) {
      toast(`เชื่อมต่อเซิร์ฟเวอร์ในเครื่องไม่สำเร็จ: ${err.message}`, "error");
    }
  }

  function populateSlotSelects() {
    const sel = $("revSlotType");
    sel.innerHTML = Object.entries(state.slotCatalog)
      .sort((a, b) => a[1].order - b[1].order)
      .map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`)
      .join("");
  }

  async function refreshCases(query = "") {
    const q = query ? `?q=${encodeURIComponent(query)}` : "";
    const data = await api(`/api/cases${q}`);
    state.cases = data.cases || [];
    $("caseCount").textContent = toThaiDigits(state.cases.length);
    renderCaseList();
  }

  function renderCaseList() {
    const list = $("caseList");
    if (!state.cases.length) {
      list.innerHTML = `<div class="muted-sm" style="padding:12px;">ยังไม่มีงานสำนวน กด "+ เปิดงานใหม่" ด้านบนเพื่อเริ่มต้น</div>`;
      return;
    }
    list.innerHTML = state.cases
      .map((c) => {
        const active = c.id === state.activeCaseId ? "active" : "";
        const alerts = Number(c.pending_alerts || 0);
        const docs = Number(c.doc_count || 0);
        const drafted = Number(c.drafted_doc_count || 0);
        return `
          <div class="case-item ${active}" data-case-id="${esc(c.id)}">
            <div class="case-item-name">${esc(c.petitioner_name)}</div>
            <div class="case-item-sub">${esc(c.black_number ? `รท.${c.black_number}` : "ยังไม่ระบุเลขดำ")} · ${esc(c.subject || "ยังไม่ได้ระบุเรื่อง")}</div>
            <div class="case-item-meta">
              <span class="badge badge-slate">เอกสาร ${toThaiDigits(docs)}</span>
              <span class="badge badge-ok">ลงร่าง ${toThaiDigits(drafted)}</span>
              ${alerts > 0 ? `<span class="badge badge-danger">เตือนเลข ${toThaiDigits(alerts)}</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll(".case-item").forEach((el) => {
      el.addEventListener("click", () => selectCase(el.dataset.caseId));
    });
  }

  async function selectCase(caseId) {
    stopPolling();
    state.activeCaseId = caseId;
    state.activeDocId = null;
    state.docDetail = null;
    await loadCaseBundle();
    renderCaseList();
    $("emptyState").classList.add("hidden");
    $("caseWorkspace").classList.remove("hidden");
    $("uploadPanel").classList.add("hidden");
    switchTab("intake");
  }

  async function loadCaseBundle() {
    if (!state.activeCaseId) return;
    state.bundle = await api(`/api/cases/${state.activeCaseId}`);
    renderCaseWorkspace();
    // Auto-poll if any document is still queued or processing OCR
    const hasRunning = (state.bundle.documents || []).some(
      (d) => d.ocr_status === "queued" || d.ocr_status === "processing"
    );
    if (hasRunning) {
      startPolling();
    } else {
      stopPolling();
    }
  }

  function startPolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(async () => {
      try {
        if (!state.activeCaseId) return stopPolling();
        state.bundle = await api(`/api/cases/${state.activeCaseId}`);
        renderCaseHeader();
        renderSlotGrid();
        renderDocTimeline();
        const stillRunning = (state.bundle.documents || []).some(
          (d) => d.ocr_status === "queued" || d.ocr_status === "processing"
        );
        if (!stillRunning) {
          stopPolling();
          toast("อ่าน OCR เอกสารเสร็จเรียบร้อย พร้อมตรวจคำผิดและตัวเลข", "success");
          await refreshCases($("caseSearchInput").value.trim());
          if (state.activeDocId) {
            await loadDocumentDetail(state.activeDocId);
          }
        }
      } catch (_e) {
        stopPolling();
      }
    }, 900);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function renderCaseWorkspace() {
    renderCaseHeader();
    renderDiscrepancies();
    renderSlotGrid();
    renderDocTimeline();
    renderDraftTab();
  }

  function renderCaseHeader() {
    const c = state.bundle.case;
    const docs = state.bundle.documents || [];
    const blocks = state.bundle.draft_blocks || [];
    const totalAlerts = docs.reduce((acc, d) => acc + Number(d.alert_numbers || 0), 0);

    $("hdrPetitioner").textContent = c.petitioner_name;
    $("hdrBlackNo").textContent = c.black_number
      ? `เรื่องดำที่ ${c.black_number.startsWith("รท.") ? c.black_number : "รท." + c.black_number}`
      : "ยังไม่ระบุเลขดำ รท.";
    $("hdrDocStats").textContent = `เอกสาร ${toThaiDigits(docs.length)} ฉบับ · ลงร่าง ${toThaiDigits(blocks.length)} ส่วน`;
    $("hdrSubject").textContent = c.subject || "ยังไม่ได้ระบุชื่อเรื่อง (กรอกได้ในข้อมูลหัวเรื่อง หรือให้ OCR ดึงจากคำร้องทุกข์)";

    const alertBadge = $("hdrAlertStats");
    if (totalAlerts > 0) {
      alertBadge.textContent = `ตัวเลขรอตรวจ ${toThaiDigits(totalAlerts)} จุด`;
      alertBadge.className = "badge badge-danger";
    } else {
      alertBadge.textContent = "ไม่มีตัวเลขแจ้งเตือนค้าง";
      alertBadge.className = "badge badge-ok";
    }

    const revBadge = $("tabReviewBadge");
    if (totalAlerts > 0) {
      revBadge.textContent = toThaiDigits(totalAlerts);
      revBadge.classList.remove("hidden");
      revBadge.classList.add("has-alert");
    } else {
      revBadge.classList.add("hidden");
    }
    $("tabDraftBadge").textContent = toThaiDigits(blocks.length);
  }

  function renderDiscrepancies() {
    const items = state.bundle.discrepancies || [];
    const box = $("discrepancyBanner");
    if (!items.length) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = `
      <strong>⚠ ตรวจพบตัวเลขคลาดเคลื่อน ๑ หลักระหว่างเอกสารในสำนวนเดียวกัน (${toThaiDigits(items.length)} คู่) — กรุณาตรวจเทียบ PDF ต้นฉบับ:</strong>
      <ul>${items.map((x) => `<li>${esc(x.message)}</li>`).join("")}</ul>
    `;
  }

  // ---------- TAB 1: 6-Slot Upload Cards & Timeline ----------

  function renderSlotGrid() {
    const docs = state.bundle.documents || [];
    const entries = Object.entries(state.slotCatalog).sort((a, b) => a[1].order - b[1].order);
    const grid = $("slotGrid");

    grid.innerHTML = entries
      .map(([key, info]) => {
        const count = docs.filter((d) => d.slot_type === key).length;
        const selected = state.selectedSlot === key ? "selected" : "";
        return `
          <div class="slot-card ${selected}" data-slot="${esc(key)}">
            <div>
              <div class="slot-card-top">
                <div class="slot-title">${esc(info.label)}</div>
                ${count > 0 ? `<span class="badge badge-ok">มีแล้ว ${toThaiDigits(count)} ไฟล์</span>` : `<span class="badge badge-slate">ยังไม่มี</span>`}
              </div>
              <div class="slot-desc">${esc(info.description)}</div>
            </div>
            <div class="slot-footer">
              <span>+ อัปโหลด PDF ลงกล่องนี้</span>
              <span>${esc(info.actor)}</span>
            </div>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll(".slot-card").forEach((card) => {
      card.addEventListener("click", () => openUploadPanel(card.dataset.slot));
      card.addEventListener("dragover", (e) => {
        e.preventDefault();
        card.classList.add("drag-over");
      });
      card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        card.classList.remove("drag-over");
        openUploadPanel(card.dataset.slot);
        if (e.dataTransfer.files && e.dataTransfer.files.length) {
          $("upFile").files = e.dataTransfer.files;
          $("dropZoneLabel").textContent = `เลือกไฟล์แล้ว: ${e.dataTransfer.files[0].name}`;
        }
      });
    });
  }

  function openUploadPanel(slotKey) {
    state.selectedSlot = slotKey;
    const info = state.slotCatalog[slotKey];
    if (!info) return;
    renderSlotGrid();

    $("upSlotType").value = slotKey;
    $("uploadSlotBadge").textContent = info.actor;
    $("uploadSlotTitle").textContent = `อัปโหลดไฟล์เข้ากล่อง: ${info.label}`;
    $("upRoundNo").value = info.default_round || 1;
    $("upDocDate").value = "";
    $("upDocNo").value = "";
    $("upFile").value = "";
    $("dropZoneLabel").textContent = "คลิกเลือกไฟล์ PDF หรือลากไฟล์มาวางตรงนี้";

    // Populate respondent dropdown from case metadata
    const respondents = state.bundle.case.respondents || [];
    const rSel = $("upRespondentSelect");
    const needsResp = Boolean(info.needs_respondent);
    $("upRespondentGroup").classList.toggle("hidden", !needsResp);
    $("upRespondentNameGroup").classList.toggle("hidden", !needsResp);
    $("upRepGroup").classList.toggle("hidden", !needsResp || info.actor === "ผู้ร้องทุกข์");
    $("upVerbGroup").classList.toggle("hidden", !(slotKey === "rebuttal_1" || slotKey === "rebuttal_next"));

    if (respondents.length) {
      rSel.innerHTML = respondents
        .map(
          (r, i) =>
            `<option value="${i + 1}" data-name="${esc(r.name)}" data-rep="${esc(r.representative || "")}">คู่กรณีที่ ${toThaiDigits(i + 1)}: ${esc(r.name)}</option>`
        )
        .join("");
      $("upRespondentName").value = respondents[0].name || "";
      $("upRepresentative").value = respondents[0].representative || "";
    } else {
      rSel.innerHTML = `<option value="1">คู่กรณีในการร้องทุกข์ที่ ๑</option>`;
      $("upRespondentName").value = "";
      $("upRepresentative").value = "";
    }

    $("uploadPanel").classList.remove("hidden");
    $("uploadPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderDocTimeline() {
    const docs = state.bundle.documents || [];
    const container = $("docTimeline");
    if (!docs.length) {
      container.innerHTML = `<div class="empty-inline">ยังไม่มีไฟล์เอกสารในสำนวนนี้ — คลิกเลือกกล่องด้านบน (เริ่มจาก ๑. คำร้องทุกข์) เพื่ออัปโหลด PDF ครับ</div>`;
      return;
    }

    container.innerHTML = docs
      .map((d, idx) => {
        const slotInfo = state.slotCatalog[d.slot_type] || { label: d.slot_type, short: d.slot_type };
        const isBusy = d.ocr_status === "queued" || d.ocr_status === "processing";
        const pct = d.ocr_progress_total > 0 ? Math.round((d.ocr_progress_done / d.ocr_progress_total) * 100) : 10;

        let statusBadge = "";
        if (d.ocr_status === "queued") statusBadge = `<span class="badge badge-gold">รอคิวอ่าน OCR...</span>`;
        else if (d.ocr_status === "processing")
          statusBadge = `<span class="badge badge-gold">กำลังอ่าน OCR หน้า ${toThaiDigits(d.ocr_progress_done)}/${toThaiDigits(d.ocr_progress_total || "?")}</span>`;
        else if (d.ocr_status === "error") statusBadge = `<span class="badge badge-danger">อ่านไม่สำเร็จ</span>`;
        else if (d.is_in_draft) statusBadge = `<span class="badge badge-ok">✓ นำลงฉบับร่างแล้ว</span>`;
        else statusBadge = `<span class="badge badge-navy">อ่าน OCR เสร็จ · รอตรวจและนำลงร่าง</span>`;

        const alertBadge =
          Number(d.alert_numbers || 0) > 0
            ? `<span class="badge badge-danger">เตือนตัวเลข ${toThaiDigits(d.alert_numbers)}</span>`
            : d.ocr_status === "done"
            ? `<span class="badge badge-slate">ตัวเลข ${toThaiDigits(d.verified_numbers || 0)}/${toThaiDigits(d.total_numbers || 0)}</span>`
            : "";

        const respLabel = d.respondent_name
          ? ` · คู่กรณีที่ ${toThaiDigits(d.respondent_index)}: ${d.respondent_name}`
          : "";
        const dateLabel = d.doc_date_text ? ` · ลงวันที่ ${toThaiDigits(d.doc_date_text)}` : "";
        const confLabel = d.ocr_status === "done" && d.avg_confidence ? ` · ความมั่นใจ ${(d.avg_confidence * 100).toFixed(1)}%` : "";

        return `
          <div class="doc-row" data-doc-id="${esc(d.id)}">
            <div class="doc-row-main">
              <div class="doc-row-title">
                <span>${toThaiDigits(idx + 1)}. ${esc(slotInfo.short)} (ครั้งที่ ${toThaiDigits(d.round_no)})</span>
                ${statusBadge}
                ${alertBadge}
              </div>
              <div class="doc-row-sub">
                ไฟล์: <strong>${esc(d.original_filename)}</strong> (${toThaiDigits(d.page_count || 0)} หน้า)${esc(respLabel)}${esc(dateLabel)}${esc(confLabel)}
              </div>
              ${d.ocr_error ? `<div class="audit-note">${esc(d.ocr_error)}</div>` : ""}
              ${
                isBusy
                  ? `<div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${pct}%"></div></div>`
                  : ""
              }
            </div>
            <div class="doc-row-actions">
              <button class="btn btn-secondary btn-sm btn-open-review" data-doc-id="${esc(d.id)}" ${isBusy ? "disabled" : ""}>ตรวจ OCR &amp; ตัวเลข</button>
              <button class="btn ${d.is_in_draft ? "btn-ghost" : "btn-success"} btn-sm btn-quick-append" data-doc-id="${esc(d.id)}" ${d.ocr_status !== "done" ? "disabled" : ""}>
                ${d.is_in_draft ? "อัปเดตลงร่าง" : "นำเข้าต่อท้ายร่าง"}
              </button>
              <button class="btn btn-danger-ghost btn-sm btn-del-doc" data-doc-id="${esc(d.id)}" title="ลบเอกสารนี้">ลบ</button>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll(".btn-open-review").forEach((b) =>
      b.addEventListener("click", () => openReviewForDoc(b.dataset.docId))
    );
    container.querySelectorAll(".btn-quick-append").forEach((b) =>
      b.addEventListener("click", () => appendDocToDraft(b.dataset.docId, b.textContent.includes("อัปเดต")))
    );
    container.querySelectorAll(".btn-del-doc").forEach((b) =>
      b.addEventListener("click", () => deleteDocument(b.dataset.docId))
    );
  }

  // ---------- TAB 2: Side-by-Side OCR, Spellcheck & Numeric Verification ----------

  async function openReviewForDoc(docId) {
    state.activeDocId = docId;
    state.currentPageNo = 1;
    switchTab("review");
    await loadDocumentDetail(docId);
  }

  async function loadDocumentDetail(docId) {
    const docs = state.bundle?.documents || [];
    const sel = $("reviewDocSelect");
    sel.innerHTML = docs
      .map((d) => {
        const s = state.slotCatalog[d.slot_type]?.short || d.slot_type;
        return `<option value="${esc(d.id)}" ${d.id === docId ? "selected" : ""}>${esc(s)} — ${esc(d.original_filename)}</option>`;
      })
      .join("");

    if (!docId && docs.length) {
      docId = docs[0].id;
      state.activeDocId = docId;
    }
    if (!docId) {
      $("reviewEmpty").classList.remove("hidden");
      $("reviewWorkspace").classList.add("hidden");
      return;
    }

    $("reviewEmpty").classList.add("hidden");
    $("reviewWorkspace").classList.remove("hidden");
    $("autoFixBanner").classList.add("hidden");

    const data = await api(`/api/documents/${docId}`);
    state.docDetail = data;
    const d = data.document;

    $("reviewEnginePill").textContent = d.ocr_engine || d.ocr_status;
    $("revSlotType").value = d.slot_type;
    $("revRespondentName").value = d.respondent_name || "";
    $("revRepresentative").value = d.representative_name || "";
    $("revRoundNo").value = d.round_no || 1;
    $("revDocDate").value = d.doc_date_text || "";
    $("revDocNo").value = d.doc_number || "";
    $("reviewTextEditor").value = d.edited_text || d.cleaned_text || d.raw_text || "";

    $("btnAppendToDraft").textContent = d.is_in_draft ? "อัปเดตข้อความเอกสารนี้ลงร่าง" : "นำเข้าต่อท้ายฉบับร่าง →";

    if (state.currentPageNo > (data.pages?.length || 1)) state.currentPageNo = 1;
    renderPageViewer();
    renderNumericAudits(data.numeric_audits || []);
    renderSpellingIssues(data.proofread || { issues: [], summary: { total: 0 } });
  }

  function renderPageViewer() {
    const pages = state.docDetail?.pages || [];
    if (!pages.length) {
      $("pageIndicator").textContent = "ไม่มีภาพหน้า";
      $("pdfPageImage").removeAttribute("src");
      $("pageMetaStrip").textContent = "รอการอ่าน OCR...";
      return;
    }
    const pg = pages.find((p) => p.page_no === state.currentPageNo) || pages[0];
    state.currentPageNo = pg.page_no;
    $("pageIndicator").textContent = `หน้า ${toThaiDigits(pg.page_no)} / ${toThaiDigits(pages.length)}`;
    const img = $("pdfPageImage");
    img.src = pg.image_url;
    img.style.width = `${state.imageZoom}%`;

    const modeMap = {
      digital_pdf: "PDF ดิจิทัล (Text Layer สะอาด)",
      ocr_200dpi: "OpenThai 2.2.1 OCR (200 DPI)",
      ocr_250dpi_rescue: "OpenThai 2.2.1 OCR (250 DPI Rescue)",
    };
    const lowStr = pg.low_conf_count > 0 ? ` · บรรทัดความมั่นใจต่ำ ${toThaiDigits(pg.low_conf_count)} บรรทัด` : "";
    $("pageMetaStrip").textContent = `${modeMap[pg.extraction_mode] || pg.extraction_mode} · ความมั่นใจเฉลี่ย ${(pg.avg_confidence * 100).toFixed(1)}%${lowStr}`;
  }

  function renderNumericAudits(audits) {
    $("numCountBadge").textContent = toThaiDigits(audits.length);
    const verifiedCount = audits.filter((a) => a.verified).length;
    $("numVerifySummary").textContent = `ยืนยันตรงต้นฉบับแล้ว ${toThaiDigits(verifiedCount)} / ${toThaiDigits(audits.length)} รายการ`;

    const list = $("numericAuditList");
    if (!audits.length) {
      list.innerHTML = `<div class="muted-sm" style="padding:12px;">ไม่พบตัวเลข วันที่ หรือเลขคำสั่งในข้อความนี้</div>`;
      return;
    }
    // Sort: critical first, then warning, then info, then page
    const rank = { critical: 0, warning: 1, info: 2 };
    const filtered = audits.filter((a) => {
      if (state.numFilter === "alerts") return a.severity === "critical" || a.severity === "warning";
      if (state.numFilter === "unverified") return !a.verified;
      return true;
    });
    const sorted = [...filtered].sort((a, b) => {
      if (a.verified !== b.verified) return a.verified - b.verified;
      const ra = rank[a.severity] ?? 3;
      const rb = rank[b.severity] ?? 3;
      return ra - rb || a.page_no - b.page_no;
    });
    if (!sorted.length) {
      list.innerHTML = `<div class="muted-sm" style="padding:12px;">ไม่มีรายการตัวเลขตามตัวกรองที่เลือก</div>`;
      return;
    }

    list.innerHTML = sorted
      .map((a) => {
        const cat = CATEGORY_LABELS[a.category] || a.category;
        const sevCls = a.verified ? "verified" : `sev-${a.severity}`;
        const badgeCls =
          a.severity === "critical" ? "badge-danger" : a.severity === "warning" ? "badge-warn" : "badge-slate";
        return `
          <div class="audit-card ${sevCls}">
            <div class="audit-card-head">
              <div>
                <span class="badge ${badgeCls}">${esc(cat)}</span>
                <span class="muted-sm">หน้า ${toThaiDigits(a.page_no)}</span>
              </div>
              <label class="checkbox-label" style="font-size:12px;">
                <input type="checkbox" class="chk-verify-num" data-audit-id="${esc(a.id)}" ${a.verified ? "checked" : ""} />
                ยืนยันตรงต้นฉบับ
              </label>
            </div>
            <div class="audit-val" data-jump-page="${a.page_no}" title="คลิกเพื่อเปิดภาพ PDF หน้า ${a.page_no}">${esc(a.normalized_thai)}</div>
            <div class="audit-ctx">"...${esc(a.context)}..."</div>
            ${a.note ? `<div class="audit-note">⚠ ${esc(a.note)}</div>` : ""}
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-jump-page]").forEach((el) => {
      el.addEventListener("click", () => {
        state.currentPageNo = Number(el.dataset.jumpPage) || 1;
        renderPageViewer();
      });
    });

    list.querySelectorAll(".chk-verify-num").forEach((chk) => {
      chk.addEventListener("change", async () => {
        try {
          await api(`/api/audits/${chk.dataset.auditId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ verified: chk.checked }),
          });
          await loadDocumentDetail(state.activeDocId);
          await loadCaseBundle();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  function renderSpellingIssues(proof) {
    const issues = proof.issues || [];
    $("spellCountBadge").textContent = toThaiDigits(issues.length);
    $("spellSummaryText").textContent = issues.length
      ? `พบจุดควรแก้ ${toThaiDigits(issues.length)} รายการ`
      : "✓ ไม่พบคำผิด สระอำแตก หรือเลขอารบิกปน";

    const list = $("spellingIssueList");
    if (!issues.length) {
      list.innerHTML = `<div class="muted-sm" style="padding:12px;">ข้อความสะอาด ตรงหลักภาษาไทยราชการและเลขไทยครบถ้วน</div>`;
      return;
    }

    list.innerHTML = issues
      .map(
        (it) => `
          <div class="audit-card sev-${esc(it.severity)}">
            <div class="audit-card-head">
              <strong>${esc(it.found)} → <span style="color:var(--success)">${esc(it.suggestion)}</span></strong>
              <span class="badge ${it.severity === "critical" ? "badge-danger" : "badge-warn"}">${esc(it.type)}</span>
            </div>
            <div class="audit-ctx">${esc(it.reason)}</div>
            <div class="audit-ctx">"...${esc(it.context)}..."</div>
          </div>
        `
      )
      .join("");
  }

  // ---------- TAB 3: Draft Composer & Live Official A4 Preview ----------

  function renderDraftTab() {
    const blocks = state.bundle?.draft_blocks || [];
    const list = $("draftBlockList");

    if (!blocks.length) {
      list.innerHTML = `<div class="empty-inline">ยังไม่มีเนื้อหาในฉบับร่าง — อัปโหลดเอกสารในแท็บ ๑ แล้วกด <strong>"นำเข้าต่อท้ายฉบับร่าง"</strong></div>`;
    } else {
      list.innerHTML = blocks
        .map(
          (b, idx) => `
            <div class="draft-block-card" data-block-id="${esc(b.id)}">
              <div class="draft-block-head">
                <div class="draft-block-title">ส่วนที่ ${toThaiDigits(idx + 1)} · ${esc(b.title || b.block_type)}</div>
                <div>
                  ${b.is_locked ? `<span class="badge badge-gold">🔒 แก้ไขแล้ว (ไม่ถูกทับ)</span>` : `<span class="badge badge-slate">จาก OCR</span>`}
                </div>
              </div>
              <textarea class="draft-block-textarea" data-block-id="${esc(b.id)}">${esc(b.content)}</textarea>
              <div class="draft-block-foot">
                <div style="display:flex;gap:4px;">
                  <button class="btn btn-ghost btn-xs btn-move-up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""}>▲ ขึ้น</button>
                  <button class="btn btn-ghost btn-xs btn-move-down" data-idx="${idx}" ${idx === blocks.length - 1 ? "disabled" : ""}>▼ ลง</button>
                  <button class="btn btn-danger-ghost btn-xs btn-del-block" data-block-id="${esc(b.id)}">ลบ</button>
                </div>
                <button class="btn btn-primary btn-xs btn-save-block" data-block-id="${esc(b.id)}">บันทึกบล็อกนี้</button>
              </div>
            </div>
          `
        )
        .join("");

      list.querySelectorAll(".btn-save-block").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const bid = btn.dataset.blockId;
          const ta = list.querySelector(`textarea[data-block-id="${bid}"]`);
          try {
            await api(`/api/draft/blocks/${bid}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content: ta.value }),
            });
            toast("บันทึกและล็อกบล็อกนี้แล้ว (การนำเข้าเอกสารรอบหน้าจะไม่เขียนทับ)", "success");
            await loadCaseBundle();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });

      list.querySelectorAll(".btn-del-block").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("ยืนยันลบบล็อกนี้ออกจากฉบับร่าง?")) return;
          try {
            await api(`/api/draft/blocks/${btn.dataset.blockId}`, { method: "DELETE" });
            toast("ลบบล็อกออกจากฉบับร่างแล้ว");
            await loadCaseBundle();
          } catch (err) {
            toast(err.message, "error");
          }
        });
      });

      list.querySelectorAll(".btn-move-up").forEach((btn) =>
        btn.addEventListener("click", () => moveBlock(Number(btn.dataset.idx), -1))
      );
      list.querySelectorAll(".btn-move-down").forEach((btn) =>
        btn.addEventListener("click", () => moveBlock(Number(btn.dataset.idx), 1))
      );
    }

    // Export history
    const exps = state.bundle?.exports || [];
    $("exportHistoryList").innerHTML = exps.length
      ? exps
          .slice(0, 6)
          .map(
            (e) =>
              `<div>• <strong>${esc(e.filename)}</strong> (${esc(e.exported_at.slice(0, 16).replace("T", " "))} · ${toThaiDigits(e.block_count)} บล็อก)</div>`
          )
          .join("")
      : `<div>ยังไม่มีประวัติการส่งออก Word</div>`;

    renderA4Preview();
  }

  async function moveBlock(idx, delta) {
    const blocks = [...(state.bundle?.draft_blocks || [])];
    const target = idx + delta;
    if (target < 0 || target >= blocks.length) return;
    [blocks[idx], blocks[target]] = [blocks[target], blocks[idx]];
    try {
      await api(`/api/cases/${state.activeCaseId}/draft/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ block_ids: blocks.map((b) => b.id) }),
      });
      await loadCaseBundle();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderA4Preview() {
    const prev = state.bundle?.preview;
    if (!prev) return;
    const h = prev.header;
    const cl = prev.closing_skeleton;

    const partyRows = `
      <tr>
        <td class="a4-party-left">${esc(h.petitioner_name)}</td>
        <td class="a4-party-role">${esc(h.petitioner_role)}</td>
      </tr>
      <tr>
        <td class="a4-party-between">ระหว่าง</td>
        <td></td>
      </tr>
      ${h.respondents
        .map(
          (r) => `
          <tr>
            <td class="a4-party-left">${esc(r.name)}</td>
            <td class="a4-party-role">${esc(r.role)}</td>
          </tr>`
        )
        .join("")}
    `;

    const bodyHtml = prev.narrative_blocks.length
      ? prev.narrative_blocks
          .map((blk) => blk.paragraphs.map((p) => `<p class="a4-para">${esc(p)}</p>`).join(""))
          .join("")
      : `<div class="a4-placeholder">[ยังไม่มีเนื้อหาจากเอกสาร — อัปโหลด PDF และกดนำเข้าต่อท้ายฉบับร่างเพื่อดูตัวอย่างเต็ม]</div>`;

    const sigsHtml = (cl.committee_members || [])
      .map(
        (m) => `
          <div class="a4-sig-row">
            <div class="a4-sig-center">
              <div>${esc(m.name)}</div>
              <div>${esc(m.role)}</div>
            </div>
            <div>${esc(m.extra || "")}</div>
          </div>`
      )
      .join("");

    $("a4PreviewSheet").innerHTML = `
      <div class="a4-top-grid">
        <div></div>
        <div class="a4-center-col">
          <img src="/assets/garuda.png" alt="ตราครุฑ" class="a4-garuda" />
          <div class="a4-heading">${esc(h.heading)}</div>
        </div>
        <div class="a4-case-nums">
          <div>${esc(h.black_display)}</div>
          <div>${esc(h.red_display)}</div>
        </div>
      </div>
      <div class="a4-committee">${esc(h.committee_title)}</div>
      <div class="a4-date">${esc(h.date_line)}</div>
      <table class="a4-party-table">${partyRows}</table>
      <div class="a4-subject"><strong>เรื่อง</strong>&nbsp;&nbsp;${esc(h.subject)}</div>
      ${bodyHtml}
      <p class="a4-para" style="margin-top:16px;">${esc(cl.meeting_line)}</p>
      <div class="a4-placeholder">
        <div>${esc(cl.issues_placeholder)}</div>
        <div style="margin-top:6px;">${esc(cl.law_placeholder)}</div>
        <div style="margin-top:4px;">${esc(cl.fact_placeholder)}</div>
        <div style="margin-top:6px;"><strong>${esc(cl.verdict_placeholder)}</strong></div>
      </div>
      <p class="a4-para">${esc(cl.court_right)}</p>
      <div class="a4-sigs">${sigsHtml}</div>
    `;
  }

  // ---------- Actions ----------

  async function appendDocToDraft(docId, replaceExisting = false) {
    try {
      if (state.activeDocId === docId && state.activeTab === "review") {
        await saveReviewChanges(true);
      }
      const res = await api(`/api/cases/${state.activeCaseId}/draft/append`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_id: docId, replace_existing: replaceExisting }),
      });
      if (res.action === "already_in_draft") {
        if (confirm("เอกสารนี้อยู่ในฉบับร่างแล้ว ต้องการอัปเดตข้อความของเฉพาะเอกสารนี้ทับในฉบับร่างหรือไม่? (ส่วนอื่นคงเดิม)")) {
          return appendDocToDraft(docId, true);
        }
        return;
      }
      toast(res.message || "นำเอกสารเข้าฉบับร่างแล้ว", "success");
      await loadCaseBundle();
      await refreshCases($("caseSearchInput").value.trim());
      switchTab("draft");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function deleteDocument(docId) {
    if (!confirm("ยืนยันลบไฟล์เอกสารนี้? (หากนำลงฉบับร่างไว้แล้ว ข้อความในร่างจะยังอยู่จนกว่าจะลบแยก)")) return;
    try {
      await api(`/api/documents/${docId}`, { method: "DELETE" });
      if (state.activeDocId === docId) {
        state.activeDocId = null;
        state.docDetail = null;
      }
      toast("ลบไฟล์เอกสารแล้ว");
      await loadCaseBundle();
      await refreshCases($("caseSearchInput").value.trim());
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function saveReviewChanges(silent = false) {
    if (!state.activeDocId) return;
    const payload = {
      slot_type: $("revSlotType").value,
      respondent_name: $("revRespondentName").value,
      representative_name: $("revRepresentative").value,
      round_no: Number($("revRoundNo").value) || 1,
      doc_date_text: $("revDocDate").value,
      doc_number: $("revDocNo").value,
      edited_text: $("reviewTextEditor").value,
    };
    const res = await api(`/api/documents/${state.activeDocId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderNumericAudits(res.numeric_audits || []);
    renderSpellingIssues(res.proofread || { issues: [], summary: { total: 0 } });
    await loadCaseBundle();
    if (!silent) toast("บันทึกข้อความและตรวจสอบตัวเลข–คำผิดใหม่เรียบร้อย", "success");
  }

  async function runAutoFix() {
    if (!state.activeDocId) return;
    try {
      const res = await api(`/api/documents/${state.activeDocId}/autofix`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: $("reviewTextEditor").value, convert_thai_digits: true }),
      });
      $("reviewTextEditor").value = res.document.edited_text || "";
      renderNumericAudits(res.numeric_audits || []);
      renderSpellingIssues(res.proofread || { issues: [], summary: { total: 0 } });
      const banner = $("autoFixBanner");
      if (res.changes && res.changes.length) {
        banner.textContent = "แก้ไขอัตโนมัติแล้ว: " + res.changes.map((c) => `${c.rule} (${toThaiDigits(c.count)})`).join(" · ");
        banner.classList.remove("hidden");
        toast("แก้คำผิดและแปลงเป็นเลขไทยเรียบร้อย", "success");
      } else {
        banner.textContent = "ไม่พบคำผิด สระอำแตก หรือเลขอารบิกเพิ่มเติม";
        banner.classList.remove("hidden");
        toast("ข้อความสะอาดแล้ว ไม่มีรายการต้องแก้อัตโนมัติ");
      }
      await loadCaseBundle();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function exportDocx() {
    if (!state.activeCaseId) return;
    const docs = state.bundle?.documents || [];
    const alerts = docs.reduce((acc, d) => acc + Number(d.alert_numbers || 0), 0);
    if (alerts > 0) {
      const ok = confirm(
        `ยังมีตัวเลขที่ระบบแจ้งเตือนและยังไม่ติ๊กยืนยันอีก ${alerts} จุด\nต้องการส่งออกไฟล์ Word (.docx) เลยหรือไม่?`
      );
      if (!ok) return;
    }
    window.location.href = `/api/cases/${state.activeCaseId}/export-docx`;
    setTimeout(() => loadCaseBundle(), 1200);
  }

  // ---------- Modal: Create / Edit Case ----------

  function openCaseModal(existingCase = null) {
    $("caseModalTitle").textContent = existingCase ? "แก้ไขข้อมูลหัวเรื่องคำวินิจฉัย / คู่กรณี" : "เปิดงานสำนวนใหม่";
    $("cfCaseId").value = existingCase ? existingCase.id : "";
    $("cfPetitionerName").value = existingCase ? existingCase.petitioner_name : "";
    $("cfPetitionerPos").value = existingCase ? existingCase.petitioner_position : "";
    $("cfBlackNo").value = existingCase ? existingCase.black_number : "";
    $("cfRedNo").value = existingCase ? existingCase.red_number : "";
    $("cfMonth").value = existingCase ? existingCase.decision_month_text : "";
    $("cfYear").value = existingCase ? existingCase.decision_year_be || "๒๕๖๙" : "๒๕๖๙";
    $("cfSubject").value = existingCase ? existingCase.subject : "";
    $("cfRespondents").value = existingCase
      ? (existingCase.respondents || []).map((r) => r.name).join("\n")
      : "";
    $("cfMeetingNo").value = existingCase ? existingCase.meeting_no : "";
    $("cfMeetingDate").value = existingCase ? existingCase.meeting_date_text : "";
    $("btnDeleteCase").classList.toggle("hidden", !existingCase);
    $("caseModal").classList.remove("hidden");
    $("cfPetitionerName").focus();
  }

  function closeCaseModal() {
    $("caseModal").classList.add("hidden");
  }

  // ---------- Tab Switching ----------

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-pane").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
    if (tabName === "review" && state.bundle?.documents?.length && !state.activeDocId) {
      loadDocumentDetail(state.bundle.documents[0].id);
    }
  }

  // ---------- Wire Events ----------

  function bindEvents() {
    $("btnNewCase").addEventListener("click", () => openCaseModal(null));
    $("btnNewCaseHero").addEventListener("click", () => openCaseModal(null));
    $("btnEditCaseMeta").addEventListener("click", () => openCaseModal(state.bundle?.case));
    $("btnCloseCaseModal").addEventListener("click", closeCaseModal);
    $("btnCancelCaseModal").addEventListener("click", closeCaseModal);

    $("caseSearchInput").addEventListener("input", (e) => refreshCases(e.target.value.trim()));

    $("caseForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const cid = $("cfCaseId").value;
      const respLines = $("cfRespondents")
        .value.split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name }));

      const payload = {
        petitioner_name: $("cfPetitionerName").value.trim(),
        title: $("cfPetitionerName").value.trim(),
        petitioner_position: $("cfPetitionerPos").value.trim(),
        black_number: $("cfBlackNo").value.trim(),
        red_number: $("cfRedNo").value.trim(),
        decision_month_text: $("cfMonth").value.trim(),
        decision_year_be: $("cfYear").value.trim() || "๒๕๖๙",
        subject: $("cfSubject").value.trim(),
        respondents: respLines,
        meeting_no: $("cfMeetingNo").value.trim(),
        meeting_date_text: $("cfMeetingDate").value.trim(),
      };

      try {
        if (cid) {
          await api(`/api/cases/${cid}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          toast("บันทึกข้อมูลหัวเรื่องแล้ว", "success");
          closeCaseModal();
          await loadCaseBundle();
          await refreshCases($("caseSearchInput").value.trim());
        } else {
          const res = await api("/api/cases", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          toast("เปิดงานสำนวนใหม่เรียบร้อย พร้อมอัปโหลดไฟล์ PDF", "success");
          closeCaseModal();
          await refreshCases();
          await selectCase(res.case.id);
        }
      } catch (err) {
        toast(err.message, "error");
      }
    });

    $("btnDeleteCase").addEventListener("click", async () => {
      const cid = $("cfCaseId").value;
      if (!cid || !confirm("ยืนยันลบงานสำนวนนี้พร้อมไฟล์ PDF และฉบับร่างทั้งหมด?")) return;
      try {
        await api(`/api/cases/${cid}`, { method: "DELETE" });
        closeCaseModal();
        state.activeCaseId = null;
        state.bundle = null;
        $("caseWorkspace").classList.add("hidden");
        $("emptyState").classList.remove("hidden");
        await refreshCases();
        toast("ลบงานสำนวนแล้ว");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.querySelectorAll(".tab-btn").forEach((b) =>
      b.addEventListener("click", () => switchTab(b.dataset.tab))
    );

    // Upload form events
    $("btnCloseUpload").addEventListener("click", () => {
      state.selectedSlot = null;
      $("uploadPanel").classList.add("hidden");
      renderSlotGrid();
    });
    $("upFile").addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      $("dropZoneLabel").textContent = f ? `เลือกไฟล์แล้ว: ${f.name} (${(f.size / 1024 / 1024).toFixed(2)} MB)` : "คลิกเลือกไฟล์ PDF หรือลากไฟล์มาวางตรงนี้";
    });
    $("upRespondentSelect").addEventListener("change", (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.dataset.name) {
        $("upRespondentName").value = opt.dataset.name;
        $("upRepresentative").value = opt.dataset.rep || "";
      }
    });

    $("uploadForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = $("upFile").files?.[0];
      if (!file) return toast("กรุณาเลือกไฟล์ PDF ก่อนอัปโหลด", "error");
      const btn = $("btnStartUpload");
      btn.disabled = true;
      btn.textContent = "กำลังอัปโหลด...";
      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("slot_type", $("upSlotType").value);
        fd.append("respondent_index", $("upRespondentSelect").value || "1");
        fd.append("respondent_name", $("upRespondentName").value.trim());
        fd.append("representative_name", $("upRepresentative").value.trim());
        fd.append("round_no", $("upRoundNo").value || "1");
        fd.append("doc_date_text", $("upDocDate").value.trim());
        fd.append("doc_number", $("upDocNo").value.trim());
        fd.append("verb_style", $("upVerbStyle").value || "โต้แย้ง");
        fd.append("trim_boilerplate", $("upTrimBoilerplate").checked ? "1" : "0");
        fd.append("force_ocr", $("upForceOcr").checked ? "1" : "0");
        fd.append("dewarp", $("upDewarp").checked ? "1" : "0");

        await api(`/api/cases/${state.activeCaseId}/documents`, { method: "POST", body: fd });
        toast("อัปโหลดสำเร็จ! กำลังอ่านเอกสารด้วย OpenThai 2.2 OCR...", "success");
        $("uploadPanel").classList.add("hidden");
        state.selectedSlot = null;
        await loadCaseBundle();
        await refreshCases($("caseSearchInput").value.trim());
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "อัปโหลดและเริ่ม OCR ทันที";
      }
    });

    // Review tab events
    $("reviewDocSelect").addEventListener("change", (e) => {
      state.activeDocId = e.target.value;
      state.currentPageNo = 1;
      loadDocumentDetail(state.activeDocId);
    });
    $("btnPrevPage").addEventListener("click", () => {
      if (state.currentPageNo > 1) {
        state.currentPageNo -= 1;
        renderPageViewer();
      }
    });
    $("btnNextPage").addEventListener("click", () => {
      const maxP = state.docDetail?.pages?.length || 1;
      if (state.currentPageNo < maxP) {
        state.currentPageNo += 1;
        renderPageViewer();
      }
    });
    $("btnZoomIn").addEventListener("click", () => {
      state.imageZoom = Math.min(240, state.imageZoom + 20);
      renderPageViewer();
    });
    $("btnZoomOut").addEventListener("click", () => {
      state.imageZoom = Math.max(60, state.imageZoom - 20);
      renderPageViewer();
    });
    $("btnSaveReview").addEventListener("click", () => saveReviewChanges(false).catch((e) => toast(e.message, "error")));
    $("btnAutoFix").addEventListener("click", runAutoFix);
    $("btnAutoFixInline").addEventListener("click", runAutoFix);
    $("btnAppendToDraft").addEventListener("click", () => {
      if (!state.activeDocId) return;
      const inDraft = Boolean(state.docDetail?.document?.is_in_draft);
      appendDocToDraft(state.activeDocId, inDraft);
    });
    $("btnRestoreRaw").addEventListener("click", () => {
      if (!state.docDetail?.document) return;
      if (confirm("ดึงข้อความต้นฉบับ OCR เต็ม (ยังไม่ตัดหัวกระดาษ) มาแสดงในช่องแก้ไข?")) {
        $("reviewTextEditor").value = state.docDetail.document.raw_text || "";
      }
    });
    $("btnReOcrForce").addEventListener("click", async () => {
      if (!state.activeDocId) return;
      if (!confirm("ต้องการบังคับอ่าน PDF ฉบับนี้ใหม่ทุกหน้าด้วย OpenThai 2.2 OCR หรือไม่?")) return;
      try {
        await api(`/api/documents/${state.activeDocId}/reocr`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force_ocr: true }),
        });
        toast("เริ่มอ่าน OCR ใหม่ทุกหน้าแล้ว...", "info");
        await loadCaseBundle();
        switchTab("intake");
      } catch (err) {
        toast(err.message, "error");
      }
    });
    $("btnVerifyAllNums").addEventListener("click", async () => {
      if (!state.activeDocId) return;
      try {
        await api(`/api/documents/${state.activeDocId}/verify-all-numbers`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ verified: true }),
        });
        await loadDocumentDetail(state.activeDocId);
        await loadCaseBundle();
        toast("ยืนยันตัวเลขในเอกสารนี้ครบทุกรายการแล้ว", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.querySelectorAll(".num-filter-btn").forEach((b) => {
      b.addEventListener("click", () => {
        state.numFilter = b.dataset.filter || "all";
        document.querySelectorAll(".num-filter-btn").forEach((x) => {
          x.classList.toggle("btn-primary", x === b);
          x.classList.toggle("btn-ghost", x !== b);
        });
        renderNumericAudits(state.docDetail?.numeric_audits || []);
      });
    });

    document.querySelectorAll(".audit-tab-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll(".audit-tab-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        const isNum = b.dataset.auditTab === "numbers";
        $("auditNumbersPane").classList.toggle("hidden", !isNum);
        $("auditSpellingPane").classList.toggle("hidden", isNum);
      });
    });

    // Draft & Export events
    $("btnExportDocx").addEventListener("click", exportDocx);
    $("btnExportDocxTop").addEventListener("click", exportDocx);
    $("btnAddTransition").addEventListener("click", async () => {
      const txt = prompt(
        "พิมพ์ข้อความกระบวนพิจารณาที่ต้องการเพิ่มต่อท้ายฉบับร่าง:",
        "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบแล้ว"
      );
      if (!txt || !txt.trim()) return;
      try {
        await api(`/api/cases/${state.activeCaseId}/draft/blocks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ block_type: "transition", title: "ข้อความกระบวนพิจารณา", content: txt.trim() }),
        });
        toast("เพิ่มข้อความกระบวนพิจารณาต่อท้ายฉบับร่างแล้ว", "success");
        await loadCaseBundle();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  bindEvents();
  init();
})();
