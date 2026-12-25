"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsRight,
  Clock,
  CloudUpload,
  Download,
  FileCheck2,
  Files,
  FileText,
  FolderOpen,
  GripVertical,
  Home,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
  RefreshCw,
} from "lucide-react";
import CaseMetaModal from "./CaseMetaModal";
import CondensePreviewModal from "./CondensePreviewModal";
import DraftA4Preview from "./DraftA4Preview";
import OfficerSettingsModal, {
  type LocalOfficerConfigView,
  type UpdateCheckResult,
} from "./OfficerSettingsModal";
import ProgramGuideView from "./ProgramGuideView";
import SafetyGuardModal, { type SafetyGuardState } from "./SafetyGuardModal";
import ThemeToggle from "./ThemeToggle";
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
import { parsePageSelection, proofreadText, toThaiDigits } from "@/lib/proofreader";
import {
  deletePagePreviews,
  inspectPdfPageCount,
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

const WORKFLOW_STEPS = [
  { id: "intake", number: "๑", title: "นำเข้าเอกสาร PDF" },
  { id: "review", number: "๒", title: "ตรวจคำผิดและตัวเลข" },
  { id: "draft", number: "๓", title: "ฉบับร่างและ Word" },
] as const;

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
  localWarmWorkerAvailable?: boolean;
  iappApiConfigured: boolean;
}

const THAI_SHORT_MONTHS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

