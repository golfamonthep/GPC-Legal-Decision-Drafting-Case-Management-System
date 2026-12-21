"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
  LogOut,
  Users,
  RefreshCw,
} from "lucide-react";
import AdminUsersModal from "./AdminUsersModal";
import type { UserRole } from "@/lib/types";
import {
  INTAKE_SLOT_CATALOG,
  type CrossDocDiscrepancy,
  type IntakeCase,
  type IntakeCaseSummary,
  type IntakeDocument,
  type IntakeSlotType,
} from "@/lib/types";
import type { OfficialPreviewModel } from "@/lib/draftComposer";
import { proofreadText, toThaiDigits } from "@/lib/proofreader";
import {
  deletePagePreviews,
  loadPagePreviews,
  processUploadedFileInBrowser,
  savePagePreviews,
} from "./pdfClientProcessor";
import {
  buildBrowserBundle,
  createBrowserCase,
  deleteBrowserCase,
  getBrowserCase,
  listBrowserCaseSummaries,
  patchBrowserCase,
  saveBrowserCase,
} from "./browserCaseOps";

const CATEGORY_LABELS: Record<string, string> = {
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

const OFFICIAL_PROCEDURAL_TEMPLATES = [
  "กรรมการเจ้าของสำนวนได้ส่งสำเนาคำแก้คำร้องทุกข์ให้ผู้ร้องทุกข์ทราบแล้ว",
  "คู่กรณีในการร้องทุกข์ไม่ยื่นคำแก้คำร้องทุกข์ภายในกำหนดระยะเวลา",
  "กรรมการเจ้าของสำนวนได้มีหนังสือแจ้งให้คู่กรณีส่งเอกสารและพยานหลักฐานเพิ่มเติมแล้ว",
];

interface MeUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

interface CaseBundle {
  case: IntakeCase;
  discrepancies: CrossDocDiscrepancy[];
  preview: OfficialPreviewModel;
}

interface OcrCapabilities {
  localPythonAvailable: boolean;
  iappApiConfigured: boolean;
}

export default function DrafterWorkspace() {
  // Authenticated Legal Officer Session State
  const [me, setMe] = useState<MeUser | null>(null);
  const [maxUsers, setMaxUsers] = useState(10);
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  // Runtime & Storage State
  const [storageBackend, setStorageBackend] = useState<string>("loading");
  const [ocrCaps, setOcrCaps] = useState<OcrCapabilities>({
    localPythonAvailable: false,
    iappApiConfigured: false,
  });
  const [customIappKey, setCustomIappKey] = useState("");
  const [showKeyBox, setShowKeyBox] = useState(false);

  // Cases State
  const [cases, setCases] = useState<IntakeCaseSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [bundle, setBundle] = useState<CaseBundle | null>(null);
  const [activeTab, setActiveTab] = useState<"intake" | "review" | "draft">("intake");

  // Upload Panel State
  const [selectedSlot, setSelectedSlot] = useState<IntakeSlotType | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<IntakeSlotType | null>(null);
  const [showUploadAdvanced, setShowUploadAdvanced] = useState(false);
  const uploadFormRef = useRef<HTMLFormElement | null>(null);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upRespIdx, setUpRespIdx] = useState(1);
  const [upRespName, setUpRespName] = useState("");
  const [upRepName, setUpRepName] = useState("");
  const [upRoundNo, setUpRoundNo] = useState(1);
  const [upDocDate, setUpDocDate] = useState("");
  const [upDocNo, setUpDocNo] = useState("");
  const [upVerbStyle, setUpVerbStyle] = useState<"โต้แย้ง" | "คัดค้าน">("โต้แย้ง");
  const [upTrimBoilerplate, setUpTrimBoilerplate] = useState(true);
  const [upForceOcr, setUpForceOcr] = useState(false);
  const [upDewarp, setUpDewarp] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; text: string } | null>(null);

  // Review Tab State
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pagePreviews, setPagePreviews] = useState<Record<number, string>>({});
  const [currentPageNo, setCurrentPageNo] = useState(1);
  const [zoomPct, setZoomPct] = useState(100);
  const [editorText, setEditorText] = useState("");
  const [revSlot, setRevSlot] = useState<IntakeSlotType>("complaint");
  const [revRespName, setRevRespName] = useState("");
  const [revRepName, setRevRepName] = useState("");
  const [revRoundNo, setRevRoundNo] = useState(1);
  const [revDocDate, setRevDocDate] = useState("");
  const [revDocNo, setRevDocNo] = useState("");
  const [auditSubTab, setAuditSubTab] = useState<"numbers" | "spelling">("numbers");
  const [numFilter, setNumFilter] = useState<"all" | "alerts" | "unverified">("all");
  const [autoFixNotice, setAutoFixNotice] = useState("");

  // Draft Block Inline Edits & Procedural Template Drawer
  const [blockDrafts, setBlockDrafts] = useState<Record<string, string>>({});
  const [showProcPanel, setShowProcPanel] = useState(false);
  const [procInputText, setProcInputText] = useState(OFFICIAL_PROCEDURAL_TEMPLATES[0]);

  // Mistake-Proofing Guard Modal
  const [safetyGuard, setSafetyGuard] = useState<{
    kind: "export" | "append";
    docId?: string;
    replaceExisting?: boolean;
    alertCount: number;
    discrepancyCount: number;
    targetDocId?: string;
  } | null>(null);

  // Case Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExisting, setEditingExisting] = useState(false);
  const [showMoreCaseFields, setShowMoreCaseFields] = useState(false);
  const [cfPetitionerName, setCfPetitionerName] = useState("");
  const [cfPetitionerPos, setCfPetitionerPos] = useState("");
  const [cfBlackNo, setCfBlackNo] = useState("");
  const [cfRedNo, setCfRedNo] = useState("");
  const [cfMonth, setCfMonth] = useState("");
  const [cfYear, setCfYear] = useState("๒๕๖๙");
  const [cfSubject, setCfSubject] = useState("");
  const [cfRespondents, setCfRespondents] = useState("");
  const [cfMeetingNo, setCfMeetingNo] = useState("");
  const [cfMeetingDate, setCfMeetingDate] = useState("");

  // Toast
  const [toastMsg, setToastMsg] = useState<{ text: string; kind: "info" | "success" | "error" } | null>(null);

  const notify = useCallback((text: string, kind: "info" | "success" | "error" = "info") => {
    setToastMsg({ text, kind });
    setTimeout(() => setToastMsg((prev) => (prev?.text === text ? null : prev)), 4500);
  }, []);

  const refreshCases = useCallback(async (q = "", forceBrowser = false) => {
    if (forceBrowser) {
      setStorageBackend("browser_local");
      setCases(await listBrowserCaseSummaries(q));
      return;
    }
    const res = await fetch(`/api/cases${q ? `?q=${encodeURIComponent(q)}` : ""}`, {
      cache: "no-store",
    });
    if (res.status === 401) {
      window.location.assign("/login");
      return;
    }
    const data = await res.json();
    if (res.ok) {
      const backend = String(data.storage || "local_file");
      setStorageBackend(backend);
      if (backend === "browser_local") {
        setCases(await listBrowserCaseSummaries(q));
      } else {
        setCases(data.cases || []);
      }
    }
  }, []);

  const syncBlockDrafts = useCallback((c: IntakeCase) => {
    const nextBlockText: Record<string, string> = {};
    for (const b of c.draftBlocks || []) {
      nextBlockText[b.id] = b.content;
    }
    setBlockDrafts(nextBlockText);
  }, []);

  const loadCaseBundle = useCallback(
    async (caseId: string, useBrowser = false) => {
      if (useBrowser || storageBackend === "browser_local") {
        const found = await getBrowserCase(caseId);
        if (!found) {
          notify("ไม่พบงานสำนวนนี้ในหน่วยความจำเครื่อง", "error");
          return null;
        }
        const b = buildBrowserBundle(found);
        setBundle(b);
        syncBlockDrafts(found);
        return b;
      }
      const res = await fetch(`/api/cases/${caseId}`, { cache: "no-store" });
      if (res.status === 401) {
        window.location.assign("/login?expired=1");
        return null;
      }
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "โหลดสำนวนไม่สำเร็จ", "error");
        return null;
      }
      setBundle(data);
      syncBlockDrafts(data.case);
      return data as CaseBundle;
    },
    [notify, storageBackend, syncBlockDrafts],
  );

  // Load active legal officer session + runtime capabilities
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) {
          window.location.assign("/login?expired=1");
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d?.user) return;
        setMe(d.user as MeUser);
        if (d.maxUsers) setMaxUsers(Number(d.maxUsers));
        if (d.storage) setStorageBackend(String(d.storage));
        if (d.ocr) {
          setOcrCaps({
            localPythonAvailable: Boolean(d.ocr.localPythonAvailable),
            iappApiConfigured: Boolean(d.ocr.iappApiConfigured),
          });
        }
        void refreshCases();
      })
      .catch(() => window.location.assign("/login"));
  }, [refreshCases]);

  // Active document selector (syncs review form imperatively — zero effect cascading)
  const activeDoc: IntakeDocument | null = useMemo(() => {
    if (!bundle?.case?.documents?.length) return null;
    return bundle.case.documents.find((d) => d.id === activeDocId) || null;
  }, [bundle, activeDocId]);

  const selectDocForReview = useCallback((doc: IntakeDocument | null) => {
    if (!doc) {
      setActiveDocId(null);
      return;
    }
    setActiveDocId(doc.id);
    setEditorText(doc.editedText || doc.cleanedText || doc.rawText || "");
    setRevSlot(doc.slotType);
    setRevRespName(doc.respondentName || "");
    setRevRepName(doc.representativeName || "");
    setRevRoundNo(doc.roundNo || 1);
    setRevDocDate(doc.docDateText || "");
    setRevDocNo(doc.docNumber || "");
    setCurrentPageNo(1);
    setAutoFixNotice("");
    void loadPagePreviews(doc.id).then((prev) => setPagePreviews(prev));
  }, []);

  const liveProofread = useMemo(() => proofreadText(editorText), [editorText]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  // ---------- Case CRUD ----------

  function openNewCaseModal() {
    setEditingExisting(false);
    setShowMoreCaseFields(false);
    setCfPetitionerName("");
    setCfPetitionerPos("");
    setCfBlackNo("");
    setCfRedNo("");
    setCfMonth("");
    setCfYear("๒๕๖๙");
    setCfSubject("");
    setCfRespondents("");
    setCfMeetingNo("");
    setCfMeetingDate("");
    setModalOpen(true);
  }

  function openEditCaseModal() {
    if (!bundle) return;
    const c = bundle.case;
    setEditingExisting(true);
    setShowMoreCaseFields(true);
    setCfPetitionerName(c.petitionerName);
    setCfPetitionerPos(c.petitionerPosition);
    setCfBlackNo(c.blackNumber);
    setCfRedNo(c.redNumber);
    setCfMonth(c.decisionMonthText);
    setCfYear(c.decisionYearBe || "๒๕๖๙");
    setCfSubject(c.subject);
    setCfRespondents((c.respondents || []).map((r) => r.name).join("\n"));
    setCfMeetingNo(c.meetingNo);
    setCfMeetingDate(c.meetingDateText);
    setModalOpen(true);
  }

  async function handleSaveCaseModal(e: React.FormEvent) {
    e.preventDefault();
    const respondents = cfRespondents
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name }));

    const payload = {
      petitionerName: cfPetitionerName.trim(),
      title: cfPetitionerName.trim(),
      petitionerPosition: cfPetitionerPos.trim(),
      blackNumber: cfBlackNo.trim(),
      redNumber: cfRedNo.trim(),
      decisionMonthText: cfMonth.trim(),
      decisionYearBe: cfYear.trim() || "๒๕๖๙",
      subject: cfSubject.trim(),
      respondents,
      meetingNo: cfMeetingNo.trim(),
      meetingDateText: cfMeetingDate.trim(),
    };

    try {
      const isBrowser = storageBackend === "browser_local";
      if (editingExisting && activeCaseId) {
        const data = isBrowser
          ? await patchBrowserCase(activeCaseId, { action: "update_meta", ...payload })
          : await (async () => {
              const res = await fetch(`/api/cases/${activeCaseId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "update_meta", ...payload }),
              });
              const j = await res.json();
              if (!res.ok) throw new Error(j.error);
              return j;
            })();
        setBundle(data as unknown as CaseBundle);
        notify("บันทึกข้อมูลหัวเรื่องและคู่กรณีเรียบร้อย", "success");
      } else if (isBrowser) {
        const created = await createBrowserCase(payload);
        setActiveCaseId(created.id);
        await loadCaseBundle(created.id, true);
        setActiveTab("intake");
        notify("เปิดงานสำนวนใหม่เรียบร้อย (โหมดเก็บในเครื่อง) พร้อมอัปโหลดไฟล์ PDF", "success");
      } else {
        const res = await fetch("/api/cases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (res.status === 503 && data.code === "CLOUD_DB_OFFLINE") {
          setStorageBackend("browser_local");
          const created = await createBrowserCase(payload);
          setActiveCaseId(created.id);
          await loadCaseBundle(created.id, true);
          setActiveTab("intake");
          await refreshCases(searchQuery, true);
          setModalOpen(false);
          notify("ฐานข้อมูลคลาวด์ไม่พร้อม — สลับเก็บงานในเบราว์เซอร์ให้อัตโนมัติแล้ว", "info");
          return;
        }
        if (!res.ok) throw new Error(data.error);
        setActiveCaseId(data.case.id);
        await loadCaseBundle(data.case.id);
        setActiveTab("intake");
        notify("เปิดงานสำนวนใหม่เรียบร้อย พร้อมอัปโหลดไฟล์ PDF", "success");
      }
      setModalOpen(false);
      await refreshCases(searchQuery);
    } catch (err) {
      notify(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ", "error");
    }
  }

  async function handleDeleteCase() {
    if (!activeCaseId || !confirm("ยืนยันลบงานสำนวนนี้พร้อมเอกสารและฉบับร่างทั้งหมด?")) return;
    if (storageBackend === "browser_local") {
      await deleteBrowserCase(activeCaseId);
      setModalOpen(false);
      setActiveCaseId(null);
      setBundle(null);
      selectDocForReview(null);
      await refreshCases(searchQuery, true);
      notify("ลบงานสำนวนแล้ว");
      return;
    }
    const res = await fetch(`/api/cases/${activeCaseId}`, { method: "DELETE" });
    if (res.ok) {
      setModalOpen(false);
      setActiveCaseId(null);
      setBundle(null);
      selectDocForReview(null);
      await refreshCases(searchQuery);
      notify("ลบงานสำนวนแล้ว");
    }
  }

  // ---------- Upload & Per-Page OCR ----------

  function openSlotUpload(slot: IntakeSlotType) {
    const info = INTAKE_SLOT_CATALOG[slot];
    setSelectedSlot(slot);
    setShowUploadAdvanced(false);
    setUpFile(null);
    setUpRoundNo(info.defaultRound);
    setUpDocDate("");
    setUpDocNo("");
    setUpVerbStyle("โต้แย้ง");
    const firstResp = bundle?.case?.respondents?.[0];
    setUpRespIdx(1);
    setUpRespName(firstResp?.name || "");
    setUpRepName(firstResp?.representative || "");
    setTimeout(() => {
      uploadFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 40);
  }

  async function handleUploadAndOcr(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCaseId || !selectedSlot || !upFile) {
      notify("กรุณาเลือกไฟล์ PDF หรือภาพสแกนก่อนอัปโหลด", "error");
      return;
    }

    setUploading(true);
    setUploadProgress({ done: 0, total: 1, text: "กำลังเตรียมอ่านเอกสาร..." });
    try {
      const processed = await processUploadedFileInBrowser(
        upFile,
        {
          forceOcr: upForceOcr,
          dewarp: upDewarp,
          iappApiKey: customIappKey,
        },
        (done, total, text) => setUploadProgress({ done, total, text }),
      );

      setUploadProgress({
        done: processed.pageCount,
        total: processed.pageCount,
        text: "กำลังตรวจตัวเลขและบันทึกเข้าฐานข้อมูล...",
      });

      const docPayload = {
        action: "add_document",
        slotType: selectedSlot,
        respondentIndex: upRespIdx,
        respondentName: upRespName,
        representativeName: upRepName,
        roundNo: upRoundNo,
        docDateText: upDocDate,
        docNumber: upDocNo,
        verbStyle: upVerbStyle,
        originalFilename: upFile.name,
        pageCount: processed.pageCount,
        ocrEngine: processed.ocrEngine,
        avgConfidence: processed.avgConfidence,
        trimBoilerplate: upTrimBoilerplate,
        rawText: processed.rawText,
        pages: processed.pages,
      };

      const data =
        storageBackend === "browser_local"
          ? await patchBrowserCase(activeCaseId, docPayload)
          : await (async () => {
              const res = await fetch(`/api/cases/${activeCaseId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(docPayload),
              });
              const j = await res.json();
              if (!res.ok) throw new Error(j.error || "บันทึกเอกสารไม่สำเร็จ");
              return j;
            })();

      const newDoc = data.document as IntakeDocument | undefined;
      if (newDoc) {
        await savePagePreviews(newDoc.id, processed.pagePreviews);
        selectDocForReview(newDoc);
      }
      setBundle(data as unknown as CaseBundle);
      setSelectedSlot(null);
      setUpFile(null);
      await refreshCases(searchQuery);
      notify(
        `อ่าน OCR สำเร็จ ${toThaiDigits(String(processed.pageCount))} หน้า (${processed.ocrEngine}) — พร้อมตรวจคำผิดและตัวเลข`,
        "success",
      );
      if (newDoc) setActiveTab("review");
    } catch (err) {
      notify(err instanceof Error ? err.message : "อ่านเอกสารไม่สำเร็จ", "error");
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  // ---------- Document Review & Draft Actions ----------

  async function patchCase(payload: Record<string, unknown>, successMsg?: string) {
    if (!activeCaseId) return null;
    if (storageBackend === "browser_local") {
      try {
        const data = await patchBrowserCase(activeCaseId, payload);
        const nextBundle = data as unknown as CaseBundle;
        setBundle(nextBundle);
        syncBlockDrafts(nextBundle.case);
        await refreshCases(searchQuery, true);
        if (successMsg) notify(successMsg, "success");
        return data;
      } catch (err) {
        notify(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ", "error");
        return null;
      }
    }
    const res = await fetch(`/api/cases/${activeCaseId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, expectedVersion: bundle?.case?.version }),
    });
    const data = await res.json();
    if (res.status === 409 && data.code === "VERSION_CONFLICT") {
      notify(data.error || "มีนิติกรท่านอื่นเพิ่งแก้ไขสำนวนนี้ กำลังโหลดข้อมูลล่าสุด...", "error");
      await loadCaseBundle(activeCaseId);
      return null;
    }
    if (!res.ok) {
      notify(data.error || "ดำเนินการไม่สำเร็จ", "error");
      return null;
    }
    setBundle(data);
    syncBlockDrafts(data.case);
    await refreshCases(searchQuery);
    if (successMsg) notify(successMsg, "success");
    return data;
  }

  async function handleSaveReview(silent = false) {
    if (!activeDoc) return;
    await patchCase(
      {
        action: "update_document",
        docId: activeDoc.id,
        slotType: revSlot,
        respondentName: revRespName,
        representativeName: revRepName,
        roundNo: revRoundNo,
        docDateText: revDocDate,
        docNumber: revDocNo,
        editedText: editorText,
      },
      silent ? undefined : "บันทึกข้อความและตรวจสอบตัวเลขใหม่เรียบร้อย",
    );
  }

  async function handleAutoFix() {
    if (!activeDoc) return;
    const data = await patchCase({
      action: "autofix_document",
      docId: activeDoc.id,
      text: editorText,
      convertThaiDigits: true,
    });
    const fixedDoc = data?.document as IntakeDocument | undefined;
    if (fixedDoc) {
      setEditorText(fixedDoc.editedText || "");
      const changes = (data?.changes as Array<{ rule: string; count: number }> | undefined) || [];
      if (changes.length) {
        setAutoFixNotice(
          "แก้ไขอัตโนมัติแล้ว: " +
            changes.map((c) => `${c.rule} (${toThaiDigits(String(c.count))})`).join(" · "),
        );
        notify("แก้คำผิดและแปลงเป็นเลขไทยครบแล้ว", "success");
      } else {
        setAutoFixNotice("ไม่พบคำผิด สระอำแตก หรือเลขอารบิกเพิ่มเติม");
      }
    }
  }

  async function executeAppendToDraft(docId: string, replaceExisting = false) {
    if (activeDoc?.id === docId && activeTab === "review") {
      await handleSaveReview(true);
    }
    const data = await patchCase({
      action: "append_to_draft",
      docId,
      replaceExisting,
    });
    if (!data) return;
    if (data.appendAction === "already_in_draft") {
      if (
        confirm(
          "เอกสารนี้อยู่ในฉบับร่างแล้ว ต้องการอัปเดตข้อความของเฉพาะเอกสารนี้ทับในร่างหรือไม่? (ส่วนอื่นคงเดิม)",
        )
      ) {
        await executeAppendToDraft(docId, true);
      }
      return;
    }
    notify(String(data.message || "นำเข้าต่อท้ายฉบับร่างแล้ว"), "success");
    setActiveTab("draft");
  }

  async function handleAppendToDraft(docId: string, replaceExisting = false) {
    const targetDoc = bundle?.case.documents.find((d) => d.id === docId);
    const critCount = (targetDoc?.numericAudits || []).filter(
      (a) => !a.verified && a.severity === "critical",
    ).length;
    if (critCount > 0) {
      setSafetyGuard({
        kind: "append",
        docId,
        replaceExisting,
        alertCount: critCount,
        discrepancyCount: 0,
        targetDocId: docId,
      });
      return;
    }
    await executeAppendToDraft(docId, replaceExisting);
  }

  async function handleDeleteDoc(docId: string) {
    if (!confirm("ยืนยันลบไฟล์เอกสารนี้?")) return;
    await deletePagePreviews(docId);
    await patchCase({ action: "delete_document", docId }, "ลบเอกสารแล้ว");
    if (activeDocId === docId) selectDocForReview(null);
  }

  async function handleMoveBlock(idx: number, delta: number) {
    if (!bundle) return;
    const arr = [...bundle.case.draftBlocks];
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    await patchCase({ action: "reorder_blocks", blockIds: arr.map((b) => b.id) });
  }

  async function executeExportDocx(alerts: number) {
    if (!activeCaseId || !bundle) return;
    try {
      let res: Response;
      if (storageBackend === "browser_local") {
        // Send compact case payload (strip rawText/pages to keep payload tiny <100 KB)
        const compactCase: IntakeCase = {
          ...bundle.case,
          documents: [],
        };
        res = await fetch("/api/export-docx", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ caseData: compactCase }),
        });
      } else {
        res = await fetch(`/api/cases/${activeCaseId}/export-docx`);
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `ส่งออก Word ไม่สำเร็จ (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const fnMatch = cd.match(/filename\*=UTF-8''([^;]+)/i);
      const fname = fnMatch
        ? decodeURIComponent(fnMatch[1])
        : `ร่างคำวินิจฉัย_${bundle.case.petitionerName.replace(/\s+/g, "_")}.docx`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      if (storageBackend === "browser_local") {
        const updated = await saveBrowserCase({
          ...bundle.case,
          exports: [
            {
              id: `exp_${Date.now().toString(36)}`,
              filename: fname,
              blockCount: bundle.case.draftBlocks.length,
              unverifiedNumbers: alerts,
              exportedBy: me ? `${me.displayName} (${me.username})` : "local",
              exportedAt: new Date().toISOString(),
            },
            ...(bundle.case.exports || []).slice(0, 19),
          ],
        });
        setBundle(buildBrowserBundle(updated));
      } else {
        await loadCaseBundle(activeCaseId);
      }
      notify(`ดาวน์โหลด ${fname} เรียบร้อย`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "ส่งออกไฟล์ Word ไม่สำเร็จ", "error");
    }
  }

  async function handleExportDocx() {
    if (!activeCaseId || !bundle) return;
    const alerts = bundle.case.documents.reduce(
      (s, d) =>
        s +
        d.numericAudits.filter(
          (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
        ).length,
      0,
    );
    const discCount = bundle.discrepancies.length;
    if (alerts > 0 || discCount > 0) {
      const alertedDoc = bundle.case.documents.find((d) =>
        d.numericAudits.some((a) => !a.verified && (a.severity === "critical" || a.severity === "warning")),
      );
      setSafetyGuard({
        kind: "export",
        alertCount: alerts,
        discrepancyCount: discCount,
        targetDocId: alertedDoc?.id || bundle.case.documents[0]?.id,
      });
      return;
    }
    await executeExportDocx(0);
  }

  // ---------- Render: Loading Session ----------
  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f9]">
        <div className="flex items-center gap-3 text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>กำลังโหลดข้อมูลผู้ใช้งาน...</span>
        </div>
      </div>
    );
  }

  // ---------- Render: Authorized Main Workspace ----------

  const totalAlerts = (bundle?.case.documents || []).reduce(
    (sum, d) =>
      sum +
      (d.numericAudits || []).filter(
        (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
      ).length,
    0,
  );

  const sortedSlotEntries = Object.values(INTAKE_SLOT_CATALOG).sort((a, b) => a.order - b.order);

  const savedActiveDocText = activeDoc
    ? activeDoc.editedText || activeDoc.cleanedText || activeDoc.rawText || ""
    : "";
  const isEditorDirty = Boolean(activeDoc && editorText !== savedActiveDocText);

  const firstAlertDoc = (bundle?.case.documents || []).find((d) =>
    (d.numericAudits || []).some(
      (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
    ),
  );
  const firstUndraftedDoc = (bundle?.case.documents || []).find((d) => !d.isInDraft);

  const storageLabel =
    storageBackend === "postgresql" || storageBackend === "vercel_blob"
      ? "เก็บงานคลาวด์ส่วนกลาง (แชร์ทีม)"
      : storageBackend === "browser_local"
        ? "โหมดสำรองในเบราว์เซอร์"
        : "เก็บงานบนเครื่องเซิร์ฟเวอร์";

  const ocrLabel = ocrCaps.localPythonAvailable
    ? "อ่านเอกสารพร้อมใช้ (OpenThai 2.2)"
    : ocrCaps.iappApiConfigured || customIappKey
      ? "อ่านเอกสารคลาวด์พร้อมใช้ (OpenThai 2.2)"
      : "อ่าน PDF ดิจิทัลพร้อมใช้";

  return (
    <div className="min-h-screen bg-[#f4f6f9]">
      {/* Standalone Judicial Top Navbar */}
      <header className="sticky top-0 z-30 border-b-2 border-[#a8741a] bg-[#12233a] px-5 py-3 text-white shadow-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/garuda.png"
            alt="ตราครุฑ"
            className="h-10 w-10 rounded-full bg-white p-1 object-contain"
          />
          <div>
            <h1 className="text-base font-bold leading-tight sm:text-lg">
              จัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (๖ กล่อง PDF · OCR · ตัวเลขห้ามผิด)
            </h1>
            <p className="text-xs text-amber-200/95">
              พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร. · ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-emerald-200">
            {storageLabel}
          </span>
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-amber-200">
            {ocrLabel}
          </span>
          {!ocrCaps.localPythonAvailable && !ocrCaps.iappApiConfigured && (
            <button
              type="button"
              onClick={() => setShowKeyBox((v) => !v)}
              className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
            >
              {customIappKey ? "เปลี่ยนรหัสอ่านไฟล์สแกน" : "ใส่รหัสอ่านไฟล์สแกน"}
            </button>
          )}
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
            {me.displayName} ({me.role === "ADMIN" ? "ผู้ดูแล" : "นิติกร"})
          </span>
          {me.role === "ADMIN" && (
            <button
              type="button"
              onClick={() => setAdminModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700"
            >
              <Users className="h-3.5 w-3.5" />
              จัดการนิติกร (สูงสุด {toThaiDigits(String(maxUsers))} คน)
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-full bg-red-600/85 px-3 py-1 text-xs font-bold text-white hover:bg-red-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            ออกจากระบบ
          </button>
        </div>
        </div>
      </header>
      <div className="mx-auto max-w-[1600px] space-y-4 p-4 sm:p-5">

      {/* Optional temporary iApp API Key drawer for Vercel when env not configured */}
      {showKeyBox && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="font-semibold">iApp OpenThai 2.2 API Key (ชั่วคราวในเบราว์เซอร์สำหรับอ่าน PDF สแกนบน Vercel):</span>
          <input
            type="password"
            value={customIappKey}
            onChange={(e) => setCustomIappKey(e.target.value)}
            placeholder="วาง iApp API Key ที่นี่..."
            className="min-w-[240px] flex-1 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm text-slate-900"
          />
          <button
            type="button"
            onClick={() => setShowKeyBox(false)}
            className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white"
          >
            บันทึกชั่วคราว
          </button>
        </div>
      )}

      {/* Main Split: Left Case List + Right Active Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Left Sidebar: Persistent Cases */}
        <aside className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={openNewCaseModal}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#12233a] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#1c3354]"
          >
            <Plus className="h-4 w-4" />
            เปิดงานใหม่ (ผู้ร้องทุกข์)
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                void refreshCases(e.target.value);
              }}
              placeholder="ค้นหาผู้ร้องทุกข์ / เลขดำ..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="text-xs font-bold text-slate-500">
            งานสำนวนที่บันทึกไว้ ({toThaiDigits(String(cases.length))})
          </div>

          <div className="flex max-h-[66vh] flex-col gap-2 overflow-y-auto">
            {cases.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                ยังไม่มีงานสำนวน กด &ldquo;เปิดงานใหม่&rdquo; ด้านบนเพื่อเริ่มต้น
              </div>
            ) : (
              cases.map((c) => {
                const isActive = c.id === activeCaseId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveCaseId(c.id);
                      setActiveDocId(null);
                      setSelectedSlot(null);
                      setActiveTab("intake");
                      void loadCaseBundle(c.id);
                    }}
                    className={`rounded-xl border p-3 text-left transition ${
                      isActive
                        ? "border-[#12233a] bg-[#e9eff7] ring-1 ring-[#12233a] dark:bg-slate-800"
                        : "border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900"
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-white">{c.petitionerName}</div>
                    <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">
                      {c.blackNumber
                        ? c.blackNumber.startsWith("รท.")
                          ? c.blackNumber
                          : `รท.${c.blackNumber}`
                        : "ยังไม่ระบุเลขดำ"}{" "}
                      · {c.subject || "ยังไม่ได้ระบุเรื่อง"}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        เอกสาร {toThaiDigits(String(c.docCount))}
                      </span>
                      <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        ลงร่าง {toThaiDigits(String(c.draftedDocCount))}
                      </span>
                      {c.pendingAlerts > 0 && (
                        <span className="whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                          เตือนเลข {toThaiDigits(String(c.pendingAlerts))}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Panel */}
        <section className="min-w-0 space-y-4">
          {!bundle ? (
            <div className="flex min-h-[65vh] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
              <div className="w-full max-w-2xl">
                <img
                  src="/garuda.png"
                  alt="ตราครุฑ"
                  className="mx-auto mb-3 h-16 w-auto object-contain"
                />
                <h2 className="text-2xl font-bold text-[#12233a] dark:text-white">
                  จัดทำฉบับร่างคำวินิจฉัยเรื่องร้องทุกข์
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  ทำตาม ๔ ขั้นตอนด้านล่างทีละข้อได้เลย ไม่ต้องจัดหน้า Word เอง และกลับมาอัปโหลดเอกสารรอบใหม่ต่อท้ายได้ตลอดเวลา
                </p>

                <div className="mt-5 grid grid-cols-2 gap-2.5 text-left sm:grid-cols-4">
                  {[
                    { no: "๑", title: "เปิดงานใหม่", desc: "ใส่แค่ชื่อผู้ร้องทุกข์" },
                    { no: "๒", title: "ลาก PDF ลงกล่อง", desc: "เรียงกล่อง ๑–๖ ตามเวลา" },
                    { no: "๓", title: "ตรวจตัวเลขห้ามผิด", desc: "เทียบภาพต้นฉบับทีละจุด" },
                    { no: "๔", title: "โหลด Word ๑๘ pt", desc: "ตราครุฑและเลขไทยครบ" },
                  ].map((s) => (
                    <div
                      key={s.no}
                      className="rounded-xl border border-slate-200 bg-slate-50/90 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <div className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#12233a] text-xs font-bold text-white">
                        {s.no}
                      </div>
                      <div className="mt-1.5 text-xs font-bold text-[#12233a] dark:text-white">
                        {s.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {s.desc}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={openNewCaseModal}
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#12233a] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#1c3354]"
                >
                  <Plus className="h-4 w-4" />
                  เปิดงานสำนวนใหม่
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Case Header Banner */}
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="whitespace-nowrap rounded-full bg-[#e9eff7] px-2.5 py-0.5 text-xs font-bold text-[#12233a]">
                      {bundle.case.blackNumber
                        ? `เรื่องดำที่ ${bundle.case.blackNumber.startsWith("รท.") ? bundle.case.blackNumber : "รท." + bundle.case.blackNumber}`
                        : "ยังไม่ระบุเลขดำ รท."}
                    </span>
                    <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      เอกสาร {toThaiDigits(String(bundle.case.documents.length))} ฉบับ · ลงร่าง{" "}
                      {toThaiDigits(String(bundle.case.draftBlocks.length))} ส่วน
                    </span>
                    <span
                      className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        totalAlerts > 0
                          ? "bg-red-100 text-red-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {totalAlerts > 0
                        ? `ตัวเลขรอตรวจ ${toThaiDigits(String(totalAlerts))} จุด`
                        : "ไม่มีตัวเลขแจ้งเตือนค้าง"}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-xl font-bold text-[#12233a] dark:text-white">
                    {bundle.case.petitionerName}
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                    {bundle.case.subject ||
                      "ยังไม่ได้ระบุชื่อเรื่อง (กรอกได้ในข้อมูลหัวเรื่อง หรือให้ OCR ดึงจากคำร้องทุกข์)"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => activeCaseId && void loadCaseBundle(activeCaseId)}
                    title="รีเฟรชข้อมูลล่าสุดจากฐานข้อมูล"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={openEditCaseModal}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    ข้อมูลหัวเรื่อง / คู่กรณี
                  </button>
                  <button
                    type="button"
                    onClick={handleExportDocx}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#a8741a] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#8f6114]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ส่งออก Word (.docx)
                  </button>
                </div>
              </div>

              {/* Cross-Document Discrepancy Warning */}
              {bundle.discrepancies.length > 0 && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm text-red-900">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    ตรวจพบตัวเลขคลาดเคลื่อน ๑ หลักระหว่างเอกสารในสำนวนเดียวกัน (
                    {toThaiDigits(String(bundle.discrepancies.length))} คู่):
                  </div>
                  <ul className="mt-1.5 list-disc pl-5 text-xs">
                    {bundle.discrepancies.map((d, i) => (
                      <li key={i}>{d.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Zero-Learning-Curve Guided Next-Step Bar */}
              {(() => {
                if (bundle.case.documents.length === 0) {
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#12233a]/20 bg-[#edf2f8] px-4 py-3">
                      <div className="text-sm text-[#12233a]">
                        <span className="font-bold">ขั้นตอนถัดไป (๑/๓):</span>{" "}
                        อัปโหลดไฟล์ PDF <strong>&ldquo;๑. คำร้องทุกข์&rdquo;</strong> ลงกล่องด้านล่าง หรือคลิกปุ่มขวาเพื่อเลือกไฟล์ทันที
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("intake");
                          openSlotUpload("complaint");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#12233a] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1c3354]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        อัปโหลดคำร้องทุกข์ทันที
                      </button>
                    </div>
                  );
                }
                if (firstAlertDoc) {
                  const slotShort = INTAKE_SLOT_CATALOG[firstAlertDoc.slotType]?.short || "เอกสาร";
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
                      <div className="text-sm text-amber-950">
                        <span className="font-bold">ขั้นตอนถัดไป (๒/๓):</span> พบจุดตัวเลขรอตรวจยืนยัน{" "}
                        <strong>{toThaiDigits(String(totalAlerts))} จุด</strong> ใน{" "}
                        <strong>{slotShort}</strong> — ตรวจเทียบภาพต้นฉบับก่อนนำเข้าฉบับร่าง
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          selectDocForReview(firstAlertDoc);
                          setAuditSubTab("numbers");
                          setNumFilter("alerts");
                          setActiveTab("review");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-800"
                      >
                        เปิดตรวจตัวเลขทันที
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                }
                if (firstUndraftedDoc) {
                  const slotShort = INTAKE_SLOT_CATALOG[firstUndraftedDoc.slotType]?.short || "เอกสาร";
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3">
                      <div className="text-sm text-emerald-950">
                        <span className="font-bold">ขั้นตอนถัดไป (๒/๓):</span>{" "}
                        <strong>{slotShort}</strong> ผ่านการตรวจแล้ว — กดนำเข้าต่อท้ายฉบับร่างคำวินิจฉัยได้เลย
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAppendToDraft(firstUndraftedDoc.id, false)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        นำเข้าต่อท้ายร่างทันที
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                }
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3">
                    <div className="text-sm text-emerald-950">
                      <span className="font-bold">พร้อมใช้งาน (๓/๓):</span>{" "}
                      นำเข้าเอกสารครบทุกฉบับแล้ว ดาวน์โหลดไฟล์ Word (๑๘ pt) หรืออัปโหลดเอกสารรอบใหม่เพิ่มได้ทันที
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("draft")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#a8741a] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#8f6114]"
                    >
                      ดูตัวอย่าง A4 &amp; ดาวน์โหลด Word
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })()}

              {/* Navigation Tabs */}
              <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-700">
                {(
                  [
                    { id: "intake", label: "๑. กล่องรับเอกสาร PDF ตามลำดับเวลา" },
                    {
                      id: "review",
                      label: "๒. ตรวจ OCR · คำผิด · ตัวเลขห้ามผิด",
                      badge: totalAlerts > 0 ? totalAlerts : undefined,
                      danger: totalAlerts > 0,
                    },
                    {
                      id: "draft",
                      label: "๓. ฉบับร่างคำวินิจฉัย & ส่งออก Word",
                      badge: bundle.case.draftBlocks.length,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(t.id);
                      if (t.id === "review" && !activeDocId && bundle.case.documents.length) {
                        selectDocForReview(bundle.case.documents[0]);
                      }
                    }}
                    className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-bold transition ${
                      activeTab === t.id
                        ? "border-[#12233a] text-[#12233a] dark:border-amber-400 dark:text-white"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {t.label}
                    {"badge" in t && t.badge !== undefined && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          "danger" in t && t.danger
                            ? "bg-red-600 text-white"
                            : "bg-slate-200 text-slate-800"
                        }`}
                      >
                        {toThaiDigits(String(t.badge))}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* TAB 1: 6-Slot Upload & Chronological List */}
              {activeTab === "intake" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {sortedSlotEntries.map((slot) => {
                      const count = bundle.case.documents.filter((d) => d.slotType === slot.key).length;
                      const isSel = selectedSlot === slot.key;
                      const isDraggingHere = draggingSlot === slot.key;
                      return (
                        <div
                          key={slot.key}
                          onClick={() => openSlotUpload(slot.key)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (draggingSlot !== slot.key) setDraggingSlot(slot.key);
                          }}
                          onDragLeave={() => {
                            if (draggingSlot === slot.key) setDraggingSlot(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDraggingSlot(null);
                            openSlotUpload(slot.key);
                            if (e.dataTransfer.files?.[0]) setUpFile(e.dataTransfer.files[0]);
                          }}
                          className={`flex cursor-pointer flex-col justify-between gap-2 rounded-xl border-2 p-4 transition ${
                            isDraggingHere
                              ? "border-[#a8741a] bg-amber-50 ring-2 ring-[#a8741a]/40"
                              : isSel
                                ? "border-[#12233a] bg-[#e9eff7] dark:bg-slate-800"
                                : "border-dashed border-slate-300 bg-white hover:border-[#12233a] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-sm font-bold text-[#12233a] dark:text-white">
                                {slot.label}
                              </div>
                              <span
                                className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  count > 0
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {count > 0 ? `มีแล้ว ${toThaiDigits(String(count))} ไฟล์` : "ยังไม่มี"}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {isDraggingHere ? "ปล่อยไฟล์ PDF เพื่ออัปโหลดลงกล่องนี้ทันที" : slot.description}
                            </p>
                          </div>
                          <div className="flex items-center justify-between text-xs font-semibold text-[#12233a] dark:text-amber-300">
                            <span className="inline-flex items-center gap-1">
                              <Upload className="h-3.5 w-3.5" /> คลิกหรือลาก PDF มาวาง
                            </span>
                            <span>{slot.actor}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Upload Form Panel */}
                  {selectedSlot && (
                    <form
                      ref={uploadFormRef}
                      onSubmit={handleUploadAndOcr}
                      className="space-y-4 rounded-2xl border-2 border-[#12233a] bg-white p-5 shadow-md dark:bg-slate-900"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="rounded-full bg-[#e9eff7] px-2.5 py-0.5 text-xs font-bold text-[#12233a]">
                            {INTAKE_SLOT_CATALOG[selectedSlot].actor}
                          </span>
                          <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                            อัปโหลดไฟล์เข้ากล่อง: {INTAKE_SLOT_CATALOG[selectedSlot].label}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSlot(null)}
                          className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-600"
                        >
                          ปิด
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="md:col-span-2">
                          <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                            ไฟล์ PDF หรือภาพสแกน (PNG/JPG) — รองรับไฟล์หลายหน้า แบ่งส่งอ่านทีละหน้าอัตโนมัติ *
                          </label>
                          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#12233a] bg-slate-50 px-4 py-5 text-center hover:bg-slate-100 dark:bg-slate-800">
                            <Upload className="mb-1.5 h-6 w-6 text-[#12233a] dark:text-amber-400" />
                            <span className="text-sm font-semibold text-[#12233a] dark:text-white">
                              {upFile
                                ? `เลือกไฟล์แล้ว: ${upFile.name} (${(upFile.size / 1024 / 1024).toFixed(2)} MB)`
                                : "คลิกเลือกไฟล์ PDF หรือลากไฟล์มาวางตรงนี้"}
                            </span>
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp"
                              className="hidden"
                              onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                            />
                          </label>
                        </div>

                        {INTAKE_SLOT_CATALOG[selectedSlot].needsRespondent && (
                          <>
                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                                คู่กรณีในการร้องทุกข์
                              </label>
                              <select
                                value={upRespIdx}
                                onChange={(e) => {
                                  const idx = Number(e.target.value);
                                  setUpRespIdx(idx);
                                  const found = bundle.case.respondents[idx - 1];
                                  if (found) {
                                    setUpRespName(found.name);
                                    setUpRepName(found.representative || "");
                                  }
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                              >
                                {bundle.case.respondents.length ? (
                                  bundle.case.respondents.map((r, i) => (
                                    <option key={i} value={i + 1}>
                                      คู่กรณีที่ {toThaiDigits(String(i + 1))}: {r.name}
                                    </option>
                                  ))
                                ) : (
                                  <option value={1}>คู่กรณีในการร้องทุกข์ที่ ๑</option>
                                )}
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                                ชื่อตำแหน่งคู่กรณี
                              </label>
                              <input
                                value={upRespName}
                                onChange={(e) => setUpRespName(e.target.value)}
                                placeholder="เช่น ผู้บัญชาการตำรวจแห่งชาติ"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                            </div>
                          </>
                        )}

                        {INTAKE_SLOT_CATALOG[selectedSlot].needsRespondent &&
                          INTAKE_SLOT_CATALOG[selectedSlot].actor === "คู่กรณี" && (
                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                                โดย / ผู้จัดทำแทน (ถ้ามี)
                              </label>
                              <input
                                value={upRepName}
                                onChange={(e) => setUpRepName(e.target.value)}
                                placeholder="เช่น ผู้บัญชาการสำนักงานกำลังพล"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                            </div>
                          )}

                        <div>
                          <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                            ครั้งที่ (รอบเอกสาร)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={upRoundNo}
                            onChange={(e) => setUpRoundNo(Number(e.target.value) || 1)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                          />
                        </div>

                        {(selectedSlot === "rebuttal_1" || selectedSlot === "rebuttal_next") && (
                          <div>
                            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                              ถ้อยคำขึ้นต้นในคำวินิจฉัย
                            </label>
                            <select
                              value={upVerbStyle}
                              onChange={(e) => setUpVerbStyle(e.target.value as "โต้แย้ง" | "คัดค้าน")}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                            >
                              <option value="โต้แย้ง">โต้แย้งคำแก้คำร้องทุกข์</option>
                              <option value="คัดค้าน">คัดค้านคำแก้คำร้องทุกข์</option>
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="border-t border-slate-200 pt-2.5">
                        <button
                          type="button"
                          onClick={() => setShowUploadAdvanced((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#12233a]"
                        >
                          {showUploadAdvanced ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                          ตั้งค่าเพิ่มเติม (วันที่หนังสือ / เลขที่หนังสือ / โหมดภาพถ่ายมือถือ — ปกติระบบดึงให้อัตโนมัติ)
                        </button>

                        {showUploadAdvanced && (
                          <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3.5">
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-bold text-slate-700">
                                  ลงวันที่หนังสือ (เว้นว่างให้ OCR ดึงอัตโนมัติ)
                                </label>
                                <input
                                  value={upDocDate}
                                  onChange={(e) => setUpDocDate(e.target.value)}
                                  placeholder="เช่น ๔ มีนาคม ๒๕๖๙"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-bold text-slate-700">
                                  เลขที่หนังสือ (ถ้ามี)
                                </label>
                                <input
                                  value={upDocNo}
                                  onChange={(e) => setUpDocNo(e.target.value)}
                                  placeholder="เช่น ๐๐๐๙.๒๓๑/๑๒๓๔"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                              <label className="inline-flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={upTrimBoilerplate}
                                  onChange={(e) => setUpTrimBoilerplate(e.target.checked)}
                                />
                                ตัดหัวบันทึกข้อความ/เลขหน้า/ลงชื่อท้ายอัตโนมัติ
                              </label>
                              <label className="inline-flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={upForceOcr}
                                  onChange={(e) => setUpForceOcr(e.target.checked)}
                                />
                                บังคับอ่านด้วย OpenThai 2.2 OCR ทุกหน้า
                              </label>
                              <label className="inline-flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={upDewarp}
                                  onChange={(e) => setUpDewarp(e.target.checked)}
                                />
                                แก้ภาพถ่ายมือถือเอียง/โค้ง (Dewarp)
                              </label>
                            </div>
                          </div>
                        )}
                      </div>

                      {uploadProgress && (
                        <div className="rounded-xl bg-slate-100 p-3">
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="h-4 w-4 animate-spin text-[#12233a]" />
                              {uploadProgress.text}
                            </span>
                            <span>
                              {toThaiDigits(String(uploadProgress.done))}/
                              {toThaiDigits(String(uploadProgress.total))}
                            </span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-300">
                            <div
                              className="h-full bg-[#12233a] transition-all"
                              style={{
                                width: `${Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={uploading || !upFile}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#12233a] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1c3354] disabled:opacity-50"
                        >
                          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                          อัปโหลดและเริ่ม OCR ทันที
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Chronological Document Timeline */}
                  <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
                    <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-700">
                      <h3 className="text-sm font-bold text-[#12233a] dark:text-white">
                        ลำดับเอกสารในสำนวนนี้ (เรียงตามลำดับการรับเข้า)
                      </h3>
                      <p className="text-xs text-slate-500">
                        เมื่อมีเอกสารรอบใหม่ส่งมาเพิ่มในวันหลัง ให้อัปโหลดเพิ่มด้านบนแล้วกด &ldquo;นำเข้าต่อท้ายร่าง&rdquo; ได้ทันที
                      </p>
                    </div>
                    <div className="space-y-2.5 p-4">
                      {bundle.case.documents.length === 0 ? (
                        <div className="py-8 text-center text-sm text-slate-500">
                          ยังไม่มีไฟล์เอกสารในสำนวนนี้ — เลือกกล่องด้านบน (เริ่มจาก ๑. คำร้องทุกข์) เพื่ออัปโหลด PDF
                        </div>
                      ) : (
                        bundle.case.documents.map((d, idx) => {
                          const slot = INTAKE_SLOT_CATALOG[d.slotType];
                          const alertCnt = d.numericAudits.filter(
                            (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
                          ).length;
                          const verCnt = d.numericAudits.filter((a) => a.verified).length;
                          return (
                            <div
                              key={d.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                                  <span>
                                    {toThaiDigits(String(idx + 1))}. {slot?.short || d.slotType} (ครั้งที่{" "}
                                    {toThaiDigits(String(d.roundNo))})
                                  </span>
                                  {d.isInDraft ? (
                                    <span className="whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                      ✓ นำลงฉบับร่างแล้ว
                                    </span>
                                  ) : (
                                    <span className="whitespace-nowrap rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-800">
                                      รอตรวจและนำลงร่าง
                                    </span>
                                  )}
                                  {alertCnt > 0 ? (
                                    <span className="whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                                      เตือนตัวเลข {toThaiDigits(String(alertCnt))}
                                    </span>
                                  ) : (
                                    <span className="whitespace-nowrap rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                      ตัวเลข {toThaiDigits(String(verCnt))}/{toThaiDigits(String(d.numericAudits.length))}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                                  ไฟล์: <strong>{d.originalFilename}</strong> ({toThaiDigits(String(d.pageCount))} หน้า)
                                  {d.respondentName ? ` · คู่กรณีที่ ${toThaiDigits(String(d.respondentIndex))}: ${d.respondentName}` : ""}
                                  {d.docDateText ? ` · ลงวันที่ ${toThaiDigits(d.docDateText)}` : ""} ·{" "}
                                  {d.ocrEngine} ({(d.avgConfidence * 100).toFixed(1)}%)
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    selectDocForReview(d);
                                    setActiveTab("review");
                                  }}
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                                >
                                  ตรวจ OCR &amp; ตัวเลข
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAppendToDraft(d.id, d.isInDraft)}
                                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                                    d.isInDraft
                                      ? "border border-slate-300 bg-white text-slate-700"
                                      : "bg-emerald-700 text-white hover:bg-emerald-800"
                                  }`}
                                >
                                  {d.isInDraft ? "อัปเดตลงร่าง" : "นำเข้าต่อท้ายร่าง"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteDoc(d.id)}
                                  className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: Side-by-Side OCR, Proofread & Numeric Audit */}
              {activeTab === "review" && (
                <div className="space-y-3">
                  {!activeDoc ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                      ยังไม่ได้เลือกเอกสารสำหรับตรวจทาน — กรุณาอัปโหลด PDF ในแท็บ ๑ ก่อน
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-600">เอกสาร:</span>
                          <select
                            value={activeDoc.id}
                            onChange={(e) => {
                              const next = bundle.case.documents.find((x) => x.id === e.target.value) || null;
                              selectDocForReview(next);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900"
                          >
                            {bundle.case.documents.map((d) => (
                              <option key={d.id} value={d.id}>
                                {INTAKE_SLOT_CATALOG[d.slotType]?.short} — {d.originalFilename}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditorDirty && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                              มีการแก้ไขที่ยังไม่บันทึก
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleAutoFix()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                            แก้คำผิดอัตโนมัติ &amp; แปลงเลขไทย
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveReview(false)}
                            className="rounded-lg bg-[#12233a] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1c3354]"
                          >
                            บันทึกการแก้ไข
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAppendToDraft(activeDoc.id, activeDoc.isInDraft)}
                            className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                          >
                            {activeDoc.isInDraft ? "อัปเดตข้อความเอกสารนี้ลงร่าง" : "นำเข้าต่อท้ายฉบับร่าง →"}
                          </button>
                        </div>
                      </div>

                      {/* Quick Metadata Bar */}
                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-6">
                        <div className="col-span-2 md:col-span-1">
                          <label className="text-[11px] font-bold text-slate-500">กล่องเอกสาร</label>
                          <select
                            value={revSlot}
                            onChange={(e) => setRevSlot(e.target.value as IntakeSlotType)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          >
                            {sortedSlotEntries.map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-500">คู่กรณี</label>
                          <input
                            value={revRespName}
                            onChange={(e) => setRevRespName(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-500">โดย (ผู้รับมอบ)</label>
                          <input
                            value={revRepName}
                            onChange={(e) => setRevRepName(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-500">ครั้งที่</label>
                          <input
                            type="number"
                            min={1}
                            value={revRoundNo}
                            onChange={(e) => setRevRoundNo(Number(e.target.value) || 1)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-500">ลงวันที่หนังสือ</label>
                          <input
                            value={revDocDate}
                            onChange={(e) => setRevDocDate(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-500">เลขที่หนังสือ</label>
                          <input
                            value={revDocNo}
                            onChange={(e) => setRevDocNo(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                      </div>

                      {/* 3-Column Auditor */}
                      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.05fr_1.15fr_0.9fr]">
                        {/* Left: Scanned PDF Page Preview */}
                        <div className="flex h-[70vh] min-h-[480px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
                            <span className="text-xs font-bold text-slate-800">ภาพหน้า PDF ต้นฉบับ</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setCurrentPageNo((p) => Math.max(1, p - 1))}
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                              </button>
                              <span className="px-1.5 text-xs font-semibold">
                                หน้า {toThaiDigits(String(currentPageNo))}/{toThaiDigits(String(activeDoc.pageCount))}
                              </span>
                              <button
                                type="button"
                                onClick={() => setCurrentPageNo((p) => Math.min(activeDoc.pageCount, p + 1))}
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setZoomPct((z) => Math.max(60, z - 20))}
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700"
                              >
                                <ZoomOut className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setZoomPct((z) => Math.min(220, z + 20))}
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700"
                              >
                                <ZoomIn className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="flex-1 overflow-auto bg-slate-700 p-3 text-center">
                            {pagePreviews[currentPageNo] ? (
                              <img
                                src={pagePreviews[currentPageNo]}
                                alt={`หน้า ${currentPageNo}`}
                                style={{ width: `${zoomPct}%` }}
                                className="mx-auto bg-white shadow-lg"
                              />
                            ) : (
                              <div className="mt-16 rounded-lg bg-slate-800/80 p-4 text-xs text-slate-200">
                                ภาพตัวอย่างหน้า PDF เก็บในเบราว์เซอร์เครื่องที่อัปโหลด (ข้อความ OCR และรายการตัวเลขซิงก์ครบจากฐานข้อมูล)
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Center: Editable OCR Text */}
                        <div className="flex h-[70vh] min-h-[480px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
                            <span className="text-xs font-bold text-slate-800">
                              ข้อความที่จะนำเข้าฉบับร่างคำวินิจฉัย
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm("ดึงข้อความต้นฉบับ OCR เต็ม (ยังไม่ตัดหัวกระดาษ) มาแสดง?")) {
                                  setEditorText(activeDoc.rawText || "");
                                }
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600"
                            >
                              ดึงต้นฉบับ OCR เต็ม
                            </button>
                          </div>
                          {autoFixNotice && (
                            <div className="border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                              {autoFixNotice}
                            </div>
                          )}
                          <textarea
                            value={editorText}
                            onChange={(e) => setEditorText(e.target.value)}
                            spellCheck={false}
                            style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
                            className="flex-1 resize-none p-4 text-[20px] leading-relaxed text-slate-900 focus:outline-none"
                          />
                        </div>

                        {/* Right: Numeric Integrity & Spellcheck */}
                        <div className="flex h-[70vh] min-h-[480px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                            <button
                              type="button"
                              onClick={() => setAuditSubTab("numbers")}
                              className={`border-b-2 py-2.5 text-xs font-bold ${
                                auditSubTab === "numbers"
                                  ? "border-[#12233a] bg-white text-[#12233a]"
                                  : "border-transparent text-slate-500"
                              }`}
                            >
                              ตัวเลขห้ามผิด ({toThaiDigits(String(activeDoc.numericAudits.length))})
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuditSubTab("spelling")}
                              className={`border-b-2 py-2.5 text-xs font-bold ${
                                auditSubTab === "spelling"
                                  ? "border-[#12233a] bg-white text-[#12233a]"
                                  : "border-transparent text-slate-500"
                              }`}
                            >
                              ตรวจคำผิด ({toThaiDigits(String(liveProofread.issues.length))})
                            </button>
                          </div>

                          {auditSubTab === "numbers" ? (
                            <div className="flex flex-1 flex-col overflow-hidden">
                              <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-xs">
                                <span className="text-slate-600">
                                  ยืนยันแล้ว{" "}
                                  {toThaiDigits(String(activeDoc.numericAudits.filter((a) => a.verified).length))}/
                                  {toThaiDigits(String(activeDoc.numericAudits.length))}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchCase(
                                      { action: "verify_all_audits", docId: activeDoc.id, verified: true },
                                      "ยืนยันตัวเลขในเอกสารนี้ครบแล้ว",
                                    )
                                  }
                                  className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  ติ๊กยืนยันทั้งหมด
                                </button>
                              </div>
                              <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px]">
                                {(
                                  [
                                    { id: "all", label: "ทั้งหมด" },
                                    { id: "alerts", label: "เฉพาะแจ้งเตือน" },
                                    { id: "unverified", label: "ยังไม่ยืนยัน" },
                                  ] as const
                                ).map((f) => (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setNumFilter(f.id)}
                                    className={`rounded-md px-2 py-0.5 font-bold ${
                                      numFilter === f.id
                                        ? "bg-[#12233a] text-white"
                                        : "border border-slate-300 bg-white text-slate-700"
                                    }`}
                                  >
                                    {f.label}
                                  </button>
                                ))}
                              </div>
                              <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
                                {activeDoc.numericAudits.length === 0 ? (
                                  <div className="p-4 text-center text-xs text-slate-500">
                                    ไม่พบตัวเลข วันที่ หรือเลขคำสั่งในข้อความนี้
                                  </div>
                                ) : (
                                  [...activeDoc.numericAudits]
                                    .filter((a) => {
                                      if (numFilter === "alerts") {
                                        return a.severity === "critical" || a.severity === "warning";
                                      }
                                      if (numFilter === "unverified") return !a.verified;
                                      return true;
                                    })
                                    .sort((a, b) => {
                                      if (a.verified !== b.verified) return Number(a.verified) - Number(b.verified);
                                      const r = { critical: 0, warning: 1, info: 2 };
                                      return r[a.severity] - r[b.severity] || a.pageNo - b.pageNo;
                                    })
                                    .map((a) => (
                                      <div
                                        key={a.id}
                                        className={`rounded-lg border border-l-4 p-2.5 text-xs ${
                                          a.verified
                                            ? "border-slate-200 border-l-emerald-600 bg-emerald-50/40"
                                            : a.severity === "critical"
                                              ? "border-red-200 border-l-red-600 bg-red-50/70"
                                              : a.severity === "warning"
                                                ? "border-amber-200 border-l-amber-500 bg-amber-50/60"
                                                : "border-slate-200 border-l-slate-400 bg-white"
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5">
                                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                                              {CATEGORY_LABELS[a.category] || a.category}
                                            </span>
                                            <span className="text-[11px] text-slate-500">
                                              หน้า {toThaiDigits(String(a.pageNo))}
                                            </span>
                                          </div>
                                          <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-700">
                                            <input
                                              type="checkbox"
                                              checked={a.verified}
                                              onChange={(e) =>
                                                void patchCase({
                                                  action: "verify_audit",
                                                  docId: activeDoc.id,
                                                  auditId: a.id,
                                                  verified: e.target.checked,
                                                })
                                              }
                                            />
                                            ยืนยัน
                                          </label>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => setCurrentPageNo(a.pageNo)}
                                          className="mt-1 block text-left text-sm font-bold text-slate-900 hover:underline"
                                        >
                                          {a.normalizedThai}
                                        </button>
                                        <div className="mt-0.5 text-[11px] text-slate-600">
                                          &ldquo;...{a.context}...&rdquo;
                                        </div>
                                        {a.note && (
                                          <div className="mt-1 text-[11px] font-semibold text-red-700">
                                            ⚠ {a.note}
                                          </div>
                                        )}
                                      </div>
                                    ))
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-1 flex-col overflow-hidden">
                              <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-xs">
                                <span className="text-slate-600">
                                  {liveProofread.issues.length
                                    ? `พบจุดควรแก้ ${toThaiDigits(String(liveProofread.issues.length))} รายการ`
                                    : "✓ ไม่พบคำผิด สระอำแตก หรือเลขอารบิกปน"}
                                </span>
                                {liveProofread.issues.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => void handleAutoFix()}
                                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                                  >
                                    แก้คำผิดทั้งหมด
                                  </button>
                                )}
                              </div>
                              <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
                                {liveProofread.issues.length === 0 ? (
                                  <div className="flex flex-col items-center gap-1 p-6 text-center text-xs text-emerald-700">
                                    <CheckCircle2 className="h-6 w-6" />
                                    ข้อความสะอาด ตรงหลักภาษาไทยราชการและเลขไทยครบถ้วน
                                  </div>
                                ) : (
                                  liveProofread.issues.map((it, i) => (
                                    <div
                                      key={i}
                                      className={`rounded-lg border border-l-4 p-2.5 text-xs ${
                                        it.severity === "critical"
                                          ? "border-red-200 border-l-red-600 bg-red-50/70"
                                          : "border-amber-200 border-l-amber-500 bg-amber-50/60"
                                      }`}
                                    >
                                      <div className="font-bold text-slate-900">
                                        {it.found} →{" "}
                                        <span className="text-emerald-700">{it.suggestion}</span>
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-600">{it.reason}</div>
                                      <div className="mt-0.5 text-[11px] text-slate-500">
                                        &ldquo;...{it.context}...&rdquo;
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: Draft Blocks & Official A4 Preview + DOCX Export */}
              {activeTab === "draft" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                    <div>
                      <h3 className="text-sm font-bold text-[#12233a] dark:text-white">
                        ฉบับร่างคำวินิจฉัย (ต่อท้ายตามลำดับเวลา · ไม่เขียนทับส่วนที่นิติกรแก้ไขแล้ว)
                      </h3>
                      <p className="text-xs text-slate-500">
                        เฉพาะส่วนนำเข้าข้อเท็จจริงจากเอกสาร ๑–๖ · ส่วนองค์ประชุม/พิเคราะห์/พิจารณาเว้นโครงร่างมาตรฐานไว้ให้นิติกรเติมต่อเอง
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowProcPanel((v) => !v)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                      >
                        + เพิ่มข้อความกระบวนพิจารณา
                      </button>
                      <button
                        type="button"
                        onClick={handleExportDocx}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#a8741a] px-4 py-2 text-xs font-bold text-white hover:bg-[#8f6114]"
                      >
                        <FileText className="h-4 w-4" />
                        ดาวน์โหลด Word (.docx · ๑๘ pt)
                      </button>
                    </div>
                  </div>

                  {showProcPanel && (
                    <div className="space-y-2.5 rounded-xl border border-[#12233a]/25 bg-white p-4 shadow-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#12233a]">
                          เลือกถ้อยคำกระบวนพิจารณามาตรฐาน ก.พ.ค.ตร. หรือพิมพ์เองเพื่อต่อท้ายร่าง:
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowProcPanel(false)}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                        >
                          ปิด
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {OFFICIAL_PROCEDURAL_TEMPLATES.map((tpl, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setProcInputText(tpl)}
                            className="rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-left text-[11px] font-semibold text-slate-700 hover:border-[#12233a] hover:bg-[#edf2f8]"
                          >
                            {tpl}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={procInputText}
                          onChange={(e) => setProcInputText(e.target.value)}
                          className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!procInputText.trim()) return;
                            void patchCase(
                              {
                                action: "add_block",
                                title: "ข้อความกระบวนพิจารณา",
                                content: procInputText.trim(),
                              },
                              "เพิ่มข้อความกระบวนพิจารณาต่อท้ายฉบับร่างแล้ว",
                            );
                            setShowProcPanel(false);
                          }}
                          className="rounded-lg bg-[#12233a] px-4 py-2 text-xs font-bold text-white hover:bg-[#1c3354]"
                        >
                          เพิ่มต่อท้ายร่าง
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-[0.9fr_1.15fr]">
                    {/* Left: Ordered Editable Blocks */}
                    <div className="flex max-h-[78vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                        <strong className="text-xs text-slate-800">ลำดับบล็อกเนื้อหาในฉบับร่าง</strong>
                        <span className="text-[11px] text-slate-500">แก้ไขแล้วล็อกอัตโนมัติ</span>
                      </div>
                      <div className="flex-1 space-y-3 overflow-y-auto p-3">
                        {bundle.case.draftBlocks.length === 0 ? (
                          <div className="py-10 text-center text-xs text-slate-500">
                            ยังไม่มีเนื้อหาในฉบับร่าง — อัปโหลด PDF ในแท็บ ๑ แล้วกด &ldquo;นำเข้าต่อท้ายร่าง&rdquo;
                          </div>
                        ) : (
                          bundle.case.draftBlocks.map((b, idx) => (
                            <div
                              key={b.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                            >
                              <div className="mb-1.5 flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#12233a]">
                                  ส่วนที่ {toThaiDigits(String(idx + 1))} · {b.title}
                                </span>
                                <span
                                  className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    b.isLocked
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {b.isLocked ? "🔒 แก้ไขแล้ว (ไม่ถูกทับ)" : "จาก OCR"}
                                </span>
                              </div>
                              <textarea
                                value={blockDrafts[b.id] ?? b.content}
                                onChange={(e) =>
                                  setBlockDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                                }
                                style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
                                className="min-h-[90px] w-full rounded-lg border border-slate-300 bg-white p-2.5 text-[19px] leading-snug text-slate-900"
                              />
                              <div className="mt-2 flex items-center justify-between gap-2">
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => void handleMoveBlock(idx, -1)}
                                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 disabled:opacity-40"
                                  >
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === bundle.case.draftBlocks.length - 1}
                                    onClick={() => void handleMoveBlock(idx, 1)}
                                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 disabled:opacity-40"
                                  >
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirm("ยืนยันลบบล็อกนี้ออกจากฉบับร่าง?")) {
                                        void patchCase({ action: "delete_block", blockId: b.id }, "ลบบล็อกแล้ว");
                                      }
                                    }}
                                    className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-700"
                                  >
                                    ลบ
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void patchCase(
                                      {
                                        action: "update_block",
                                        blockId: b.id,
                                        content: blockDrafts[b.id] ?? b.content,
                                      },
                                      "บันทึกและล็อกบล็อกนี้แล้ว (เอกสารรอบหน้าจะไม่เขียนทับ)",
                                    )
                                  }
                                  className="rounded-lg bg-[#12233a] px-3 py-1 text-xs font-bold text-white"
                                >
                                  บันทึกบล็อกนี้
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                        <div className="font-bold text-slate-500">ประวัติการส่งออก Word ล่าสุด</div>
                        {bundle.case.exports.length === 0 ? (
                          <div className="mt-1">ยังไม่มีประวัติการส่งออก</div>
                        ) : (
                          <div className="mt-1 max-h-20 space-y-0.5 overflow-y-auto">
                            {bundle.case.exports.slice(0, 5).map((e) => (
                              <div key={e.id}>
                                • <strong>{e.filename}</strong> ({e.exportedAt.slice(0, 16).replace("T", " ")})
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Realistic A4 Official Paper Preview */}
                    <div className="block max-h-[78vh] overflow-y-auto rounded-2xl bg-slate-600 p-5">
                      <div
                        style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
                        className="mx-auto h-auto w-full max-w-[740px] bg-white px-12 py-11 text-[20px] leading-[1.45] text-slate-900 shadow-2xl"
                      >
                        <div className="grid grid-cols-[1fr_1.2fr_1.3fr] items-start">
                          <div />
                          <div className="text-center">
                            <img
                              src="/garuda.png"
                              alt="ตราครุฑ"
                              className="mx-auto mb-1 w-[72px] object-contain"
                            />
                            <div className="text-[26px] font-bold">{bundle.preview.header.heading}</div>
                          </div>
                          <div className="pt-8 text-right text-[19px] leading-snug">
                            <div>{bundle.preview.header.blackDisplay}</div>
                            <div>{bundle.preview.header.redDisplay}</div>
                          </div>
                        </div>

                        <div className="mt-1 text-center text-[21px] font-bold">
                          {bundle.preview.header.committeeTitle}
                        </div>
                        <div className="mb-3 text-center">{bundle.preview.header.dateLine}</div>

                        <table className="mb-3 w-full border-collapse">
                          <tbody>
                            <tr>
                              <td className="pl-10 align-top">{bundle.preview.header.petitionerName}</td>
                              <td className="whitespace-nowrap text-right align-top">
                                {bundle.preview.header.petitionerRole}
                              </td>
                            </tr>
                            <tr>
                              <td className="font-bold">ระหว่าง</td>
                              <td />
                            </tr>
                            {bundle.preview.header.respondents.map((r, i) => (
                              <tr key={i}>
                                <td className="pl-10 align-top">{r.name}</td>
                                <td className="whitespace-nowrap text-right align-top">{r.role}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        <div className="mb-3 mt-2">
                          <strong>เรื่อง</strong>&nbsp;&nbsp;{bundle.preview.header.subject}
                        </div>

                        {bundle.preview.narrativeBlocks.length === 0 ? (
                          <div className="my-3 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 italic text-slate-500">
                            [ยังไม่มีเนื้อหาจากเอกสาร — อัปโหลด PDF และกดนำเข้าต่อท้ายฉบับร่างเพื่อดูตัวอย่างเต็ม]
                          </div>
                        ) : (
                          bundle.preview.narrativeBlocks.map((blk) =>
                            blk.paragraphs.map((p, i) => (
                              <p key={`${blk.id}_${i}`} className="mb-2 text-justify indent-10">
                                {p}
                              </p>
                            )),
                          )
                        )}

                        <p className="mb-2 mt-4 text-justify indent-10">
                          {bundle.preview.closingSkeleton.meetingLine}
                        </p>

                        <div className="my-3 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 italic text-slate-600">
                          <div>{bundle.preview.closingSkeleton.issuesPlaceholder}</div>
                          <div className="mt-1.5">{bundle.preview.closingSkeleton.lawPlaceholder}</div>
                          <div className="mt-1">{bundle.preview.closingSkeleton.factPlaceholder}</div>
                          <div className="mt-1.5 font-bold not-italic text-slate-800">
                            {bundle.preview.closingSkeleton.verdictPlaceholder}
                          </div>
                        </div>

                        <p className="mb-4 text-justify indent-10">
                          {bundle.preview.closingSkeleton.courtRight}
                        </p>

                        <div className="mt-6 space-y-5">
                          {bundle.preview.closingSkeleton.committeeMembers.map((m, i) => (
                            <div key={i} className="grid grid-cols-[1.7fr_1fr] items-start">
                              <div className="text-center">
                                <div>{m.name}</div>
                                <div>{m.role}</div>
                              </div>
                              <div>{m.extra || ""}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Create / Edit Case Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-base font-bold text-[#12233a]">
                {editingExisting ? "แก้ไขข้อมูลหัวเรื่องคำวินิจฉัย / คู่กรณี" : "เปิดงานสำนวนใหม่"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveCaseModal} className="space-y-3 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-slate-800">
                    ชื่อ–นามสกุลผู้ร้องทุกข์ (ชื่องานหลัก) *
                  </label>
                  <input
                    required
                    value={cfPetitionerName}
                    onChange={(e) => setCfPetitionerName(e.target.value)}
                    placeholder="เช่น พันตำรวจเอก สมชาย  ใจดี"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-800">
                    เรื่องดำที่ รท. (เว้นว่างไว้เติมทีหลังได้)
                  </label>
                  <input
                    value={cfBlackNo}
                    onChange={(e) => setCfBlackNo(e.target.value)}
                    placeholder="เช่น ๗๑/๒๕๖๙"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-800">ปี พ.ศ.</label>
                  <input
                    value={cfYear}
                    onChange={(e) => setCfYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-slate-800">
                    รายชื่อคู่กรณีในการร้องทุกข์ (บรรทัดละ ๑ ตำแหน่ง — เว้นว่างได้)
                  </label>
                  <textarea
                    rows={2}
                    value={cfRespondents}
                    onChange={(e) => setCfRespondents(e.target.value)}
                    placeholder={"คณะกรรมการข้าราชการตำรวจ\nผู้บัญชาการตำรวจแห่งชาติ"}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => setShowMoreCaseFields((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#12233a] hover:underline"
                  >
                    {showMoreCaseFields ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {showMoreCaseFields
                      ? "ซ่อนรายละเอียดเพิ่มเติม"
                      : "กรอกรายละเอียดเพิ่มเติม (ตำแหน่ง / เรื่อง / เลขแดง / วันประชุม — ปกติเว้นว่างได้)"}
                  </button>
                </div>

                {showMoreCaseFields && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-bold text-slate-800">
                        ตำแหน่งของผู้ร้องทุกข์ (เว้นว่างให้ OCR ดึงจากคำร้องทุกข์ได้)
                      </label>
                      <input
                        value={cfPetitionerPos}
                        onChange={(e) => setCfPetitionerPos(e.target.value)}
                        placeholder="เช่น รองผู้บังคับการ ตำรวจภูธรจังหวัด..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-800">เรื่องแดงที่ รท.</label>
                      <input
                        value={cfRedNo}
                        onChange={(e) => setCfRedNo(e.target.value)}
                        placeholder="เว้นว่างไว้เติมหลังมีมติ"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-800">เดือน (หัวคำวินิจฉัย)</label>
                      <input
                        value={cfMonth}
                        onChange={(e) => setCfMonth(e.target.value)}
                        placeholder="เช่น ธันวาคม"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-bold text-slate-800">เรื่อง (หัวคำวินิจฉัย)</label>
                      <input
                        value={cfSubject}
                        onChange={(e) => setCfSubject(e.target.value)}
                        placeholder="เช่น ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งข้าราชการตำรวจ วาระประจำปี ๒๕๖๙"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-800">ประชุมครั้งที่</label>
                      <input
                        value={cfMeetingNo}
                        onChange={(e) => setCfMeetingNo(e.target.value)}
                        placeholder="เว้นว่างได้"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-800">วันที่ประชุม</label>
                      <input
                        value={cfMeetingDate}
                        onChange={(e) => setCfMeetingDate(e.target.value)}
                        placeholder="เว้นว่างได้"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                <div>
                  {editingExisting && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteCase()}
                      className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                    >
                      ลบงานนี้
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#12233a] px-4 py-2 text-xs font-bold text-white hover:bg-[#1c3354]"
                  >
                    บันทึกงานสำนวน
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin 10-User Management Modal */}
      {adminModalOpen && me.role === "ADMIN" && (
        <AdminUsersModal
          currentUserId={me.id}
          onClose={() => setAdminModalOpen(false)}
          onNotify={notify}
        />
      )}

      {/* Mistake-Proofing Safety Guard Modal (Unverified Numbers / Cross-Doc Discrepancies) */}
      {safetyGuard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ยังมีจุดตัวเลขเสี่ยงผิดเพี้ยนที่ยังไม่ยืนยัน
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {safetyGuard.alertCount > 0 && (
                    <>
                      พบตัวเลขแจ้งเตือนที่ยังไม่ติ๊กยืนยัน{" "}
                      <strong className="text-red-700">
                        {toThaiDigits(String(safetyGuard.alertCount))} จุด
                      </strong>{" "}
                    </>
                  )}
                  {safetyGuard.discrepancyCount > 0 && (
                    <>
                      และเลขคำสั่ง/เลขคดีต่างกัน ๑ หลักข้ามเอกสาร{" "}
                      <strong className="text-red-700">
                        {toThaiDigits(String(safetyGuard.discrepancyCount))} คู่
                      </strong>
                    </>
                  )}
                  <br />
                  แนะนำให้ตรวจเทียบภาพต้นฉบับก่อน เพื่อป้องกันตัวเลขผิดพลาดในฉบับร่างคำวินิจฉัย
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3.5">
              <button
                type="button"
                onClick={() => setSafetyGuard(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  const guard = safetyGuard;
                  setSafetyGuard(null);
                  if (guard.kind === "export") {
                    void executeExportDocx(guard.alertCount);
                  } else if (guard.docId) {
                    void executeAppendToDraft(guard.docId, Boolean(guard.replaceExisting));
                  }
                }}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                {safetyGuard.kind === "export" ? "ดาวน์โหลด Word เลย" : "นำเข้าต่อท้ายร่างเลย"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = bundle?.case.documents.find((d) => d.id === safetyGuard.targetDocId);
                  setSafetyGuard(null);
                  if (target) {
                    selectDocForReview(target);
                    setAuditSubTab("numbers");
                    setNumFilter("alerts");
                    setActiveTab("review");
                  }
                }}
                className="rounded-lg bg-[#12233a] px-4 py-2 text-xs font-bold text-white hover:bg-[#1c3354]"
              >
                กลับไปตรวจตัวเลขก่อน (แนะนำ)
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Official Advisor Credit Footer */}
      <footer className="mt-6 border-t border-slate-200 bg-white/80 px-5 py-3.5 text-center">
        <p className="text-xs font-bold text-[#12233a]">
          พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.{" "}
          <span className="font-semibold text-[#8f6114]">
            ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์
          </span>
        </p>
      </footer>

      {/* Toast */}
      {toastMsg && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-xl ${
            toastMsg.kind === "success"
              ? "bg-emerald-700"
              : toastMsg.kind === "error"
                ? "bg-red-700"
                : "bg-[#12233a]"
          }`}
        >
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