function formatThaiShortDateTime(iso?: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Bangkok",
      day: "numeric",
      month: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(dt);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    const d = Number(get("day"));
    const m = Number(get("month")) - 1;
    const beYear = (Number(get("year")) + 543) % 100;
    const hh = get("hour");
    const mm = get("minute");
    return toThaiDigits(`${d} ${THAI_SHORT_MONTHS[m] || ""} ${String(beYear).padStart(2, "0")} ${hh}:${mm}`);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export default function DrafterWorkspace() {
  // Authenticated Legal Officer Session State
  const [me, setMe] = useState<MeUser | null>(null);
  const [localOfficerMode, setLocalOfficerMode] = useState(false);
  const [activationRequired, setActivationRequired] = useState(false);
  const [machineActivated, setMachineActivated] = useState(true);
  const [actKeyInput, setActKeyInput] = useState("");
  const [actOfficerInput, setActOfficerInput] = useState("");
  const [actLoading, setActLoading] = useState(false);
  const [actError, setActError] = useState("");
  const [appVersion, setAppVersion] = useState("2.1.0");
  const [officerConfig, setOfficerConfig] = useState<LocalOfficerConfigView | null>(null);
  const [officerSettingsOpen, setOfficerSettingsOpen] = useState(false);
  const [syncingCase, setSyncingCase] = useState(false);
  const [autoSyncStatus, setAutoSyncStatus] = useState<{
    enabled: boolean;
    state: "idle" | "syncing" | "synced" | "offline" | "conflict" | "error";
    pendingCount: number;
    lastSuccessAt: string | null;
    lastError?: string | null;
  } | null>(null);
  const lastAutoSyncSuccessRef = useRef<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [otaUpdating, setOtaUpdating] = useState<{
    targetVersion: string;
    stage: string;
  } | null>(null);
  const otaPollTimerRef = useRef<number | null>(null);

  // Runtime & Storage State
  const [storageBackend, setStorageBackend] = useState<string>("loading");
  const [ocrCaps, setOcrCaps] = useState<OcrCapabilities>({
    localPythonAvailable: false,
    localWarmWorkerAvailable: false,
    iappApiConfigured: false,
  });
  const [customIappKey, setCustomIappKey] = useState("");
  const [showKeyBox, setShowKeyBox] = useState(false);

  // Cases State
  const [cases, setCases] = useState<IntakeCaseSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [homeView, setHomeView] = useState<"dashboard" | "registry" | "guide">("dashboard");
  const [registryFilter, setRegistryFilter] = useState<"all" | "alerts" | "undrafted" | "ready">("all");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [bundle, setBundle] = useState<CaseBundle | null>(null);
  const [activeTab, setActiveTab] = useState<"intake" | "review" | "draft">("intake");

  // Upload Panel State
  const [selectedSlot, setSelectedSlot] = useState<IntakeSlotType | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<IntakeSlotType | null>(null);
  const [draggingDocId, setDraggingDocId] = useState<string | null>(null);
  const [dragOverDocId, setDragOverDocId] = useState<string | null>(null);
  const [reorderingDocs, setReorderingDocs] = useState(false);
  const [showUploadAdvanced, setShowUploadAdvanced] = useState(false);
  const uploadFormRef = useRef<HTMLFormElement | null>(null);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upPdfTotalPages, setUpPdfTotalPages] = useState<number | null>(null);
  const [upInspectingPdf, setUpInspectingPdf] = useState(false);
  const [upPageMode, setUpPageMode] = useState<"all" | "range">("all");
  const [upPageRangeText, setUpPageRangeText] = useState("");
  const [upRespIdx, setUpRespIdx] = useState(1);
  const [upRespName, setUpRespName] = useState("");
  const [upRepName, setUpRepName] = useState("");
  const [upRoundNo, setUpRoundNo] = useState(1);
  const [upDocDate, setUpDocDate] = useState("");
  const [upDocNo, setUpDocNo] = useState("");
  const [upVerbStyle, setUpVerbStyle] = useState<"โต้แย้ง" | "คัดค้าน">("โต้แย้ง");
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
  const [dirtyBlockIds, setDirtyBlockIds] = useState<string[]>([]);
  const [loadingCase, setLoadingCase] = useState(false);
  const [draftWideEditor, setDraftWideEditor] = useState(false);
  const [condenseTarget, setCondenseTarget] = useState<
    | { kind: "review"; slotType: IntakeSlotType; respondentName?: string; text: string }
    | { kind: "block"; blockId: string; slotType: IntakeSlotType; respondentName?: string; text: string }
    | null
  >(null);
  const [showProcPanel, setShowProcPanel] = useState(false);
  const [procInputText, setProcInputText] = useState(OFFICIAL_PROCEDURAL_TEMPLATES[0]);

  // GPC-08 & GPC-09: Concurrency/race guards & per-case dirty tracking
  const caseLoadSeqRef = useRef(0);
  const caseLoadAbortRef = useRef<AbortController | null>(null);
  const previewLoadSeqRef = useRef(0);
  const pdfInspectSeqRef = useRef(0);
  const dirtyBlocksCaseIdRef = useRef<string | null>(null);
  const dirtyBlockIdsRef = useRef<Set<string>>(new Set());

  // Mistake-Proofing Guard Modal
  const [safetyGuard, setSafetyGuard] = useState<SafetyGuardState | null>(null);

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
    const data = await res.json().catch(() => ({}));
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

  const syncBlockDrafts = useCallback((c: IntakeCase, clearBlockId?: string) => {
    const isSameCase = dirtyBlocksCaseIdRef.current === c.id;
    if (!isSameCase) {
      dirtyBlocksCaseIdRef.current = c.id;
      dirtyBlockIdsRef.current = new Set();
      setDirtyBlockIds([]);
    } else if (clearBlockId) {
      dirtyBlockIdsRef.current.delete(clearBlockId);
      setDirtyBlockIds(Array.from(dirtyBlockIdsRef.current));
    }

    setBlockDrafts((prev) => {
      const nextBlockText: Record<string, string> = {};
      for (const b of c.draftBlocks || []) {
        // GPC-08: Preserve unsaved typing in other blocks of the same case when one block saves!
        if (isSameCase && dirtyBlockIdsRef.current.has(b.id) && prev[b.id] !== undefined) {
          nextBlockText[b.id] = prev[b.id];
        } else {
          nextBlockText[b.id] = b.content;
        }
      }
      return nextBlockText;
    });
  }, []);

  const loadCaseBundle = useCallback(
    async (caseId: string, useBrowser = false) => {
      // GPC-09: Sequence guard + AbortController prevents stale case responses overwriting the newly selected case
      const seq = ++caseLoadSeqRef.current;
      caseLoadAbortRef.current?.abort();
      const controller = new AbortController();
      caseLoadAbortRef.current = controller;
      setLoadingCase(true);

      try {
        if (useBrowser || storageBackend === "browser_local") {
          const found = await getBrowserCase(caseId);
          if (seq !== caseLoadSeqRef.current) return null;
          if (!found) {
            setBundle(null);
            notify("ไม่พบงานสำนวนนี้ในหน่วยความจำเครื่อง", "error");
            return null;
          }
          const b = buildBrowserBundle(found);
          setBundle(b);
          syncBlockDrafts(found);
          return b;
        }
        const res = await fetch(`/api/cases/${caseId}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (seq !== caseLoadSeqRef.current) return null;
        const data = await res.json().catch(() => ({}));
        if (seq !== caseLoadSeqRef.current) return null;
        if (!res.ok) {
          setBundle(null);
          notify(data.error || "โหลดสำนวนไม่สำเร็จ", "error");
          return null;
        }
        setBundle(data);
        syncBlockDrafts(data.case);
        return data as CaseBundle;
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return null;
        if (seq === caseLoadSeqRef.current) {
          setBundle(null);
          notify("โหลดสำนวนไม่สำเร็จ", "error");
        }
        return null;
      } finally {
        if (seq === caseLoadSeqRef.current) {
          setLoadingCase(false);
        }
      }
    },
    [notify, storageBackend, syncBlockDrafts],
  );

  // GPC-27: Keyboard Escape handler for workspace modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (safetyGuard) setSafetyGuard(null);
      else if (modalOpen) setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [safetyGuard, modalOpen]);

  // Load active legal officer profile + runtime capabilities (direct open access)
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.user) {
          setMe({
            id: "portal_user",
            username: "gpc",
            displayName: "ฝ่ายนิติกร ก.พ.ค.ตร.",
            role: "OFFICER",
          });
          void refreshCases();
          return;
        }
        setMe(d.user as MeUser);
        const isLocal = Boolean(d.localOfficerMode);
        const needsAct = Boolean(d.activationRequired);
        const isAct = d.activated !== undefined ? Boolean(d.activated) : true;
        setLocalOfficerMode(isLocal);
        setActivationRequired(needsAct);
        setMachineActivated(isAct);
        if (d.appVersion) setAppVersion(String(d.appVersion));
        if (d.officerConfig) {
          const cfg = d.officerConfig as LocalOfficerConfigView;
          setOfficerConfig(cfg);
          if (cfg.officerName) setActOfficerInput(cfg.officerName);
        }
        if (d.storage) setStorageBackend(String(d.storage));
        if (d.ocr) {
          setOcrCaps({
            localPythonAvailable: Boolean(d.ocr.localPythonAvailable),
            localWarmWorkerAvailable: Boolean(d.ocr.localWarmWorkerAvailable),
            iappApiConfigured: Boolean(d.ocr.iappApiConfigured),
          });
        }
        if (!(isLocal && needsAct && !isAct)) {
          void refreshCases();
        }
        if (isLocal) {
          fetch("/api/local/update", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((u: UpdateCheckResult | null) => {
              if (u) setUpdateInfo(u);
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        setMe({
          id: "portal_user",
          username: "gpc",
          displayName: "ฝ่ายนิติกร ก.พ.ค.ตร.",
          role: "OFFICER",
        });
        void refreshCases();
      });
  }, [refreshCases]);

  // Automatic silent background sync whenever internet is connected (Local Officer Mode)
  useEffect(() => {
    if (!localOfficerMode) return;
    let cancelled = false;

    const applyStatus = (st: {
      enabled?: boolean;
      state?: "idle" | "syncing" | "synced" | "offline" | "conflict" | "error";
      pendingCount?: number;
      lastSuccessAt?: string | null;
      lastSyncedCount?: number;
      lastError?: string | null;
    } | null) => {
      if (cancelled || !st || typeof st !== "object") return;
      setAutoSyncStatus({
        enabled: Boolean(st.enabled),
        state: st.state || "idle",
        pendingCount: Number(st.pendingCount || 0),
        lastSuccessAt: st.lastSuccessAt || null,
        lastError: st.lastError || null,
      });
      if (st.lastSuccessAt && st.lastSuccessAt !== lastAutoSyncSuccessRef.current) {
        const hadPrev = lastAutoSyncSuccessRef.current !== null;
        lastAutoSyncSuccessRef.current = st.lastSuccessAt;
        if (hadPrev || Number(st.lastSyncedCount || 0) > 0) {
          void refreshCases();
        }
      }
    };

    const triggerSilentSweep = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        fetch("/api/local/sync", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((st) => applyStatus(st ? { ...st, state: "offline" } : null))
          .catch(() => {});
        return;
      }
      fetch("/api/local/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncAllPending: true }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(applyStatus)
        .catch(() => {});
    };

    const pollStatus = () => {
      fetch("/api/local/sync", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then(applyStatus)
        .catch(() => {});
    };

    const checkUpdateSilently = () => {
      fetch("/api/local/update", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((u: UpdateCheckResult | null) => {
          if (!cancelled && u) setUpdateInfo(u);
        })
        .catch(() => {});
    };

    triggerSilentSweep();
    const onOnline = () => {
      triggerSilentSweep();
      checkUpdateSilently();
    };
    const onOffline = () => {
      setAutoSyncStatus((prev) => (prev ? { ...prev, state: "offline" } : prev));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") triggerSilentSweep();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    const intervalId = window.setInterval(pollStatus, 30_000);
    const updateCheckIntervalId = window.setInterval(checkUpdateSilently, 30 * 60_000);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(intervalId);
      window.clearInterval(updateCheckIntervalId);
    };
  }, [localOfficerMode, refreshCases]);

  useEffect(() => {
    return () => {
      if (otaPollTimerRef.current !== null) {
        window.clearInterval(otaPollTimerRef.current);
        otaPollTimerRef.current = null;
      }
    };
  }, []);

  const beginOtaPolling = useCallback(
    (targetVersion: string) => {
      if (otaPollTimerRef.current !== null) {
        window.clearInterval(otaPollTimerRef.current);
        otaPollTimerRef.current = null;
      }
      setOtaUpdating({
        targetVersion,
        stage: `กำลังดาวน์โหลดและตรวจลายเซ็น SHA-256 สำหรับรุ่น v${targetVersion}...`,
      });
      const startedAt = Date.now();
      let sawDisconnect = false;

      otaPollTimerRef.current = window.setInterval(async () => {
        if (Date.now() - startedAt > 95_000) {
          if (otaPollTimerRef.current !== null) {
            window.clearInterval(otaPollTimerRef.current);
            otaPollTimerRef.current = null;
          }
          setOtaUpdating(null);
          notify(
            "การอัปเดตใช้เวลานานกว่าปกติ กรุณารอสักครู่แล้วกดรีเฟรช (F5) หรือเปิดโปรแกรมจากไอคอนหน้าจอ",
            "info",
          );
          return;
        }
        try {
          const res = await fetch("/api/health", { cache: "no-store" });
          if (!res.ok) {
            sawDisconnect = true;
            setOtaUpdating({
              targetVersion,
              stage: `กำลังสลับเป็นรุ่น v${targetVersion} และเปิดโปรแกรมใหม่...`,
            });
            return;
          }
          const h = (await res.json().catch(() => ({}))) as { appVersion?: string };
          if (h.appVersion === targetVersion || (sawDisconnect && Boolean(h.appVersion))) {
            if (otaPollTimerRef.current !== null) {
              window.clearInterval(otaPollTimerRef.current);
              otaPollTimerRef.current = null;
            }
            setOtaUpdating({
              targetVersion,
              stage: `อัปเดตเป็นรุ่น v${h.appVersion || targetVersion} เรียบร้อยแล้ว กำลังรีโหลดหน้าจอ...`,
            });
            window.setTimeout(() => window.location.reload(), 650);
          }
        } catch {
          sawDisconnect = true;
          setOtaUpdating({
            targetVersion,
            stage: `กำลังสลับเป็นรุ่น v${targetVersion} และเปิดโปรแกรมใหม่...`,
          });
        }
      }, 1800);
    },
    [notify],
  );

  const handleOneClickOtaUpdate = useCallback(async () => {
    const targetVer = updateInfo?.otaVersion || updateInfo?.remoteVersion || "";
    if (!targetVer || !updateInfo?.canAutoUpdate) {
      setOfficerSettingsOpen(true);
      return;
    }
    const sizeText =
      updateInfo.otaSizeBytes && updateInfo.otaSizeBytes > 0
        ? ` (~${(updateInfo.otaSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
        : "";
    const notesLine = updateInfo.otaNotes ? `\nรายละเอียด: ${updateInfo.otaNotes}` : "";
    if (
      !confirm(
        `อัปเดตโปรแกรมเป็นรุ่น v${targetVer}${sizeText} ทันทีหรือไม่?${notesLine}\n\nระบบจะสำรองข้อมูลสำนวนอัตโนมัติ ตรวจลายเซ็น SHA-256 และรีโหลดให้ใน ~10 วินาที (ข้อมูลและรหัสสิทธิ์อยู่ครบ)`,
      )
    ) {
      return;
    }
    setOtaUpdating({
      targetVersion: targetVer,
      stage: `กำลังเตรียมดาวน์โหลดชุดอัปเดต v${targetVer}...`,
    });
    try {
      const res = await fetch("/api/local/update", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เริ่มอัปเดตไม่สำเร็จ");
      if (data.mode === "ota") {
        beginOtaPolling(String(data.targetVersion || targetVer));
      } else {
        setOtaUpdating(null);
        notify(data.message || "เริ่มหน้าต่างอัปเดตโปรแกรมแล้ว", "success");
      }
    } catch (err) {
      setOtaUpdating(null);
      notify(err instanceof Error ? err.message : "เริ่มอัปเดตไม่สำเร็จ", "error");
    }
  }, [beginOtaPolling, notify, updateInfo]);

  // Active document selector (syncs review form imperatively — zero effect cascading)
  const activeDoc: IntakeDocument | null = useMemo(() => {
    if (!bundle?.case?.documents?.length) return null;
    return bundle.case.documents.find((d) => d.id === activeDocId) || null;
  }, [bundle, activeDocId]);

  const selectDocForReview = useCallback((doc: IntakeDocument | null) => {
    const seq = ++previewLoadSeqRef.current;
    if (!doc) {
      setActiveDocId(null);
      setPagePreviews({});
      return;
    }
    setActiveDocId(doc.id);
    // GPC-11: Use nullish coalescing so an intentionally empty editedText ("") is preserved
    setEditorText(doc.editedText ?? doc.cleanedText ?? doc.rawText ?? "");
    setRevSlot(doc.slotType);
    setRevRespName(doc.respondentName || "");
    setRevRepName(doc.representativeName || "");
    setRevRoundNo(doc.roundNo || 1);
    setRevDocDate(doc.docDateText || "");
    setRevDocNo(doc.docNumber || "");
    const firstPg = doc.pages?.length ? Math.min(...doc.pages.map((p) => p.pageNo)) : 1;
    setCurrentPageNo(firstPg);
    setAutoFixNotice("");
    setPagePreviews({});
    void loadPagePreviews(doc.id).then((prev) => {
      if (seq === previewLoadSeqRef.current) setPagePreviews(prev);
    });
  }, []);

  const liveProofread = useMemo(() => proofreadText(editorText), [editorText]);

  const parsedPageChoice = useMemo(() => {
    if (!upPdfTotalPages || upPageMode === "all") {
      return {
        pages: upPdfTotalPages
          ? Array.from({ length: upPdfTotalPages }, (_, i) => i + 1)
          : ([] as number[]),
        error: undefined as string | undefined,
      };
    }
    // GPC-22: Require non-empty selection in explicit range mode
    return parsePageSelection(upPageRangeText, upPdfTotalPages, { requireNonEmpty: true });
  }, [upPdfTotalPages, upPageMode, upPageRangeText]);

  async function handleSelectUploadFile(file: File | null) {
    const seq = ++pdfInspectSeqRef.current;
    setUpFile(file);
    setUpPageMode("all");
    setUpPageRangeText("");
    setUpPdfTotalPages(null);
    if (!file) return;
    const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
    if (!isPdf) {
      setUpPdfTotalPages(1);
      return;
    }
    setUpInspectingPdf(true);
    try {
      const count = await inspectPdfPageCount(file);
      if (seq === pdfInspectSeqRef.current) setUpPdfTotalPages(count);
    } catch {
      if (seq === pdfInspectSeqRef.current) setUpPdfTotalPages(null);
    } finally {
      if (seq === pdfInspectSeqRef.current) setUpInspectingPdf(false);
    }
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
                body: JSON.stringify({
                  action: "update_meta",
                  expectedVersion: bundle?.case?.version,
                  ...payload,
                }),
              });
              const j = await res.json();
              if (res.status === 409 && j.code === "VERSION_CONFLICT") {
                await loadCaseBundle(activeCaseId);
                throw new Error(j.error || "มีข้อมูลรุ่นใหม่กว่าถูกบันทึกไปแล้ว กำลังโหลดล่าสุด...");
              }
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
    const docIdsToClean = (bundle?.case?.id === activeCaseId ? bundle.case.documents : []).map(
      (d) => d.id,
    );
    if (storageBackend === "browser_local") {
      const ok = await deleteBrowserCase(activeCaseId);
      if (!ok) {
        notify("ลบงานสำนวนในหน่วยความจำเครื่องไม่สำเร็จ", "error");
        return;
      }
      // GPC-12: Clean IndexedDB page previews for every document after case deletion succeeds
      for (const did of docIdsToClean) {
        await deletePagePreviews(did);
      }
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
      const delData = (await res.json().catch(() => ({}))) as {
        syncedDelete?: boolean;
        pendingDeleteSync?: boolean;
      };
      for (const did of docIdsToClean) {
        await deletePagePreviews(did);
      }
      setModalOpen(false);
      setActiveCaseId(null);
      setBundle(null);
      selectDocForReview(null);
      await refreshCases(searchQuery);
      if (localOfficerMode) {
        fetch("/api/local/sync", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((st) => {
            if (st && typeof st === "object") {
              setAutoSyncStatus({
                enabled: Boolean(st.enabled),
                state: st.state || "idle",
                pendingCount: Number(st.pendingCount || 0),
                lastSuccessAt: st.lastSuccessAt || null,
                lastError: st.lastError || null,
              });
            }
          })
          .catch(() => {});
      }
      notify(
        delData.syncedDelete
          ? "ลบงานสำนวนในเครื่องและบนเว็บท่านกรรมการเรียบร้อยแล้ว"
          : delData.pendingDeleteSync
            ? "ลบงานสำนวนในเครื่องแล้ว (ระบบจะลบบนเว็บให้อัตโนมัติทันทีที่ต่ออินเทอร์เน็ต)"
            : "ลบงานสำนวนแล้ว",
        "success",
      );
    } else {
      const errData = await res.json().catch(() => ({}));
      notify(errData.error || "ลบงานสำนวนไม่สำเร็จ", "error");
    }
  }

  // ---------- Upload & Per-Page OCR ----------

  function openSlotUpload(slot: IntakeSlotType) {
    const info = INTAKE_SLOT_CATALOG[slot];
    setSelectedSlot(slot);
    setShowUploadAdvanced(false);
    setUpFile(null);
    setUpPdfTotalPages(null);
    setUpPageMode("all");
    setUpPageRangeText("");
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
    if (upPageMode === "range" && upPdfTotalPages && upPdfTotalPages > 1) {
      if (parsedPageChoice.error || !parsedPageChoice.pages.length) {
        notify(parsedPageChoice.error || "กรุณาระบุเลขหน้าที่ต้องการอ่านให้ถูกต้อง", "error");
        return;
      }
    }

    setUploading(true);
    setUploadProgress({ done: 0, total: 1, text: "กำลังเตรียมอ่านเอกสาร..." });
    try {
      const selectedPages =
        upPageMode === "range" && upPdfTotalPages && upPdfTotalPages > 1
          ? parsedPageChoice.pages
          : undefined;

      const ocrAvailable = Boolean(
        ocrCaps.localWarmWorkerAvailable ||
          ocrCaps.localPythonAvailable ||
          ocrCaps.iappApiConfigured ||
          customIappKey,
      );

      const processed = await processUploadedFileInBrowser(
        upFile,
        {
          forceOcr: ocrAvailable,
          dewarp: true,
          iappApiKey: customIappKey,
          selectedPages,
        },
        (done, total, text) => setUploadProgress({ done, total, text }),
      );

      setUploadProgress({
        done: processed.pageCount,
        total: processed.pageCount,
        text: "กำลังวิเคราะห์อักขระ คำผิด และตัวเลข...",
      });

      const docPayload = {
        action: "add_document",
        expectedVersion: bundle?.case?.version,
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
        confidenceUnknown: processed.confidenceUnknown,
        trimBoilerplate: true,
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
              if (res.status === 409 && j.code === "VERSION_CONFLICT") {
                await loadCaseBundle(activeCaseId);
                throw new Error(j.error || "มีข้อมูลรุ่นใหม่กว่าถูกบันทึกไปแล้ว กำลังโหลดล่าสุด...");
              }
              if (!res.ok) throw new Error(j.error || "บันทึกเอกสารไม่สำเร็จ");
              return j;
            })();

      const newDoc = data.document as IntakeDocument | undefined;
      if (newDoc) {
        await savePagePreviews(newDoc.id, processed.pagePreviews);
        selectDocForReview(newDoc);
        const charAudit = proofreadText(newDoc.editedText ?? newDoc.cleanedText ?? newDoc.rawText ?? "");
        setAuditSubTab(charAudit.issues.length > 0 ? "spelling" : "numbers");
      }
      setBundle(data as unknown as CaseBundle);
      setSelectedSlot(null);
      setUpFile(null);
      setUpPdfTotalPages(null);
      setUpPageMode("all");
      setUpPageRangeText("");
      await refreshCases(searchQuery);
      notify(
        `อ่านเอกสาร ${toThaiDigits(String(processed.pageCount))} หน้าและวิเคราะห์อักขระเรียบร้อย — ตรวจทานก่อนพรีวิว`,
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

  async function patchCase(
    payload: Record<string, unknown>,
    successMsg?: string,
    opts?: { clearDirtyBlockId?: string },
  ) {
    if (!activeCaseId || !bundle || bundle.case.id !== activeCaseId) return null;
    if (storageBackend === "browser_local") {
      try {
        const data = await patchBrowserCase(activeCaseId, payload);
        const nextBundle = data as unknown as CaseBundle;
        setBundle(nextBundle);
        syncBlockDrafts(nextBundle.case, opts?.clearDirtyBlockId);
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
      body: JSON.stringify({ ...payload, expectedVersion: bundle.case.version }),
    });
    const data = await res.json();
    if (res.status === 409 && data.code === "VERSION_CONFLICT") {
      notify(
        data.error || "มีข้อมูลรุ่นใหม่กว่าถูกบันทึกไปแล้ว กำลังโหลดล่าสุด (ข้อความค้างแก้ในบล็อกอื่นยังคงอยู่)...",
        "error",
      );
      await loadCaseBundle(activeCaseId);
      return null;
    }
    if (!res.ok) {
      notify(data.error || "ดำเนินการไม่สำเร็จ", "error");
      return { __error: true, status: res.status, code: data.code, error: data.error };
    }
    setBundle(data);
    syncBlockDrafts(data.case, opts?.clearDirtyBlockId);
    await refreshCases(searchQuery);
    if (successMsg) notify(successMsg, "success");
    return data;
  }

  async function handleSaveReview(silent = false): Promise<boolean> {
    if (!activeDoc) return false;
    const res = await patchCase(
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
    return Boolean(res && !res.__error);
  }

  async function handleAutoFix() {
    if (!activeDoc) return;
    const data = await patchCase({
      action: "autofix_document",
      docId: activeDoc.id,
      text: editorText,
      convertThaiDigits: true,
    });
    if (!data || data.__error) return;
    const fixedDoc = data.document as IntakeDocument | undefined;
    if (fixedDoc) {
      setEditorText(fixedDoc.editedText ?? "");
      const changes = (data.changes as Array<{ rule: string; count: number }> | undefined) || [];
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

  async function executeAppendToDraft(docId: string, replaceExisting = false, ignoreAlerts = false) {
    // GPC-05: When invoked from Tab 2 review, save & append atomically in a SINGLE request/version!
    const fromReview = activeDoc?.id === docId && activeTab === "review";
    const data = fromReview
      ? await patchCase({
          action: "save_and_append_document",
          docId,
          slotType: revSlot,
          respondentName: revRespName,
          representativeName: revRepName,
          roundNo: revRoundNo,
          docDateText: revDocDate,
          docNumber: revDocNo,
          editedText: editorText,
          replaceExisting,
          ignoreAlerts,
        })
      : await patchCase({
          action: "append_to_draft",
          docId,
          replaceExisting,
        });

    if (!data || data.__error) return;
    if (data.appendAction === "needs_alert_confirm") {
      setSafetyGuard({
        kind: "append",
        docId,
        replaceExisting,
        alertCount: Number(data.alertCount || 1),
        discrepancyCount: 0,
        targetDocId: docId,
      });
      return;
    }
    if (data.appendAction === "already_in_draft") {
      if (
        confirm(
          "เอกสารนี้อยู่ในฉบับร่างแล้ว ต้องการอัปเดตข้อความของเฉพาะเอกสารนี้ทับในร่างหรือไม่? (ส่วนอื่นคงเดิม และจะไม่ทับบล็อกที่ล็อกไว้)",
        )
      ) {
        await executeAppendToDraft(docId, true, ignoreAlerts);
      }
      return;
    }
    notify(String(data.message || "นำเข้าต่อท้ายฉบับร่างแล้ว"), "success");
    setActiveTab("draft");
  }

  async function handleAppendToDraft(docId: string, replaceExisting = false) {
    // From Tab 2 review, run atomic save_and_append_document so alerts are calculated on the NEW edited text!
    if (activeDoc?.id === docId && activeTab === "review") {
      await executeAppendToDraft(docId, replaceExisting, false);
      return;
    }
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
    await executeAppendToDraft(docId, replaceExisting, false);
  }

  async function handleDeleteDoc(docId: string) {
    const linked = (bundle?.case.draftBlocks || []).filter((b) => b.documentId === docId);
    let blockMode: "delete_blocks" | "detach_blocks" = "delete_blocks";
    let forceDeleteLocked = false;
    if (linked.length > 0) {
      const hasLocked = linked.some((b) => b.isLocked);
      const msg = hasLocked
        ? `เอกสารนี้มีบล็อกที่นิติกรแก้ไขและล็อกไว้ ${toThaiDigits(String(linked.length))} ส่วนในฉบับร่าง\n- กด ตกลง เพื่อลบเอกสารและลบบล็อกที่เกี่ยวข้องออกจากร่าง\n- กด ยกเลิก เพื่อหยุด`
        : `เอกสารนี้ถูกนำเข้าฉบับร่างแล้ว ${toThaiDigits(String(linked.length))} ส่วน\nยืนยันลบเอกสารพร้อมนำส่วนนี้ออกจากฉบับร่างและไฟล์ Word หรือไม่?`;
      if (!confirm(msg)) return;
      if (hasLocked) {
        const keepAsDetached = confirm(
          "ต้องการ 'เก็บข้อความที่นิติกรแก้ไว้' เป็นข้อความอิสระในร่างแทนการลบทิ้งหรือไม่?\n- ตกลง = เก็บข้อความไว้เป็นข้อความอิสระ\n- ยกเลิก = ลบทิ้งทั้งเอกสารและบล็อกที่ล็อก",
        );
        if (keepAsDetached) blockMode = "detach_blocks";
        else forceDeleteLocked = true;
      }
    } else if (!confirm("ยืนยันลบไฟล์เอกสารนี้?")) {
      return;
    }

    // GPC-12: Delete on server/store FIRST; delete IndexedDB preview images ONLY AFTER persistence succeeds!
    const res = await patchCase(
      { action: "delete_document", docId, blockMode, forceDeleteLocked },
      blockMode === "detach_blocks"
        ? "ลบเอกสารแล้ว (เก็บข้อความในร่างเป็นข้อความอิสระ)"
        : "ลบเอกสารและนำส่วนที่เกี่ยวข้องออกจากฉบับร่างแล้ว",
    );
    if (!res || res.__error) return;
    const previewCleaned = await deletePagePreviews(docId);
    if (!previewCleaned) {
      notify("ลบเอกสารแล้ว แต่ล้างภาพแคชในเบราว์เซอร์ไม่สำเร็จ", "info");
    }
    if (activeDocId === docId) selectDocForReview(null);
  }

  async function handleReorderDocuments(nextDocIds: string[]) {
    if (!bundle || reorderingDocs) return;
    const currentIds = bundle.case.documents.map((d) => d.id);
    if (
      nextDocIds.length === currentIds.length &&
      nextDocIds.every((id, i) => id === currentIds[i])
    ) {
      return;
    }
    setReorderingDocs(true);
    try {
      await patchCase(
        { action: "reorder_documents", docIds: nextDocIds },
        "จัดลำดับเอกสารใหม่แล้ว (อัปเดตลำดับฉบับร่างและไฟล์ Word เรียบร้อย)",
      );
    } finally {
      setReorderingDocs(false);
    }
  }

  async function handleMoveDocument(idx: number, delta: number) {
    if (!bundle || reorderingDocs) return;
    const arr = [...bundle.case.documents];
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    await handleReorderDocuments(arr.map((d) => d.id));
  }

  async function handleDropDocumentOn(targetDocId: string) {
    const sourceDocId = draggingDocId;
    setDraggingDocId(null);
    setDragOverDocId(null);
    if (!bundle || !sourceDocId || sourceDocId === targetDocId) return;
    const ids = bundle.case.documents.map((d) => d.id);
    const fromIdx = ids.indexOf(sourceDocId);
    const toIdx = ids.indexOf(targetDocId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await handleReorderDocuments(next);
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
    if (!activeCaseId || !bundle || bundle.case.id !== activeCaseId) return;
    // GPC-08: Guard against exporting stale saved version while block edits or review text are unsaved!
    if (dirtyBlockIds.length > 0) {
      if (!confirm(`มีบล็อกในฉบับร่างที่ยังไม่ได้กดบันทึก ${toThaiDigits(String(dirtyBlockIds.length))} ส่วน — กด ตกลง เพื่อส่งออกเฉพาะฉบับที่บันทึกไว้แล้ว หรือ ยกเลิก เพื่อกลับไปบันทึกก่อน`)) {
        setActiveTab("draft");
        return;
      }
    }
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

  async function handlePushToPortal(forceOverwrite = false) {
    if (!activeCaseId || !bundle || bundle.case.id !== activeCaseId || !localOfficerMode) return;
    if (!officerConfig?.syncConfigured) {
      setOfficerSettingsOpen(true);
      notify("กรุณาใส่รหัสเชื่อมต่อเว็บท่านกรรมการ (Sync Token) ก่อนส่งงาน", "info");
      return;
    }
    // GPC-08: Warn if there are unsaved block edits before pushing to portal
    if (!forceOverwrite && dirtyBlockIds.length > 0) {
      if (
        !confirm(
          `มีบล็อกในฉบับร่างที่ยังไม่ได้บันทึก ${toThaiDigits(String(dirtyBlockIds.length))} ส่วน — กด ตกลง เพื่อส่งเฉพาะฉบับที่บันทึกแล้ว หรือ ยกเลิก เพื่อกลับไปกดบันทึกก่อน`,
        )
      ) {
        setActiveTab("draft");
        return;
      }
    }
    setSyncingCase(true);
    try {
      const res = await fetch("/api/local/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId: activeCaseId, forceOverwrite }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.code === "PORTAL_CONFLICT") {
        const okOverwrite = confirm(
          `${data.error || "บนเว็บท่านกรรมการมีรุ่นที่ใหม่กว่าอยู่แล้ว"}\nต้องการยืนยันส่งฉบับในเครื่องนี้ไปแทนที่บนเว็บหรือไม่?`,
        );
        if (okOverwrite) {
          setSyncingCase(false);
          await handlePushToPortal(true);
        }
        return;
      }
      if (!res.ok) throw new Error(data.error || "ส่งงานขึ้นเว็บท่านกรรมการไม่สำเร็จ");
      await loadCaseBundle(activeCaseId);
      await refreshCases(searchQuery);
      notify(
        data.hasNewerLocalEdits
          ? "ส่งฉบับก่อนหน้าขึ้นเว็บแล้ว แต่มีงานแก้ใหม่ในเครื่องที่ยังไม่ได้ส่ง"
          : "ส่งฉบับร่างล่าสุดขึ้นเว็บ พล.ต.อ.วิเชียร เรียบร้อยแล้ว",
        "success",
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "ส่งงานขึ้นเว็บไม่สำเร็จ", "error");
    } finally {
      setSyncingCase(false);
    }
  }

  // ---------- Render: Loading Session ----------
  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8fafc]">
        <div className="flex items-center gap-3 text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-[#b91c1c]" />
          <span>กำลังโหลด...</span>
        </div>
      </div>
    );
  }

  // ---------- Render: One-Time First-Setup Access Key Activation (Desktop PC Only) ----------
  if (localOfficerMode && activationRequired && !machineActivated) {
    async function handleActivateMachine(e: React.FormEvent) {
      e.preventDefault();
      setActError("");
      setActLoading(true);
      try {
        const res = await fetch("/api/local/activate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accessKey: actKeyInput.trim(),
            officerName: actOfficerInput.trim() || "นิติกร ก.พ.ค.ตร.",
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setActError(data.error || "รหัส Access Key ไม่ถูกต้อง");
          return;
        }
        const nextCfg = data.officerConfig as LocalOfficerConfigView;
        setOfficerConfig(nextCfg);
        setMe((prev) => (prev ? { ...prev, displayName: nextCfg.officerName } : prev));
        setMachineActivated(true);
        void refreshCases();
        notify(`เปิดใช้งานสิทธิ์ ${nextCfg.accessKeyId || data.accessKeyId} เรียบร้อยแล้ว`, "success");
      } catch {
        setActError("ไม่สามารถตรวจสอบรหัสได้ กรุณาลองใหม่อีกครั้ง");
      } finally {
        setActLoading(false);
      }
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f8fafc] px-4 py-10 text-[#09090b]">
        <div className="exec-card w-full max-w-md p-7">
          <div className="flex items-center gap-3">
            <img src="/kpkt-logo.png" alt="ตราสัญลักษณ์ ก.พ.ค.ตร." className="h-12 w-12 object-contain" />
            <div>
              <h1 className="text-base font-bold text-[#09090b]">ลงทะเบียนเปิดใช้งานครั้งแรก</h1>
              <p className="text-xs text-slate-600">ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (เครื่องนิติกร)</p>
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            กรอกรหัสสิทธิ์เฉพาะรายคน (Access Key) ที่ได้รับจากสำนักงาน ก.พ.ค.ตร. เพียงครั้งเดียวเมื่อติดตั้งครั้งแรก
            จากนั้นเครื่องนี้จะใช้งานออฟไลน์และซิงค์อัตโนมัติได้ทันทีโดยไม่ต้องล็อกอินซ้ำ
          </p>

          <form onSubmit={handleActivateMachine} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="first-act-name" className="mb-1 block text-xs font-bold text-slate-700">
                ชื่อ–ตำแหน่งนิติกร
              </label>
              <input
                id="first-act-name"
                required
                value={actOfficerInput}
                onChange={(e) => setActOfficerInput(e.target.value)}
                placeholder="เช่น พ.ต.ท. สมชาย ใจดี (นิติกร ก.พ.ค.ตร.)"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#b91c1c] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="first-act-key" className="mb-1 block text-xs font-bold text-slate-700">
                รหัส Access Key ประจำตัว
              </label>
              <input
                id="first-act-key"
                required
                autoFocus
                value={actKeyInput}
                onChange={(e) => setActKeyInput(e.target.value.toUpperCase())}
                placeholder="เช่น GPC-01-XXXX-XXXX"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider text-slate-900 focus:border-[#b91c1c] focus:outline-none"
              />
            </div>

            {actError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                {actError}
              </div>
            )}

            <button
              type="submit"
              disabled={actLoading || !actKeyInput.trim()}
              className="exec-red-pill flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-50"
            >
              {actLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              ยืนยันรหัส Access Key และเริ่มใช้งาน
            </button>
          </form>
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
    ? (activeDoc.editedText ?? activeDoc.cleanedText ?? activeDoc.rawText ?? "")
    : "";
  const isEditorDirty = Boolean(activeDoc && editorText !== savedActiveDocText);

  const availablePageNos = (() => {
    if (!activeDoc) return [1];
    const fromPages = (activeDoc.pages || []).map((p) => p.pageNo).filter((n) => n >= 1);
    const fromPreviews = Object.keys(pagePreviews)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n >= 1);
    const merged = Array.from(new Set([...fromPages, ...fromPreviews])).sort((a, b) => a - b);
    if (merged.length) return merged;
    return Array.from({ length: Math.max(1, activeDoc.pageCount || 1) }, (_, i) => i + 1);
  })();
  const currentPageIdx = Math.max(0, availablePageNos.indexOf(currentPageNo));

  const firstAlertDoc = (bundle?.case.documents || []).find((d) =>
    (d.numericAudits || []).some(
      (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
    ),
  );
  const firstUndraftedDoc = (bundle?.case.documents || []).find((d) => !d.isInDraft);

  const storageLabel = localOfficerMode
    ? "เครื่องนิติกร"
    : storageBackend === "postgresql" || storageBackend === "vercel_blob"
      ? "คลาวด์ส่วนตัว"
      : storageBackend === "browser_local"
        ? "สำรองในเครื่อง"
        : "เซิร์ฟเวอร์";

  const ocrLabel = ocrCaps.localWarmWorkerAvailable
    ? "OpenThai 2.2 (เร็วพิเศษ)"
    : ocrCaps.localPythonAvailable
      ? "OpenThai 2.2 พร้อมใช้"
      : ocrCaps.iappApiConfigured || customIappKey
        ? "OCR คลาวด์"
        : "พร้อมตรวจ Word";

  const totalDocsAllCases = cases.reduce((acc, c) => acc + c.docCount, 0);
  const totalDraftedAllCases = cases.reduce((acc, c) => acc + c.draftedDocCount, 0);
  const totalPendingAlertsAllCases = cases.reduce((acc, c) => acc + c.pendingAlerts, 0);
  const readyCasesCount = cases.filter((c) => c.blockCount > 0 && c.pendingAlerts === 0).length;
  const alertCasesCount = cases.filter((c) => c.pendingAlerts > 0).length;
  const undraftedCasesCount = cases.filter((c) => c.docCount === 0 || c.draftedDocCount < c.docCount).length;
  const syncedCasesCount = cases.filter((c) => Boolean(c.syncedAt)).length;
  const draftCompletionPct =
    totalDocsAllCases > 0 ? Math.round((totalDraftedAllCases / totalDocsAllCases) * 100) : 0;

  const filteredRegistryCases = cases.filter((c) => {
    if (registryFilter === "alerts") return c.pendingAlerts > 0;
    if (registryFilter === "undrafted") return c.docCount === 0 || c.draftedDocCount < c.docCount;
    if (registryFilter === "ready") return c.blockCount > 0 && c.pendingAlerts === 0;
    return true;
  });

  const confirmDiscardUnsaved = (): boolean => {
    if (dirtyBlockIds.length > 0 || isEditorDirty) {
      return confirm(
        "มีข้อความที่ยังไม่ได้บันทึก ต้องการเปลี่ยนหน้าโดยทิ้งข้อความที่ยังไม่บันทึกหรือไม่?",
      );
    }
    return true;
  };

  const navigateHome = (targetView: "dashboard" | "registry" | "guide" = "dashboard") => {
    if (activeCaseId && !confirmDiscardUnsaved()) return;
    dirtyBlockIdsRef.current = new Set();
    setDirtyBlockIds([]);
    setActiveCaseId(null);
    setBundle(null);
    setActiveDocId(null);
    setSelectedSlot(null);
    setHomeView(targetView);
  };

  const openCaseItem = (
    c: IntakeCaseSummary,
    preferredTab?: "intake" | "review" | "draft",
  ) => {
    if (c.id === activeCaseId && bundle) {
      if (preferredTab) setActiveTab(preferredTab);
      return;
    }
    if (!confirmDiscardUnsaved()) return;
    dirtyBlockIdsRef.current = new Set();
    setDirtyBlockIds([]);
    setActiveCaseId(c.id);
    setBundle(null);
    setActiveDocId(null);
    setSelectedSlot(null);
    setActiveTab(preferredTab || (!localOfficerMode && c.blockCount > 0 ? "draft" : "intake"));
    void loadCaseBundle(c.id);
  };

  const renderMainCaseRegistryBlock = (title: string, compactHeader = false) => (
    <div className="exec-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#09090b]">{title}</h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
              {toThaiDigits(String(filteredRegistryCases.length))} / {toThaiDigits(String(cases.length))} สำนวน
            </span>
          </div>
          {!compactHeader && (
            <p className="mt-0.5 text-xs text-slate-500">
              แสดงชื่อผู้ร้องทุกข์/ผู้อุทธรณ์ เลขดำ และเรื่องแบบเต็มบรรทัด คลิกเพื่อเปิดจัดทำฉบับร่างต่อได้ทันที
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "ทั้งหมด", count: cases.length },
              { id: "alerts", label: "รอตรวจตัวเลข", count: alertCasesCount },
              { id: "undrafted", label: "รอลงฉบับร่าง", count: undraftedCasesCount },
              { id: "ready", label: "พร้อมส่งออก Word", count: readyCasesCount },
            ] as const
          ).map((f) => {
            const active = registryFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setRegistryFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "exec-red-pill"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {f.label} ({toThaiDigits(String(f.count))})
              </button>
            );
          })}
        </div>
      </div>

      {filteredRegistryCases.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <FolderOpen className="mx-auto h-9 w-9 text-slate-400" />
          <p className="mt-2.5 text-sm font-semibold text-slate-700">
            {cases.length === 0
              ? searchQuery.trim()
                ? "ไม่พบสำนวนที่ตรงกับคำค้นหา"
                : "ยังไม่มีสำนวนในทะเบียน"
              : "ไม่มีสำนวนในหมวดกรองที่เลือก"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {cases.length === 0
              ? "กดปุ่ม \"+ เปิดงานใหม่\" ด้านซ้ายเพื่อสร้างสำนวนแรก"
              : "ลองสลับตัวกรองเป็น \"ทั้งหมด\" เพื่อดูสำนวนทั้งหมด"}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {filteredRegistryCases.map((c) => {
            const pct = c.docCount > 0 ? Math.round((c.draftedDocCount / c.docCount) * 100) : 0;
            const blackLabel = c.blackNumber
              ? c.blackNumber.startsWith("รท.") || c.blackNumber.startsWith("อธ.")
                ? c.blackNumber
                : `รท. ${c.blackNumber}`
              : "ยังไม่ระบุเลขดำ";
            return (
              <div
                key={c.id}
                className="flex flex-col gap-3 px-5 py-4 transition hover:bg-slate-50 lg:flex-row lg:items-center lg:justify-between"
              >
                {/* Full-Width Petitioner Name & Subject (Never Cramped) */}
                <button
                  type="button"
                  onClick={() => openCaseItem(c)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-[#991b1b]">
                      {blackLabel}
                    </span>
                    <span className="text-[15px] font-bold leading-snug text-[#09090b]">
                      {c.petitionerName}
                    </span>
                  </div>
                  {c.subject && (
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {c.subject}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      อัปเดต {formatThaiShortDateTime(c.updatedAt) || "-"}
                    </span>
                    {c.syncedAt && (
                      <span className="font-medium text-emerald-700">
                        {localOfficerMode
                          ? `ซิงค์ขึ้นเว็บแล้ว · ${formatThaiShortDateTime(c.syncedAt)}`
                          : `ส่งโดย: ${c.syncedByOfficer || "นิติกร"}${c.syncedByKeyId ? ` (${c.syncedByKeyId})` : ""} · ${formatThaiShortDateTime(c.syncedAt)}`}
                      </span>
                    )}
                  </div>
                </button>

                {/* Progress, Numeric Alerts & Quick Open Actions */}
                <div className="flex shrink-0 flex-wrap items-center gap-3 lg:justify-end">
                  <div className="min-w-[152px]">
                    <div className="flex items-center justify-between gap-3 text-[11px] font-semibold text-slate-600">
                      <span className="whitespace-nowrap">
                        ไฟล์ {toThaiDigits(String(c.docCount))} · ลงร่าง {toThaiDigits(String(c.draftedDocCount))}
                      </span>
                      <span className="tabular-nums">{toThaiDigits(String(pct))}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <span
                    className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      c.pendingAlerts > 0
                        ? "bg-red-50 text-red-700"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {c.pendingAlerts > 0
                      ? `รอตรวจเลข ${toThaiDigits(String(c.pendingAlerts))} จุด`
                      : "ตัวเลขครบถ้วน"}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {c.blockCount > 0 && (
                      <button
                        type="button"
                        onClick={() => openCaseItem(c, "draft")}
                        className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                      >
                        ร่าง &amp; Word
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCaseItem(c)}
                      className="exec-red-pill inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold"
                    >
                      เปิดสำนวน
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-[#09090b] lg:flex-row">
      {/* Left Executive Navigation Sidebar (Sleek Navigation + Quick Recent Switch) */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white px-4 py-4 lg:sticky lg:top-0 lg:h-screen lg:w-[288px] lg:border-b-0 lg:border-r lg:px-5 lg:py-5">
        {/* Top Agency Brand Card (Clickable -> Go Home) */}
        <button
          type="button"
          onClick={() => navigateHome("dashboard")}
          className="flex shrink-0 items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition hover:border-slate-300"
        >
          <img
            src="/kpkt-logo.png"
            alt="ตราสัญลักษณ์ ก.พ.ค.ตร."
            className="h-10 w-10 shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-bold leading-snug text-[#09090b]">
              ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
            </div>
            <div className="mt-0.5 text-[10.5px] font-medium leading-tight text-slate-600">
              คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ
            </div>
          </div>
        </button>

        {/* Single Prominent Police Red Gradient CTA Pill */}
        <button
          type="button"
          onClick={openNewCaseModal}
          className="exec-red-pill mt-4 flex w-full shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold"
        >
          <Plus className="h-4 w-4" />
          เปิดงานใหม่
        </button>

        {/* Main Executive Navigation Menu */}
        <nav aria-label="เมนูหลัก" className="mt-4 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
          <button
            type="button"
            onClick={() => navigateHome("dashboard")}
            aria-current={!activeCaseId && homeView === "dashboard" ? "page" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-sm font-semibold transition ${
              !activeCaseId && homeView === "dashboard"
                ? "exec-red-pill"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            <span className="truncate">หน้าหลัก (Dashboard)</span>
          </button>

          <button
            type="button"
            onClick={() => navigateHome("registry")}
            aria-current={!activeCaseId && homeView === "registry" ? "page" : undefined}
            className={`flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-sm font-semibold transition ${
              !activeCaseId && homeView === "registry"
                ? "exec-red-pill"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Files className="h-4 w-4 shrink-0" />
              <span className="truncate">ทะเบียนสำนวนทั้งหมด</span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                !activeCaseId && homeView === "registry"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {toThaiDigits(String(cases.length))}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateHome("guide")}
            aria-current={!activeCaseId && homeView === "guide" ? "page" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-sm font-semibold transition ${
              !activeCaseId && homeView === "guide"
                ? "exec-red-pill"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <BookOpen className="h-4 w-4 shrink-0" />
            <span className="truncate">คู่มือการใช้งานและที่มา</span>
          </button>

          {/* Active Case Step Sub-Menu */}
          {bundle && (
            <div className="mt-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2.5">
              <div className="px-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                สำนวนที่กำลังเปิด
              </div>
              <div
                title={bundle.case.petitionerName}
                className="mt-0.5 truncate px-1.5 text-xs font-bold text-[#09090b]"
              >
                {bundle.case.petitionerName}
              </div>
              <div className="mt-2 space-y-1">
                {WORKFLOW_STEPS.map((step) => {
                  const isStepActive = activeTab === step.id;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(step.id);
                        if (step.id === "review" && !activeDocId && bundle.case.documents.length) {
                          selectDocForReview(bundle.case.documents[0]);
                        }
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                        isStepActive
                          ? "bg-red-50 text-[#991b1b]"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <span className="truncate">
                        {step.number}. {step.title}
                      </span>
                      {step.id === "review" && totalAlerts > 0 && (
                        <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                          {toThaiDigits(String(totalAlerts))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact Recent Cases Quick-Jump (Slim 1-Line List; Full Names Live in Main Area!) */}
          <div className="mt-3 pt-2">
            <div className="flex items-center justify-between px-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                สำนวนล่าสุด
              </span>
              {cases.length > 6 && (
                <button
                  type="button"
                  onClick={() => navigateHome("registry")}
                  className="text-[11px] font-semibold text-[#991b1b] hover:underline"
                >
                  ดูทั้งหมด
                </button>
              )}
            </div>
            <div className="mt-1.5 space-y-1">
              {cases.length === 0 ? (
                <div className="px-2 py-2 text-xs text-slate-500">ยังไม่มีสำนวน</div>
              ) : (
                cases.slice(0, 6).map((c) => {
                  const isActive = c.id === activeCaseId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={`${c.petitionerName}${c.blackNumber ? ` (${c.blackNumber})` : ""}`}
                      onClick={() => openCaseItem(c)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        isActive
                          ? "bg-red-50 font-bold text-[#991b1b]"
                          : "font-medium text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            c.pendingAlerts > 0
                              ? "bg-amber-500"
                              : isActive
                                ? "bg-[#dc2626]"
                                : "bg-emerald-500"
                          }`}
                        />
                        <span className="truncate">{c.petitionerName}</span>
                      </span>
                      {c.pendingAlerts > 0 && (
                        <span className="shrink-0 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                          {toThaiDigits(String(c.pendingAlerts))}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* System Shortcuts (Local Officer PC) */}
          {localOfficerMode && (
            <div className="mt-3 border-t border-slate-200/80 pt-3">
              <button
                type="button"
                onClick={() => setOfficerSettingsOpen(true)}
                className="flex w-full items-center gap-2.5 rounded-full px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100"
              >
                <Settings className="h-4 w-4 shrink-0 text-[#b91c1c]" />
                <span className="truncate">ตั้งค่าและซิงค์เครื่องนิติกร</span>
              </button>
            </div>
          )}
        </nav>

        {/* Bottom Left: Theme Switcher + Compact High-Contrast Patron Card */}
        <div className="mt-3 hidden shrink-0 space-y-2.5 border-t border-slate-200/80 pt-3 lg:block">
          <ThemeToggle showLabel className="w-full justify-center" />
          <button
            type="button"
            onClick={() => navigateHome("guide")}
            title="ดูคู่มือการใช้งาน วัตถุประสงค์ และที่มาของโปรแกรม"
            className="flex w-full items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5 text-left transition hover:border-slate-300"
          >
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white shadow-xs">
              <img
                src="/wichian-portrait.png"
                alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <div className="min-w-0 flex-1 leading-snug">
              <div className="truncate text-[13px] font-bold text-[#09090b]">
                พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
              </div>
              <div className="truncate text-[11px] font-semibold text-slate-800">
                กรรมการ ก.พ.ค.ตร.
              </div>
              <div className="whitespace-nowrap text-[10px] font-medium leading-tight text-slate-700">
                ผู้สนับสนุนและที่ปรึกษาการพัฒนาโปรแกรม
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Right Executive Column: Top Bar (Home + Search + Theme Toggle) + Main Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        {/* Sleek Top Sticky Header Bar */}
        <header className="sticky top-0 z-30 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {/* Prominent 1-Click Home Button */}
            <button
              type="button"
              onClick={() => navigateHome("dashboard")}
              title="กลับหน้าหลัก (Dashboard)"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                !activeCaseId && homeView === "dashboard"
                  ? "border-red-200 bg-red-50 text-[#991b1b]"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">หน้าหลัก</span>
            </button>

            <div className="hidden h-5 w-px bg-slate-200 sm:block" aria-hidden="true" />

            {/* Borderless Global Search Input */}
            <div className="relative flex min-w-[160px] flex-1 items-center">
              <Search className="pointer-events-none h-4 w-4 shrink-0 text-slate-400" />
              <input
                type="search"
                aria-label="ค้นหาสำนวนตามชื่อหรือเลขดำ"
                value={searchQuery}
                onChange={(e) => {
                  const q = e.target.value;
                  setSearchQuery(q);
                  void refreshCases(q);
                }}
                placeholder="ค้นหาเลขดำ, ชื่อผู้ร้องทุกข์/อุทธรณ์, เรื่อง..."
                className="w-full border-0 bg-transparent py-1.5 pl-2.5 pr-2 text-sm text-[#09090b] placeholder:text-slate-400 focus:outline-none"
              />
              {activeCaseId && searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => navigateHome("registry")}
                  className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-[#991b1b]"
                >
                  ดูผล ({toThaiDigits(String(cases.length))})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 xl:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {storageLabel} · {ocrLabel}
            </span>
            {localOfficerMode ? (
              <>
                {autoSyncStatus?.enabled && (
                  <button
                    type="button"
                    onClick={() => {
                      if (autoSyncStatus.state === "conflict" || autoSyncStatus.state === "error") {
                        notify(
                          autoSyncStatus.lastError ||
                            "กรุณากดปุ่ม 'ส่งขึ้นเว็บท่านกรรมการ' ในสำนวนหรือตรวจสอบการตั้งค่าเชื่อมต่อ",
                          "error",
                        );
                        if (autoSyncStatus.state === "error") setOfficerSettingsOpen(true);
                      }
                    }}
                    title={
                      autoSyncStatus.lastError ||
                      (autoSyncStatus.state === "offline"
                        ? "ทำงานออฟไลน์ได้ปกติ — เมื่อเชื่อมต่ออินเทอร์เน็ตจะอัปโหลดขึ้นเว็บท่านกรรมการให้อัตโนมัติ"
                        : "ซิงค์งานขึ้นเว็บท่านกรรมการอัตโนมัติทันทีที่มีอินเทอร์เน็ต")
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      autoSyncStatus.state === "syncing"
                        ? "border-sky-200 bg-sky-50 text-sky-800"
                        : autoSyncStatus.state === "conflict"
                          ? "border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200"
                          : autoSyncStatus.state === "error"
                            ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                            : autoSyncStatus.state === "offline"
                              ? "border-amber-200 bg-amber-50 text-amber-900"
                              : autoSyncStatus.pendingCount === 0
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-slate-200 bg-slate-50 text-slate-700"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        autoSyncStatus.state === "syncing"
                          ? "animate-pulse bg-sky-500"
                          : autoSyncStatus.state === "conflict"
                            ? "bg-amber-600"
                            : autoSyncStatus.state === "error"
                              ? "bg-red-600"
                              : autoSyncStatus.state === "offline"
                                ? "bg-amber-500"
                                : autoSyncStatus.pendingCount === 0
                                  ? "bg-emerald-600"
                                  : "bg-slate-400"
                      }`}
                    />
                    {autoSyncStatus.state === "syncing"
                      ? "กำลังซิงค์อัตโนมัติ..."
                      : autoSyncStatus.state === "conflict"
                        ? "ชนรุ่นบนเว็บ · กดส่งเพื่อตรวจ"
                        : autoSyncStatus.state === "error"
                          ? "ซิงค์ขัดข้อง · ตรวจตั้งค่า"
                          : autoSyncStatus.state === "offline"
                            ? autoSyncStatus.pendingCount > 0
                              ? `ออฟไลน์ · รอซิงค์ ${toThaiDigits(String(autoSyncStatus.pendingCount))}`
                              : "โหมดออฟไลน์"
                            : autoSyncStatus.pendingCount > 0
                              ? `รอซิงค์ (${toThaiDigits(String(autoSyncStatus.pendingCount))})`
                              : "ซิงค์อัตโนมัติพร้อม"}
                  </button>
                )}
                {updateInfo?.updateAvailable && (
                  <button
                    type="button"
                    disabled={Boolean(otaUpdating)}
                    onClick={() =>
                      updateInfo.canAutoUpdate
                        ? void handleOneClickOtaUpdate()
                        : setOfficerSettingsOpen(true)
                    }
                    title={
                      updateInfo.otaNotes
                        ? `อัปเดต 1 คลิกเป็น v${updateInfo.otaVersion || updateInfo.remoteVersion}: ${updateInfo.otaNotes}`
                        : `อัปเดตเป็นรุ่น v${updateInfo.otaVersion || updateInfo.remoteVersion}`
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {otaUpdating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {updateInfo.canAutoUpdate
                      ? `อัปเดต v${updateInfo.otaVersion || updateInfo.remoteVersion}`
                      : "มีอัปเดตใหม่"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOfficerSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <Settings className="h-3.5 w-3.5 text-[#b91c1c]" />
                  {officerConfig?.officerName || me.displayName}
                </button>
              </>
            ) : (
              <>
                {!ocrCaps.localPythonAvailable && !ocrCaps.iappApiConfigured && (
                  <button
                    type="button"
                    onClick={() => setShowKeyBox((v) => !v)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {customIappKey ? "เปลี่ยนคีย์สแกน" : "ใส่คีย์สแกน"}
                  </button>
                )}
                <span className="hidden rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 md:inline-block">
                  {me.displayName}
                </span>
              </>
            )}

            {/* Top-Right Prominent Light/Dark Mode Toggle */}
            <ThemeToggle showLabel />
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1440px] space-y-6">
            {/* Optional temporary iApp API Key drawer for Vercel when env not configured */}
            {showKeyBox && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <span className="font-semibold">
                  iApp OpenThai 2.2 API Key (ชั่วคราวในเบราว์เซอร์สำหรับอ่าน PDF สแกนบน Vercel):
                </span>
                <input
                  type="password"
                  aria-label="คีย์สแกนชั่วคราว"
                  value={customIappKey}
                  onChange={(e) => setCustomIappKey(e.target.value)}
                  placeholder="วาง iApp API Key ที่นี่..."
                  className="min-w-[240px] flex-1 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowKeyBox(false)}
                  className="rounded-full bg-amber-700 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  บันทึกชั่วคราว
                </button>
              </div>
            )}

            <section className="min-w-0 space-y-6">
              {!bundle ? (
                loadingCase ? (
                  <div className="exec-card flex min-h-[60vh] items-center justify-center p-8 text-center">
                    <div className="flex items-center gap-3 text-sm font-semibold text-slate-600">
                      <Loader2 className="h-5 w-5 animate-spin text-[#b91c1c]" />
                      <span>กำลังโหลดสำนวน...</span>
                    </div>
                  </div>
                ) : homeView === "guide" ? (
                  <ProgramGuideView
                    appVersion={appVersion}
                    onBackDashboard={() => setHomeView("dashboard")}
                    onOpenNewCase={openNewCaseModal}
                  />
                ) : homeView === "registry" ? (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          CASE REGISTRY · ทะเบียนสำนวนทั้งหมด ก.พ.ค.ตร.
                        </p>
                        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#09090b] sm:text-3xl">
                          ทะเบียนสำนวนคำวินิจฉัย
                        </h1>
                      </div>
                      <button
                        type="button"
                        onClick={() => setHomeView("dashboard")}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <LayoutDashboard className="h-3.5 w-3.5" />
                        กลับหน้าแดชบอร์ด
                      </button>
                    </div>

                    {renderMainCaseRegistryBlock("รายการสำนวนทั้งหมด")}
                  </div>
                ) : (
                  <div className="space-y-7">
                    {/* Executive Top Bar: Context Left + Floating Capsule Quick Views Right */}
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        GPC DECISION DRAFTER · แดชบอร์ดจัดทำฉบับร่างคำวินิจฉัย
                      </p>

                      <div
                        aria-label="มุมมองด่วนแดชบอร์ด"
                        className="exec-capsule flex flex-wrap items-center gap-1"
                      >
                        {(
                          [
                            { id: "all", label: "Dashboard" },
                            { id: "alerts", label: `รอตรวจเลข (${toThaiDigits(String(alertCasesCount))})` },
                            { id: "undrafted", label: `รอลงร่าง (${toThaiDigits(String(undraftedCasesCount))})` },
                            { id: "ready", label: `พร้อมโหลด Word (${toThaiDigits(String(readyCasesCount))})` },
                          ] as const
                        ).map((pill) => {
                          const active = registryFilter === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              onClick={() => setRegistryFilter(pill.id)}
                              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                                active
                                  ? "exec-red-pill"
                                  : "text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              {pill.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Hero Overview Row: Left Dashboard Title + Right 3D Fanned Insight Deck */}
                    <div className="grid grid-cols-1 gap-8 pt-1 lg:grid-cols-12 lg:items-center">
                      <div className="space-y-2.5 lg:col-span-5">
                        <h1 className="text-3xl font-bold tracking-tight text-[#09090b] sm:text-4xl">
                          Dashboard Overview
                        </h1>
                        <p className="text-sm font-semibold text-slate-700">
                          ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
                        </p>
                        <p className="text-xs leading-relaxed text-slate-500 sm:text-sm">
                          นำเข้าเอกสาร PDF ตามลำดับเวลา ๖ กล่อง · ตรวจคำผิดและตัวเลขห้ามผิด · สรุปความออฟไลน์ · พรีวิวแยกหน้า A4 พร้อมส่งออก Word ๑๘ pt
                        </p>
                      </div>

                      {/* 3D Fanned Insight Deck */}
                      <div className="relative flex items-center justify-start py-3 lg:col-span-7 lg:pl-6 lg:pr-6">
                        <div className="relative w-full max-w-[540px]">
                          <div
                            aria-hidden="true"
                            className="exec-insight-back pointer-events-none absolute inset-y-5 right-0 hidden w-[64%] translate-x-5 rotate-[11deg] rounded-[1.5rem] p-5 opacity-60 sm:block"
                          />
                          <div
                            aria-hidden="true"
                            className="exec-insight-back pointer-events-none absolute inset-y-3 right-5 hidden w-[68%] translate-x-3 rotate-[7deg] rounded-[1.5rem] p-5 opacity-85 sm:block"
                          >
                            <div className="flex justify-end text-slate-400">
                              <ChevronsRight className="h-4 w-4" />
                            </div>
                            <p className="mt-9 text-right text-sm font-medium text-slate-400">
                              ...ตรวจเลขห้ามผิด
                            </p>
                            <p className="mt-1 text-right text-sm font-medium text-slate-400">
                              ...ส่งออก Word
                            </p>
                          </div>
                          <div
                            aria-hidden="true"
                            className="exec-insight-back pointer-events-none absolute inset-y-1.5 right-12 hidden w-[72%] translate-x-1 rotate-[4deg] rounded-[1.5rem] p-5 sm:block"
                          >
                            <div className="flex justify-end text-[#dc2626]/70">
                              <ChevronsRight className="h-4 w-4" />
                            </div>
                            <p className="mt-8 text-right text-base font-medium text-slate-400">
                              ...สรุปความออฟไลน์
                            </p>
                            <p className="mt-1 text-right text-base font-medium text-slate-400">
                              ...พร้อมพิมพ์ A4
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (cases.length > 0) {
                                openCaseItem(cases[0]);
                              } else {
                                openNewCaseModal();
                              }
                            }}
                            className="exec-insight-front group/card relative z-10 block w-full rounded-[1.5rem] p-6 text-left transition-transform duration-300 sm:w-[76%] sm:-rotate-[2deg] sm:hover:rotate-0"
                          >
                            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                              <span className="inline-flex items-center gap-1.5">
                                <Zap className="h-3.5 w-3.5 text-[#dc2626]" aria-hidden="true" />
                                <span>Drafting Insights</span>
                              </span>
                              <ChevronsRight
                                className="h-4 w-4 text-[#dc2626] transition-transform duration-200 group-hover/card:translate-x-1"
                                aria-hidden="true"
                              />
                            </div>

                            <p className="mt-4 text-base font-normal leading-relaxed text-slate-700 sm:text-[19px] sm:leading-[1.45]">
                              เอกสารนำเข้าลงฉบับร่างแล้ว{" "}
                              <strong className="font-bold text-[#09090b]">
                                {toThaiDigits(String(totalDraftedAllCases))}/{toThaiDigits(String(totalDocsAllCases))} ไฟล์
                              </strong>{" "}
                              <span className="inline-block rounded-md bg-[#991b1b] px-2 py-0.5 text-xs font-bold text-white shadow-xs">
                                {toThaiDigits(String(draftCompletionPct))}%
                              </span>
                            </p>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 text-[11px] text-slate-500">
                              <span>
                                สำนวนทั้งหมด{" "}
                                <strong className="font-semibold text-[#09090b]">
                                  {toThaiDigits(String(cases.length))} สำนวน
                                </strong>{" "}
                                · รอตรวจเลข{" "}
                                <strong className="font-semibold text-[#09090b]">
                                  {toThaiDigits(String(totalPendingAlertsAllCases))} จุด
                                </strong>
                              </span>
                              <span>
                                {cases.length > 0 ? "คลิกเปิดสำนวนล่าสุด" : "คลิกเริ่มเปิดงานใหม่"}
                              </span>
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* 4-Column Executive KPI Bento Row */}
                    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                      <button
                        type="button"
                        onClick={() => setRegistryFilter("all")}
                        className="exec-card p-5 text-left transition hover:-translate-y-0.5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                          <span>สำนวนทั้งหมด</span>
                          <Files className="h-4 w-4 text-[#b91c1c]" />
                        </div>
                        <div className="mt-2.5 text-3xl font-bold tracking-tight text-[#09090b]">
                          {toThaiDigits(String(cases.length))}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          พร้อมส่งออก Word {toThaiDigits(String(readyCasesCount))} สำนวน
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRegistryFilter("undrafted")}
                        className="exec-card p-5 text-left transition hover:-translate-y-0.5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                          <span>เอกสาร PDF นำเข้า</span>
                          <FileText className="h-4 w-4 text-sky-600" />
                        </div>
                        <div className="mt-2.5 text-3xl font-bold tracking-tight text-[#09090b]">
                          {toThaiDigits(String(totalDocsAllCases))}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          ลงฉบับร่างแล้ว {toThaiDigits(String(totalDraftedAllCases))} ไฟล์ ({toThaiDigits(String(draftCompletionPct))}%)
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRegistryFilter("alerts")}
                        className="exec-card p-5 text-left transition hover:-translate-y-0.5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                          <span>ตัวเลขห้ามผิดรอตรวจ</span>
                          <AlertTriangle
                            className={`h-4 w-4 ${totalPendingAlertsAllCases > 0 ? "text-amber-500" : "text-emerald-600"}`}
                          />
                        </div>
                        <div className="mt-2.5 text-3xl font-bold tracking-tight text-[#09090b]">
                          {toThaiDigits(String(totalPendingAlertsAllCases))}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {totalPendingAlertsAllCases > 0
                            ? `พบใน ${toThaiDigits(String(alertCasesCount))} สำนวน (คลิกเพื่อกรอง)`
                            : "ไม่มีจุดแจ้งเตือนค้างตรวจ"}
                        </div>
                      </button>

                      <div className="exec-card p-5 text-left">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                          <span>สถานะระบบ &amp; ซิงค์</span>
                          <CloudUpload className="h-4 w-4 text-emerald-600" />
                        </div>
                        <div className="mt-2.5 text-3xl font-bold tracking-tight text-[#09090b]">
                          {toThaiDigits(String(syncedCasesCount))}
                          <span className="text-base font-semibold text-slate-500">
                            /{toThaiDigits(String(cases.length))}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-xs text-slate-500">
                          {ocrLabel} · {storageLabel}
                        </div>
                      </div>
                    </div>

                    {/* Full-Width Main Case Registry Block (Full Petitioner Names & Subjects!) */}
                    {renderMainCaseRegistryBlock("ทะเบียนสำนวนในความรับผิดชอบ")}

                    {/* Compact 3-Step Workflow Guide Row */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {[
                        {
                          no: "๑",
                          title: "นำเข้าเอกสาร PDF",
                          badge: "๖ กล่อง",
                          desc: "เลือกเฉพาะหน้า PDF ได้ อ่านด้วย OpenThai 2.2 OCR และตัดหัว-ท้ายเอกสารอัตโนมัติ",
                        },
                        {
                          no: "๒",
                          title: "ตรวจคำผิดและตัวเลข",
                          badge: "ออฟไลน์ ๑๐๐%",
                          desc: "เทียบภาพ PDF ต้นฉบับข้างข้อความ ตรวจตัวเลขห้ามผิดข้ามเอกสาร และสรุปความอัตโนมัติ",
                        },
                        {
                          no: "๓",
                          title: "ฉบับร่างและ Word",
                          badge: "A4 พร้อมพิมพ์",
                          desc: "พรีวิวแยกแผ่น A4 จริงพร้อมเลขหน้าไทย ๒, ๓... และส่งออกไฟล์ Word ๑๘ pt พร้อมตราครุฑ",
                        },
                      ].map((card) => (
                        <div key={card.no} className="exec-card p-5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-50 text-xs font-bold text-[#991b1b]">
                                {card.no}
                              </span>
                              <h3 className="text-sm font-bold text-[#09090b]">{card.title}</h3>
                            </div>
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                              {card.badge}
                            </span>
                          </div>
                          <p className="mt-2.5 text-xs leading-relaxed text-slate-500">
                            {card.desc}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                <>
                  {/* Active Case Executive Header + Floating Capsule Workflow Stepper */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-[#991b1b]">
                          {bundle.case.blackNumber
                            ? `เรื่องดำที่ ${bundle.case.blackNumber.startsWith("รท.") ? bundle.case.blackNumber : "รท." + bundle.case.blackNumber}`
                            : "ไม่ระบุเลขดำ"}
                        </span>
                        <span className="text-xs font-medium text-slate-500">
                          เอกสาร {toThaiDigits(String(bundle.case.documents.length))} · ร่าง{" "}
                          {toThaiDigits(String(bundle.case.draftBlocks.length))} ส่วน
                        </span>
                      </div>
                      <h1 className="mt-1 truncate text-xl font-bold tracking-tight text-[#09090b] sm:text-2xl">
                        {bundle.case.petitionerName}
                      </h1>
                      {bundle.case.subject && (
                        <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                          {bundle.case.subject}
                        </p>
                      )}
                    </div>

                    {/* Floating Capsule Workflow Stepper (matching pmspc-pol-gen-wichean Capsule Nav) */}
                    <nav
                      className="exec-capsule flex flex-wrap items-center gap-1"
                      aria-label="ขั้นตอนจัดทำฉบับร่าง"
                    >
                      {WORKFLOW_STEPS.map((step) => {
                        const isActive = activeTab === step.id;
                        return (
                          <button
                            key={step.id}
                            type="button"
                            aria-current={isActive ? "step" : undefined}
                            onClick={() => {
                              setActiveTab(step.id);
                              if (step.id === "review" && !activeDocId && bundle.case.documents.length) {
                                selectDocForReview(bundle.case.documents[0]);
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                              isActive
                                ? "exec-red-pill"
                                : "text-slate-600 hover:bg-slate-100 hover:text-[#09090b]"
                            }`}
                          >
                            <span>
                              {step.number}. {step.title}
                            </span>
                            {step.id === "review" && totalAlerts > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                  isActive
                                    ? "bg-white/20 text-white"
                                    : "bg-red-100 text-red-700"
                                }`}
                              >
                                {toThaiDigits(String(totalAlerts))}
                              </span>
                            )}
                            {step.id === "draft" && bundle.case.draftBlocks.length > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                  isActive
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {toThaiDigits(String(bundle.case.draftBlocks.length))}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </nav>
                  </div>

                  {/* Sleek Action & Status Pill Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                          totalAlerts > 0
                            ? "bg-red-50 text-red-800"
                            : "bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {totalAlerts > 0
                          ? `ตรวจเลข ${toThaiDigits(String(totalAlerts))} จุด`
                          : "ไม่มีคำเตือนตัวเลข"}
                      </span>
                      {bundle.case.syncedAt && (
                        <span className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                          {localOfficerMode
                            ? `ส่งขึ้นเว็บแล้ว · ${formatThaiShortDateTime(bundle.case.syncedAt)}`
                            : `รับจากนิติกร: ${bundle.case.syncedByOfficer || bundle.case.updatedBy}${bundle.case.syncedByKeyId ? ` (${bundle.case.syncedByKeyId})` : ""} · ${formatThaiShortDateTime(bundle.case.syncedAt)}`}
                        </span>
                      )}
                      {localOfficerMode &&
                        bundle.case.syncedLocalVersion !== undefined &&
                        bundle.case.version > bundle.case.syncedLocalVersion && (
                          <span className="whitespace-nowrap rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                            มีการแก้ไขใหม่ยังไม่ส่ง
                          </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => activeCaseId && void loadCaseBundle(activeCaseId)}
                        title="รีเฟรช"
                        aria-label="รีเฟรชสำนวน"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-[#09090b]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={openEditCaseModal}
                        className="rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        แก้ไขหัวเรื่อง
                      </button>
                      {localOfficerMode && (
                        <button
                          type="button"
                          disabled={syncingCase}
                          onClick={() => void handlePushToPortal()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {syncingCase ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CloudUpload className="h-3.5 w-3.5 text-[#b91c1c]" />
                          )}
                          {syncingCase ? "กำลังส่ง..." : "ส่งขึ้นเว็บท่านกรรมการ"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleExportDocx}
                        className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                      >
                        <Download className="h-3.5 w-3.5" />
                        ส่งออก Word
                      </button>
                    </div>
                  </div>

                  {/* Cross-Document Discrepancy Warning */}
                  {bundle.discrepancies.length > 0 && (
                    <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                      <div className="flex items-center gap-2 font-bold">
                        <AlertTriangle className="h-4 w-4 text-red-600" />
                        พบตัวเลขต่างกัน ๑ หลักข้ามเอกสาร ({toThaiDigits(String(bundle.discrepancies.length))} คู่)
                      </div>
                      <ul className="mt-1.5 list-disc pl-5 text-xs">
                        {bundle.discrepancies.map((d, i) => (
                          <li key={i}>{d.message}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Concise Guided Next-Step Bar */}
                  {(() => {
                    if (bundle.case.documents.length === 0) {
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200/80 bg-red-50/70 px-4 py-3">
                          <div className="text-sm text-[#7f1d1d]">
                            <strong>ถัดไป:</strong> อัปโหลดไฟล์ PDF &ldquo;๑. คำร้องทุกข์&rdquo;
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab("intake");
                              openSlotUpload("complaint");
                            }}
                            className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            อัปโหลดคำร้องทุกข์
                          </button>
                        </div>
                      );
                    }
                    if (firstAlertDoc) {
                      const slotShort = INTAKE_SLOT_CATALOG[firstAlertDoc.slotType]?.short || "เอกสาร";
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3">
                          <div className="text-sm text-amber-950">
                            <strong>ถัดไป:</strong> ตรวจตัวเลข {toThaiDigits(String(totalAlerts))} จุด ({slotShort})
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              selectDocForReview(firstAlertDoc);
                              setAuditSubTab("numbers");
                              setNumFilter("alerts");
                              setActiveTab("review");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-amber-700 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-amber-800"
                          >
                            ตรวจตัวเลข
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    }
                    if (firstUndraftedDoc) {
                      const slotShort = INTAKE_SLOT_CATALOG[firstUndraftedDoc.slotType]?.short || "เอกสาร";
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3">
                          <div className="text-sm text-emerald-950">
                            <strong>ถัดไป:</strong> นำ &ldquo;{slotShort}&rdquo; ต่อท้ายฉบับร่าง
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleAppendToDraft(firstUndraftedDoc.id, false)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-800"
                          >
                            นำลงร่าง
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    }
                    if (activeTab === "draft") return null;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3">
                        <div className="text-sm text-emerald-950">
                          <strong>พร้อมใช้งาน:</strong> ฉบับร่างครบตามเอกสารที่มีแล้ว
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab("draft")}
                          className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold"
                        >
                          ดูร่าง &amp; โหลด Word
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })()}

                  {/* TAB 1: 6-Slot Upload & Chronological List */}
                  {activeTab === "intake" && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {sortedSlotEntries.map((slot) => {
                          const documents = bundle.case.documents.filter((d) => d.slotType === slot.key);
                          const count = documents.length;
                          const drafted = documents.filter((d) => d.isInDraft).length;
                          const isSel = selectedSlot === slot.key;
                          const isDraggingHere = draggingSlot === slot.key;
                          return (
                            <button
                              type="button"
                              aria-expanded={isSel}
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
                                if (e.dataTransfer.files?.[0]) {
                                  void handleSelectUploadFile(e.dataTransfer.files[0]);
                                }
                              }}
                              className={`exec-card flex cursor-pointer flex-col justify-between gap-4 p-5 text-left transition-all duration-200 hover:-translate-y-0.5 ${
                                isDraggingHere
                                  ? "exec-slot-active ring-2 ring-[#b91c1c]/30"
                                  : isSel
                                    ? "exec-slot-active"
                                    : "hover:border-red-300"
                              }`}
                            >
                              <span>
                                <span className="flex items-start justify-between gap-2">
                                  <span className="text-sm font-bold text-[#09090b]">
                                    {slot.label}
                                  </span>
                                  <span
                                    className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                      count === 0
                                        ? "bg-slate-100 text-slate-600"
                                        : drafted === count
                                          ? "bg-emerald-50 text-emerald-700"
                                          : "bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {count > 0
                                      ? `ลงร่าง ${toThaiDigits(String(drafted))}/${toThaiDigits(String(count))}`
                                      : "ยังไม่นำเข้า"}
                                  </span>
                                </span>
                                <span className="mt-1.5 block text-xs leading-relaxed text-slate-500">
                                  {isDraggingHere ? "ปล่อยไฟล์เพื่ออัปโหลด" : slot.description}
                                </span>
                              </span>
                              <span className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-[#991b1b]">
                                <span className="inline-flex items-center gap-1.5">
                                  <Upload className="h-3.5 w-3.5" /> อัปโหลด PDF
                                </span>
                                <span className="font-medium text-slate-400">{slot.actor}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                  {/* Upload Form Panel */}
                  {selectedSlot && (
                    <form
                      ref={uploadFormRef}
                      onSubmit={handleUploadAndOcr}
                      className="space-y-4 rounded-2xl border-2 border-[#7b1120] bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="rounded-full bg-[#fbf2f3] px-2.5 py-0.5 text-xs font-bold text-[#7b1120]">
                            {INTAKE_SLOT_CATALOG[selectedSlot].actor}
                          </span>
                          <h3 className="mt-1 text-base font-bold text-stone-900">
                            {INTAKE_SLOT_CATALOG[selectedSlot].label}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSlot(null)}
                          className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-semibold text-stone-600"
                        >
                          ปิด
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="md:col-span-2">
                          <label className="relative flex cursor-pointer flex-col items-center justify-center rounded-xl focus-within:outline-2 focus-within:outline-[#7b1120] border-2 border-dashed border-[#7b1120]/50 bg-[#faf8f8] px-4 py-5 text-center hover:bg-[#fbf2f3]">
                            <Upload className="mb-1.5 h-6 w-6 text-[#7b1120]" />
                            <span className="text-sm font-semibold text-[#7b1120]">
                              {upFile
                                ? `${upFile.name} (${(upFile.size / 1024 / 1024).toFixed(2)} MB)`
                                : "คลิกเลือกหรือลากไฟล์ PDF / ภาพสแกนมาวาง"}
                            </span>
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp"
                              className="sr-only"
                              onChange={(e) => void handleSelectUploadFile(e.target.files?.[0] || null)}
                            />
                          </label>

                          {/* Selective PDF Page Range Picker */}
                          {upFile && (
                            <div className="mt-3 rounded-xl border border-stone-200 bg-[#faf8f8] p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-stone-800">
                                  เลือกหน้าที่ต้องการอ่าน
                                  {upInspectingPdf
                                    ? " (กำลังนับหน้า...)"
                                    : upPdfTotalPages
                                      ? ` (ไฟล์นี้มี ${toThaiDigits(String(upPdfTotalPages))} หน้า)`
                                      : ""}
                                </span>
                                {upPdfTotalPages && upPdfTotalPages > 1 && (
                                  <div className="flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setUpPageMode("all")}
                                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                        upPageMode === "all"
                                          ? "bg-[#7b1120] text-white"
                                          : "border border-stone-300 bg-white text-stone-700"
                                      }`}
                                    >
                                      ทุกหน้า (๑–{toThaiDigits(String(upPdfTotalPages))})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setUpPageMode("range")}
                                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                        upPageMode === "range"
                                          ? "bg-[#7b1120] text-white"
                                          : "border border-stone-300 bg-white text-stone-700"
                                      }`}
                                    >
                                      เลือกเฉพาะหน้า
                                    </button>
                                  </div>
                                )}
                              </div>

                              {upPageMode === "range" && upPdfTotalPages && upPdfTotalPages > 1 && (
                                <div className="mt-2.5 space-y-1.5">
                                  <input
                                    aria-label="ช่วงหน้า PDF ที่ต้องการอ่าน"
                                    value={upPageRangeText}
                                    onChange={(e) => setUpPageRangeText(e.target.value)}
                                    placeholder={
                                      upPdfTotalPages >= 6
                                        ? `ระบุเลขหน้า เช่น 1-3, ${Math.min(5, upPdfTotalPages)}-${upPdfTotalPages}`
                                        : `ระบุเลขหน้า เช่น 1-${Math.min(2, upPdfTotalPages)}, ${upPdfTotalPages}`
                                    }
                                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
                                  />
                                  {parsedPageChoice.error ? (
                                    <div className="text-xs font-semibold text-red-700">
                                      {parsedPageChoice.error}
                                    </div>
                                  ) : (
                                    <div className="text-xs text-stone-600">
                                      จะอ่านเฉพาะ{" "}
                                      <strong className="text-[#7b1120]">
                                        {toThaiDigits(String(parsedPageChoice.pages.length))} หน้า
                                      </strong>
                                      :{" "}
                                      {parsedPageChoice.pages
                                        .slice(0, 12)
                                        .map((p) => toThaiDigits(String(p)))
                                        .join(", ")}
                                      {parsedPageChoice.pages.length > 12 ? " ..." : ""}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {INTAKE_SLOT_CATALOG[selectedSlot].needsRespondent && (
                          <>
                            <div>
                              <label htmlFor="upRespIdx" className="mb-1 block text-xs font-bold text-slate-700">
                                คู่กรณีในการร้องทุกข์
                              </label>
                              <select id="upRespIdx"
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
                              <label htmlFor="upRespName" className="mb-1 block text-xs font-bold text-slate-700">
                                ชื่อตำแหน่งคู่กรณี
                              </label>
                              <input id="upRespName"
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
                              <label htmlFor="upRepName" className="mb-1 block text-xs font-bold text-slate-700">
                                โดย / ผู้จัดทำแทน (ถ้ามี)
                              </label>
                              <input id="upRepName"
                                value={upRepName}
                                onChange={(e) => setUpRepName(e.target.value)}
                                placeholder="เช่น ผู้บัญชาการสำนักงานกำลังพล"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                            </div>
                          )}

                        <div>
                          <label htmlFor="upRoundNo" className="mb-1 block text-xs font-bold text-slate-700">
                            ครั้งที่ (รอบเอกสาร)
                          </label>
                          <input id="upRoundNo"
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
                            <label htmlFor="upVerbStyle" className="mb-1 block text-xs font-bold text-slate-700">
                              ถ้อยคำขึ้นต้นในคำวินิจฉัย
                            </label>
                            <select id="upVerbStyle"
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
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-600 hover:text-[#7b1120]"
                        >
                          {showUploadAdvanced ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                          ตั้งค่าเพิ่มเติม
                        </button>

                        {showUploadAdvanced && (
                          <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3.5">
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div>
                                <label htmlFor="upDocDate" className="mb-1 block text-xs font-bold text-slate-700">
                                  ลงวันที่หนังสือ (เว้นว่างให้ OCR ดึงอัตโนมัติ)
                                </label>
                                <input id="upDocDate"
                                  value={upDocDate}
                                  onChange={(e) => setUpDocDate(e.target.value)}
                                  placeholder="เช่น ๔ มีนาคม ๒๕๖๙"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                                />
                              </div>
                              <div>
                                <label htmlFor="upDocNo" className="mb-1 block text-xs font-bold text-slate-700">
                                  เลขที่หนังสือ (ถ้ามี)
                                </label>
                                <input id="upDocNo"
                                  value={upDocNo}
                                  onChange={(e) => setUpDocNo(e.target.value)}
                                  placeholder="เช่น ๐๐๐๙.๒๓๑/๑๒๓๔"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {uploadProgress && (
                        <div className="rounded-xl bg-slate-100 p-3">
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="h-4 w-4 animate-spin text-[#7b1120]" />
                              {uploadProgress.text}
                            </span>
                            <span>
                              {toThaiDigits(String(uploadProgress.done))}/
                              {toThaiDigits(String(uploadProgress.total))}
                            </span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200">
                            <div
                              className="h-full bg-[#7b1120] transition-all"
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
                          className="inline-flex items-center gap-2 rounded-xl bg-[#7b1120] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#5e0c17] disabled:opacity-50"
                        >
                          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                          อัปโหลดและอ่าน OCR
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Chronological Document Timeline (Drag-and-Drop Reorder Synced to Draft & Word) */}
                  <div className="rounded-2xl border border-stone-200 bg-white shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-5 py-3">
                      <h3 className="text-sm font-bold text-[#7b1120]">
                        รายการเอกสารในสำนวน
                      </h3>
                      <span className="text-[11.5px] font-medium text-slate-500">
                        {bundle.case.documents.length > 1
                          ? "ลากย้ายหรือกดลูกศรขึ้น–ลง เพื่อจัดลำดับใหม่ (อัปเดตลำดับฉบับร่างและ Word อัตโนมัติ)"
                          : "เมื่อมีเอกสาร ๒ ฉบับขึ้นไป สามารถลากย้ายจัดลำดับใหม่เพื่อจัดเรียง Word อัตโนมัติได้"}
                      </span>
                    </div>
                    <div className="space-y-2.5 p-4">
                      {bundle.case.documents.length === 0 ? (
                        <div className="py-6 text-center text-xs text-stone-500">
                          ยังไม่มีเอกสาร — เลือกกล่องด้านบนเพื่ออัปโหลด PDF
                        </div>
                      ) : (
                        bundle.case.documents.map((d, idx) => {
                          const slot = INTAKE_SLOT_CATALOG[d.slotType];
                          const alertCnt = d.numericAudits.filter(
                            (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
                          ).length;
                          const verCnt = d.numericAudits.filter((a) => a.verified).length;
                          const canReorder = bundle.case.documents.length > 1 && !reorderingDocs;
                          const isDraggingThis = draggingDocId === d.id;
                          const isDragTarget = dragOverDocId === d.id && draggingDocId !== d.id;
                          return (
                            <div
                              key={d.id}
                              draggable={canReorder}
                              onDragStart={(e) => {
                                if (!canReorder) return;
                                setDraggingDocId(d.id);
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", d.id);
                              }}
                              onDragOver={(e) => {
                                if (!draggingDocId || draggingDocId === d.id) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverDocId !== d.id) setDragOverDocId(d.id);
                              }}
                              onDragLeave={() => {
                                if (dragOverDocId === d.id) setDragOverDocId(null);
                              }}
                              onDrop={(e) => {
                                if (!draggingDocId) return;
                                e.preventDefault();
                                void handleDropDocumentOn(d.id);
                              }}
                              onDragEnd={() => {
                                setDraggingDocId(null);
                                setDragOverDocId(null);
                              }}
                              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition ${
                                isDragTarget
                                  ? "border-dashed border-[#b91c1c] bg-red-50/70 ring-2 ring-red-200"
                                  : isDraggingThis
                                    ? "border-slate-300 bg-slate-100 opacity-60"
                                    : "border-slate-200 bg-slate-50"
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                {bundle.case.documents.length > 1 && (
                                  <div className="mt-0.5 flex shrink-0 items-center gap-1">
                                    <span
                                      title="ลากเพื่อย้ายลำดับเอกสาร"
                                      className="cursor-grab rounded p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 active:cursor-grabbing"
                                    >
                                      <GripVertical className="h-4 w-4" />
                                    </span>
                                    <div className="flex flex-col gap-0.5">
                                      <button
                                        type="button"
                                        disabled={idx === 0 || reorderingDocs}
                                        onClick={() => void handleMoveDocument(idx, -1)}
                                        aria-label={`ย้าย ${slot?.short || d.slotType} ขึ้นด้านบน`}
                                        title="ย้ายขึ้น"
                                        className="rounded border border-slate-200 bg-white p-0.5 text-slate-600 transition hover:bg-slate-100 disabled:opacity-35"
                                      >
                                        <ChevronUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === bundle.case.documents.length - 1 || reorderingDocs}
                                        onClick={() => void handleMoveDocument(idx, 1)}
                                        aria-label={`ย้าย ${slot?.short || d.slotType} ลงด้านล่าง`}
                                        title="ย้ายลง"
                                        className="rounded border border-slate-200 bg-white p-0.5 text-slate-600 transition hover:bg-slate-100 disabled:opacity-35"
                                      >
                                        <ChevronDown className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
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
                                  <div className="mt-1 text-xs text-slate-600">
                                    ไฟล์: <strong>{d.originalFilename}</strong> ({toThaiDigits(String(d.pageCount))} หน้า)
                                    {d.respondentName ? ` · คู่กรณีที่ ${toThaiDigits(String(d.respondentIndex))}: ${d.respondentName}` : ""}
                                    {d.docDateText ? ` · ลงวันที่ ${toThaiDigits(d.docDateText)}` : ""} ·{" "}
                                    {d.ocrEngine} (
                                    {d.confidenceUnknown || d.avgConfidence === null
                                      ? "ไม่ทราบคะแนนความมั่นใจ"
                                      : `${(d.avgConfidence * 100).toFixed(1)}%`}
                                    )
                                    {Boolean(d.droppedCount && d.droppedCount > 0) && (
                                      <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                                        อ่านตก {toThaiDigits(String(d.droppedCount))} บรรทัด
                                      </span>
                                    )}
                                    {Boolean(d.blankPageCount && d.blankPageCount > 0) && (
                                      <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 font-bold text-red-800">
                                        หน้าว่าง {toThaiDigits(String(d.blankPageCount))} หน้า
                                      </span>
                                    )}
                                  </div>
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
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-600">เอกสาร:</span>
                          <select aria-label="เลือกเอกสารสำหรับตรวจทาน"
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
                            className="rounded-lg bg-[#7b1120] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#5e0c17]"
                          >
                            บันทึก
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

                      {/* Deep Thai Character & Orthography Analysis Summary (Before Preview) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#7b1120]/20 bg-[#fbf5f6] px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#7b1120]">ผลวิเคราะห์อักขระก่อนพรีวิว:</span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-stone-700 border border-stone-200">
                            อักขระ {toThaiDigits(String(liveProofread.summary.charCount))}
                          </span>
                          <button
                            type="button"
                            onClick={() => setAuditSubTab("spelling")}
                            className={`rounded-full px-2.5 py-0.5 font-bold ${
                              liveProofread.summary.orthography + liveProofread.summary.sara_am + liveProofread.summary.ocr_noise > 0
                                ? "bg-red-100 text-red-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            สระ-วรรณยุกต์/อักขระเพี้ยน{" "}
                            {toThaiDigits(
                              String(
                                liveProofread.summary.orthography +
                                  liveProofread.summary.sara_am +
                                  liveProofread.summary.ocr_noise,
                              ),
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuditSubTab("spelling")}
                            className={`rounded-full px-2.5 py-0.5 font-bold ${
                              liveProofread.summary.typo + liveProofread.summary.duplicate > 0
                                ? "bg-amber-100 text-amber-900"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            คำสะกดผิด/ซ้ำ{" "}
                            {toThaiDigits(
                              String(liveProofread.summary.typo + liveProofread.summary.duplicate),
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuditSubTab("spelling")}
                            className={`rounded-full px-2.5 py-0.5 font-bold ${
                              liveProofread.summary.judicial_tone > 0
                                ? "bg-rose-100 text-rose-900"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            ถ้อยคำไม่เป็นกลางทางศาล{" "}
                            {toThaiDigits(String(liveProofread.summary.judicial_tone))}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuditSubTab("spelling")}
                            className={`rounded-full px-2.5 py-0.5 font-bold ${
                              liveProofread.summary.digits > 0
                                ? "bg-amber-100 text-amber-900"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            เลขอารบิกปน {toThaiDigits(String(liveProofread.summary.digits))}
                          </button>
                        </div>
                        <span className="text-[11px] font-medium text-stone-600">
                          ตรวจทานให้ถูกต้องแล้วกด &ldquo;นำเข้าต่อท้ายฉบับร่าง →&rdquo; เพื่อพรีวิว
                        </span>
                      </div>

                      {/* Quick Metadata Bar */}
                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-6">
                        <div className="col-span-2 md:col-span-1">
                          <label htmlFor="revSlot" className="text-[11px] font-bold text-slate-500">กล่องเอกสาร</label>
                          <select id="revSlot"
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
                          <label htmlFor="revRespName" className="text-[11px] font-bold text-slate-500">คู่กรณี</label>
                          <input id="revRespName"
                            value={revRespName}
                            onChange={(e) => setRevRespName(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label htmlFor="revRepName" className="text-[11px] font-bold text-slate-500">โดย (ผู้รับมอบ)</label>
                          <input id="revRepName"
                            value={revRepName}
                            onChange={(e) => setRevRepName(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label htmlFor="revRoundNo" className="text-[11px] font-bold text-slate-500">ครั้งที่</label>
                          <input id="revRoundNo"
                            type="number"
                            min={1}
                            value={revRoundNo}
                            onChange={(e) => setRevRoundNo(Number(e.target.value) || 1)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label htmlFor="revDocDate" className="text-[11px] font-bold text-slate-500">ลงวันที่หนังสือ</label>
                          <input id="revDocDate"
                            value={revDocDate}
                            onChange={(e) => setRevDocDate(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label htmlFor="revDocNo" className="text-[11px] font-bold text-slate-500">เลขที่หนังสือ</label>
                          <input id="revDocNo"
                            value={revDocNo}
                            onChange={(e) => setRevDocNo(e.target.value)}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                          />
                        </div>
                      </div>

                      {/* 3-Column Auditor */}
                      <div className="review-panes grid grid-cols-1 gap-3 2xl:grid-cols-[1.05fr_1.15fr_0.9fr] xl:grid-cols-2">
                        {/* Left: Scanned PDF Page Preview */}
                        <div className="flex h-[70vh] min-h-[480px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-200 bg-slate-50 px-3 py-2">
                            <span className="text-xs font-bold text-slate-800">ภาพหน้า PDF ต้นฉบับ</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="หน้า PDF ก่อนหน้า"
                                onClick={() =>
                                  setCurrentPageNo(availablePageNos[Math.max(0, currentPageIdx - 1)])
                                }
                                disabled={currentPageIdx <= 0}
                                className="rounded border border-stone-300 bg-white p-1 text-stone-700 disabled:opacity-40"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                              </button>
                              <span className="px-1.5 text-xs font-semibold">
                                หน้า {toThaiDigits(String(currentPageNo))} ({toThaiDigits(String(currentPageIdx + 1))}/
                                {toThaiDigits(String(availablePageNos.length))})
                              </span>
                              <button
                                type="button"
                                aria-label="หน้า PDF ถัดไป"
                                onClick={() =>
                                  setCurrentPageNo(
                                    availablePageNos[
                                      Math.min(availablePageNos.length - 1, currentPageIdx + 1)
                                    ],
                                  )
                                }
                                disabled={currentPageIdx >= availablePageNos.length - 1}
                                className="rounded border border-stone-300 bg-white p-1 text-stone-700 disabled:opacity-40"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="ย่อภาพ PDF"
                                onClick={() => setZoomPct((z) => Math.max(60, z - 20))}
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700"
                              >
                                <ZoomOut className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="ขยายภาพ PDF"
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
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                            <span className="text-xs font-bold text-slate-800">
                              ข้อความที่จะนำเข้าฉบับร่างคำวินิจฉัย
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!editorText.trim()}
                                onClick={() =>
                                  setCondenseTarget({
                                    kind: "review",
                                    slotType: revSlot,
                                    respondentName: revRespName,
                                    text: editorText,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-[#7b1120]/30 bg-[#fbf2f3] px-2.5 py-0.5 text-[11px] font-bold text-[#7b1120] hover:bg-[#f6e3e6] disabled:opacity-40"
                              >
                                <Sparkles className="h-3 w-3" />
                                สรุปความอัตโนมัติ (ออฟไลน์)
                              </button>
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
                          </div>
                          {autoFixNotice && (
                            <div className="border-b border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                              {autoFixNotice}
                            </div>
                          )}
                          <textarea aria-label="ข้อความเอกสารที่ตรวจทาน"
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
                                  ? "border-[#7b1120] bg-white text-[#7b1120]"
                                  : "border-transparent text-stone-500"
                              }`}
                            >
                              ตัวเลขห้ามผิด ({toThaiDigits(String(activeDoc.numericAudits.length))})
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuditSubTab("spelling")}
                              className={`border-b-2 py-2.5 text-xs font-bold ${
                                auditSubTab === "spelling"
                                  ? "border-[#7b1120] bg-white text-[#7b1120]"
                                  : "border-transparent text-stone-500"
                              }`}
                            >
                              ตรวจอักขระ-คำผิด ({toThaiDigits(String(liveProofread.issues.length))})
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
                                        ? "bg-[#7b1120] text-white"
                                        : "border border-stone-300 bg-white text-stone-700"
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
                                  liveProofread.issues.map((it, i) => {
                                    const typeLabel: Record<string, string> = {
                                      orthography: "อักขระ/สระ-วรรณยุกต์",
                                      ocr_noise: "อักขระปน OCR",
                                      typo: "คำสะกดผิด",
                                      judicial_tone: "ถ้อยคำทางศาล/ความเป็นกลาง",
                                      sara_am: "สระอำแยกส่วน",
                                      duplicate: "คำซ้ำ",
                                      digits: "เลขอารบิก",
                                    };
                                    return (
                                    <div
                                      key={i}
                                      className={`rounded-lg border border-l-4 p-2.5 text-xs ${
                                        it.severity === "critical"
                                          ? "border-red-200 border-l-red-600 bg-red-50/70"
                                          : "border-amber-200 border-l-amber-500 bg-amber-50/60"
                                      }`}
                                    >
                                      <div className="mb-1 flex items-center justify-between gap-2">
                                        <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-stone-700 border border-stone-200">
                                          {typeLabel[it.type] || it.type}
                                        </span>
                                      </div>
                                      <div className="font-bold text-slate-900">
                                        {it.found} →{" "}
                                        <span className="text-emerald-700">{it.suggestion}</span>
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-600">{it.reason}</div>
                                      <div className="mt-0.5 text-[11px] text-slate-500">
                                        &ldquo;...{it.context}...&rdquo;
                                      </div>
                                    </div>
                                    );
                                  })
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
                  <div className="exec-card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <h3 className="text-sm font-bold text-[#09090b]">
                      ฉบับร่างคำวินิจฉัย
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftWideEditor((v) => !v)}
                        className="rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        {draftWideEditor ? "แสดงพรีวิว A4 คู่กัน" : "ขยายกล่องแก้ไขเต็มจอ"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowProcPanel((v) => !v)}
                        className="rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        + ข้อความกระบวนพิจารณา
                      </button>
                      <button
                        type="button"
                        onClick={handleExportDocx}
                        className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                      >
                        <FileText className="h-4 w-4" />
                        ดาวน์โหลด Word (.docx)
                      </button>
                    </div>
                  </div>

                  {showProcPanel && (
                    <div className="space-y-2.5 rounded-xl border border-[#7b1120]/25 bg-white p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#7b1120]">
                          ข้อความกระบวนพิจารณามาตรฐาน
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowProcPanel(false)}
                          className="text-xs font-semibold text-stone-500 hover:text-stone-800"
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
                            className="rounded-full border border-stone-300 bg-stone-50 px-3 py-1 text-left text-[11px] font-semibold text-stone-700 hover:border-[#7b1120] hover:bg-[#fbf2f3]"
                          >
                            {tpl}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input aria-label="ข้อความกระบวนพิจารณา"
                          value={procInputText}
                          onChange={(e) => setProcInputText(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900"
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
                              "เพิ่มข้อความต่อท้ายร่างแล้ว",
                            );
                            setShowProcPanel(false);
                          }}
                          className="rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17]"
                        >
                          เพิ่มต่อท้ายร่าง
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    className={`grid grid-cols-1 gap-4 ${
                      draftWideEditor ? "" : "xl:grid-cols-[1.35fr_1fr]"
                    }`}
                  >
                    {/* Left: Ordered Editable Blocks */}
                    <div className="flex min-h-[78vh] max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                        <strong className="text-xs text-slate-800">ลำดับบล็อกเนื้อหาในฉบับร่าง</strong>
                        <span className="text-[11px] text-slate-500">แก้ไขแล้วล็อกอัตโนมัติ</span>
                      </div>
                      <div className="flex-1 space-y-4 overflow-y-auto p-4">
                        {bundle.case.draftBlocks.length === 0 ? (
                          <div className="py-10 text-center text-xs text-slate-500">
                            ยังไม่มีเนื้อหาในฉบับร่าง — อัปโหลด PDF ในแท็บ ๑ แล้วกด &ldquo;นำเข้าต่อท้ายร่าง&rdquo;
                          </div>
                        ) : (
                          bundle.case.draftBlocks.map((b, idx) => {
                            const isDirtyBlock = dirtyBlockIds.includes(b.id);
                            return (
                            <div
                              key={b.id}
                              className={`rounded-xl border p-3 ${
                                b.pendingConfirmation
                                  ? "border-amber-300 bg-amber-50/70"
                                  : "border-slate-200 bg-slate-50"
                              }`}
                            >
                              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#7b1120]">
                                  ส่วนที่ {toThaiDigits(String(idx + 1))} · {b.title}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {isDirtyBlock && (
                                    <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                      ยังไม่บันทึก
                                    </span>
                                  )}
                                  {b.pendingConfirmation ? (
                                    <span className="whitespace-nowrap rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                                      ข้อเสนอรอยืนยัน (ยังไม่ออกใน Word)
                                    </span>
                                  ) : (
                                    <span
                                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                        b.isLocked
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-slate-200 text-slate-700"
                                      }`}
                                    >
                                      {b.isLocked ? "🔒 แก้ไขแล้ว (ไม่ถูกทับ)" : "จาก OCR"}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <textarea aria-label="เนื้อหาบล็อกฉบับร่าง"
                                value={blockDrafts[b.id] ?? b.content}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setBlockDrafts((prev) => ({ ...prev, [b.id]: val }));
                                  if (val !== b.content) {
                                    dirtyBlockIdsRef.current.add(b.id);
                                  } else {
                                    dirtyBlockIdsRef.current.delete(b.id);
                                  }
                                  setDirtyBlockIds(Array.from(dirtyBlockIdsRef.current));
                                }}
                                style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
                                className={`w-full resize-y rounded-lg border border-slate-300 bg-white p-4 text-[21px] leading-[1.6] text-slate-900 focus:border-[#7b1120] focus:outline-none focus:ring-2 focus:ring-[#7b1120]/15 ${
                                  draftWideEditor || bundle.case.draftBlocks.length === 1
                                    ? "min-h-[540px] h-[62vh]"
                                    : "min-h-[540px] h-[44vh]"
                                }`}
                              />
                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-1">
                                  <button
                                    type="button"
                                aria-label="เลื่อนบล็อกขึ้น"
                                    disabled={idx === 0}
                                    onClick={() => void handleMoveBlock(idx, -1)}
                                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 disabled:opacity-40"
                                  >
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                aria-label="เลื่อนบล็อกลง"
                                    disabled={idx === bundle.case.draftBlocks.length - 1}
                                    onClick={() => void handleMoveBlock(idx, 1)}
                                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 disabled:opacity-40"
                                  >
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  </button>
                                  {b.isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (
                                          confirm(
                                            "ยืนยันปลดล็อกบล็อกนี้? (หลังปลดล็อกแล้วจะสามารถอัปเดตข้อความใหม่จากเอกสารมาแทนที่ได้)",
                                          )
                                        ) {
                                          void patchCase(
                                            { action: "unlock_block", blockId: b.id },
                                            "ปลดล็อกบล็อกเรียบร้อยแล้ว",
                                          );
                                        }
                                      }}
                                      className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                                    >
                                      ปลดล็อก
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!(blockDrafts[b.id] ?? b.content).trim()}
                                    onClick={() => {
                                      const linkedDoc = bundle.case.documents.find((d) => d.id === b.documentId);
                                      setCondenseTarget({
                                        kind: "block",
                                        blockId: b.id,
                                        slotType: linkedDoc?.slotType || "complaint",
                                        respondentName: linkedDoc?.respondentName,
                                        text: blockDrafts[b.id] ?? b.content,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-[#7b1120]/30 bg-[#fbf2f3] px-2 py-0.5 text-[11px] font-bold text-[#7b1120] hover:bg-[#f6e3e6] disabled:opacity-40"
                                  >
                                    <Sparkles className="h-3 w-3" />
                                    สรุปความ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirm("ยืนยันลบบล็อกนี้ออกจากฉบับร่าง?")) {
                                        void patchCase(
                                          { action: "delete_block", blockId: b.id },
                                          "ลบบล็อกแล้ว",
                                          { clearDirtyBlockId: b.id },
                                        );
                                      }
                                    }}
                                    className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-700"
                                  >
                                    ลบ
                                  </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {b.pendingConfirmation && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void patchCase(
                                          {
                                            action: "confirm_block",
                                            blockId: b.id,
                                            content: blockDrafts[b.id] ?? b.content,
                                          },
                                          "ยืนยันข้อความกระบวนพิจารณาแล้ว (จะรวมในไฟล์ Word)",
                                          { clearDirtyBlockId: b.id },
                                        )
                                      }
                                      className="rounded-lg bg-emerald-700 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-800"
                                    >
                                      ยืนยันข้อเท็จจริง (รวมใน Word)
                                    </button>
                                  )}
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
                                        { clearDirtyBlockId: b.id },
                                      )
                                    }
                                    className="rounded-lg bg-[#7b1120] px-3 py-1 text-xs font-bold text-white hover:bg-[#5e0c17]"
                                  >
                                    บันทึก
                                  </button>
                                </div>
                              </div>
                            </div>
                            );
                          })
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
                    {!draftWideEditor && <DraftA4Preview preview={bundle.preview} />}
                  </div>
                </div>
              )}
            </>
          )}
            </section>
          </div>
        </main>

        {/* Mobile Bottom Patron Strip (Desktop shows compact card inside Left Sidebar footer) */}
        <footer className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
          <div className="mx-auto flex max-w-md items-center justify-center gap-2.5">
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white shadow-xs">
              <img
                src="/wichian-portrait.png"
                alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <div className="text-left leading-snug">
              <div className="text-xs font-bold text-[#09090b]">พล.ต.อ.วิเชียร พจน์โพธิ์ศรี</div>
              <div className="text-[11px] font-semibold text-slate-700">
                กรรมการ ก.พ.ค.ตร. · ผู้สนับสนุนและที่ปรึกษาการพัฒนาโปรแกรม
              </div>
            </div>
          </div>
        </footer>
      </div>

      {/* Create / Edit Case Modal */}
      {modalOpen && (
        <CaseMetaModal
          editingExisting={editingExisting}
          showMoreCaseFields={showMoreCaseFields}
          onToggleMoreFields={() => setShowMoreCaseFields((v) => !v)}
          petitionerName={cfPetitionerName}
          onPetitionerNameChange={setCfPetitionerName}
          petitionerPos={cfPetitionerPos}
          onPetitionerPosChange={setCfPetitionerPos}
          blackNo={cfBlackNo}
          onBlackNoChange={setCfBlackNo}
          redNo={cfRedNo}
          onRedNoChange={setCfRedNo}
          month={cfMonth}
          onMonthChange={setCfMonth}
          year={cfYear}
          onYearChange={setCfYear}
          subject={cfSubject}
          onSubjectChange={setCfSubject}
          respondents={cfRespondents}
          onRespondentsChange={setCfRespondents}
          meetingNo={cfMeetingNo}
          onMeetingNoChange={setCfMeetingNo}
          meetingDate={cfMeetingDate}
          onMeetingDateChange={setCfMeetingDate}
          onClose={() => setModalOpen(false)}
          onSubmit={handleSaveCaseModal}
          onDelete={() => void handleDeleteCase()}
        />
      )}

      {/* Local Officer PC Settings & Auto-Update Modal */}
      {officerSettingsOpen && localOfficerMode && (
        <OfficerSettingsModal
          initialConfig={officerConfig}
          appVersion={appVersion}
          initialUpdateInfo={updateInfo}
          onSaved={(next) => {
            setOfficerConfig(next);
            setMe((prev) => (prev ? { ...prev, displayName: next.officerName } : prev));
          }}
          onUpdateInfo={setUpdateInfo}
          onOtaStarted={beginOtaPolling}
          onClose={() => setOfficerSettingsOpen(false)}
          onNotify={notify}
        />
      )}

      {/* Offline Legal Condenser Preview Modal (All 6 Document Slots) */}
      {condenseTarget && (
        <CondensePreviewModal
          sourceText={condenseTarget.text}
          slotType={condenseTarget.slotType}
          respondentName={condenseTarget.respondentName}
          onClose={() => setCondenseTarget(null)}
          onApply={(condensed) => {
            if (condenseTarget.kind === "review") {
              setEditorText(condensed);
              setAutoFixNotice(
                "นำข้อความสรุปความมาวางในช่องแก้ไขแล้ว (กด 'บันทึก' หรือ 'นำเข้าต่อท้ายฉบับร่าง' เพื่อใช้งาน · กด 'ดึงต้นฉบับ OCR เต็ม' คืนได้ตลอดเวลา)",
              );
              notify("สรุปความเรียบร้อยแล้ว (ตรวจทานก่อนกดบันทึกหรือนำลงร่าง)", "success");
            } else {
              const bid = condenseTarget.blockId;
              setBlockDrafts((prev) => ({ ...prev, [bid]: condensed }));
              dirtyBlockIdsRef.current.add(bid);
              setDirtyBlockIds(Array.from(dirtyBlockIdsRef.current));
              notify("นำข้อความสรุปความมาวางในบล็อกแล้ว กด 'บันทึก' เพื่อยืนยัน", "success");
            }
            setCondenseTarget(null);
          }}
        />
      )}

      {/* Mistake-Proofing Safety Guard Modal (Unverified Numbers / Cross-Doc Discrepancies) */}
      {safetyGuard && (
        <SafetyGuardModal
          guard={safetyGuard}
          onClose={() => setSafetyGuard(null)}
          onProceedAnyway={() => {
            const guard = safetyGuard;
            setSafetyGuard(null);
            if (guard.kind === "export") {
              void executeExportDocx(guard.alertCount);
            } else if (guard.docId) {
              void executeAppendToDraft(guard.docId, Boolean(guard.replaceExisting), true);
            }
          }}
          onReviewNumbers={() => {
            const target = bundle?.case.documents.find((d) => d.id === safetyGuard.targetDocId);
            setSafetyGuard(null);
            if (target) {
              selectDocForReview(target);
              setAuditSubTab("numbers");
              setNumFilter("alerts");
              setActiveTab("review");
            }
          }}
        />
      )}

      {/* 1-Click OTA Update Progress Overlay */}
      {otaUpdating && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="กำลังอัปเดตโปรแกรมอัตโนมัติ"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              กำลังอัปเดตโปรแกรมเป็นรุ่น v{otaUpdating.targetVersion}
            </h3>
            <p className="mt-2 text-xs font-medium text-slate-600">{otaUpdating.stage}</p>
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[11px] font-medium text-emerald-900">
              กรุณาอย่าปิดเครื่อง — สำนวนคดีทั้งหมดและรหัสสิทธิ์ถูกสำรองไว้อัตโนมัติ หน้าจอจะรีโหลดเข้าสู่รุ่นใหม่เองเมื่อเสร็จ
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastMsg && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-xl ${
            toastMsg.kind === "success"
              ? "bg-emerald-700"
              : toastMsg.kind === "error"
                ? "bg-red-700"
                : "bg-[#991b1b]"
          }`}
        >
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
