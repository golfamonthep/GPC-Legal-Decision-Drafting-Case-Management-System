"use client";

import { isCleanThaiTextLayer, normalizeThaiText } from "@/lib/drafter/proofreader";
import type { IntakeCase, IntakePageRecord, OcrLineEntry } from "@/lib/drafter/types";

export interface ProcessedClientDocument {
  pages: IntakePageRecord[];
  pagePreviews: Record<number, string>;
  rawText: string;
  avgConfidence: number | null;
  confidenceUnknown: boolean;
  droppedCount: number;
  blankPageCount: number;
  ocrEngine: string;
  pageCount: number;
}

export interface ClientOcrOptions {
  forceOcr: boolean;
  dewarp: boolean;
  iappApiKey?: string;
  useCloudApi?: boolean;
  selectedPages?: number[];
}

export async function inspectPdfPageCount(file: File): Promise<number> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith(".pdf") && file.type !== "application/pdf") return 1;
  const buffer = await file.arrayBuffer();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    useSystemFonts: true,
  });
  const pdfDoc = await loadingTask.promise;
  try {
    return pdfDoc.numPages;
  } finally {
    void pdfDoc.destroy();
  }
}

// ---------- Lightweight IndexedDB Store for PDF Page Preview Images & Offline Cases ----------

const IDB_NAME = "gpc_decision_intake_previews";
const IDB_STORE = "doc_pages";
const IDB_CASES_STORE = "cases_v1";

function openPreviewDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_CASES_STORE)) {
        db.createObjectStore(IDB_CASES_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

export async function listBrowserCases(): Promise<IntakeCase[]> {
  try {
    const db = await openPreviewDb();
    const res = await new Promise<IntakeCase[]>((resolve, reject) => {
      const tx = db.transaction(IDB_CASES_STORE, "readonly");
      const req = tx.objectStore(IDB_CASES_STORE).getAll();
      req.onsuccess = () => resolve((req.result as IntakeCase[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return [];
  }
}

export async function getBrowserCase(id: string): Promise<IntakeCase | null> {
  try {
    const db = await openPreviewDb();
    const res = await new Promise<IntakeCase | null>((resolve, reject) => {
      const tx = db.transaction(IDB_CASES_STORE, "readonly");
      const req = tx.objectStore(IDB_CASES_STORE).get(id);
      req.onsuccess = () => resolve((req.result as IntakeCase) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function saveBrowserCase(caseData: IntakeCase): Promise<IntakeCase> {
  const stamped: IntakeCase = { ...caseData, updatedAt: new Date().toISOString() };
  const db = await openPreviewDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_CASES_STORE, "readwrite");
    tx.objectStore(IDB_CASES_STORE).put(stamped);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return stamped;
}

export async function deleteBrowserCase(id: string): Promise<boolean> {
  try {
    const db = await openPreviewDb();
    const ok = await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDB_CASES_STORE, "readwrite");
      tx.objectStore(IDB_CASES_STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    db.close();
    return ok;
  } catch {
    return false;
  }
}

export async function savePagePreviews(
  docId: string,
  previews: Record<number, string>,
): Promise<void> {
  try {
    const db = await openPreviewDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(previews, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal: preview cache is best-effort
  }
}

export async function loadPagePreviews(docId: string): Promise<Record<number, string>> {
  try {
    const db = await openPreviewDb();
    const res = await new Promise<Record<number, string>>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(docId);
      req.onsuccess = () => resolve((req.result as Record<number, string>) || {});
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return {};
  }
}

export async function deletePagePreviews(docId: string): Promise<boolean> {
  try {
    const db = await openPreviewDb();
    const ok = await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(docId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    db.close();
    return ok;
  } catch {
    return false;
  }
}

// ---------- Per-Page OCR Dispatch via /api/ocr (Vercel 4.5 MB-Safe) ----------

async function callServerOcrForBlob(
  blob: Blob,
  fileName: string,
  options: ClientOcrOptions,
): Promise<{
  text: string;
  lines: OcrLineEntry[];
  avgConfidence: number | null;
  confidenceUnknown: boolean;
  droppedCount: number;
  blankPage: boolean;
  engine: string;
  provider: string;
}> {
  const fd = new FormData();
  fd.append("file", blob, fileName);
  fd.append("engine", "openthai-text");
  fd.append("page", "1");
  if (options.dewarp) fd.append("dewarp", "true");
  if (options.useCloudApi) fd.append("useCloudApi", "true");
  if (options.iappApiKey?.trim()) fd.append("apiKey", options.iappApiKey.trim());

  const res = await fetch("/api/drafter/ocr", { method: "POST", body: fd });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.success) {
    throw new Error(
      payload?.error || `เรียกบริการ OCR ไม่สำเร็จ (HTTP ${res.status})`,
    );
  }
  const d = payload.data || {};
  const rawLines = Array.isArray(d.lines) ? d.lines : [];
  const measuredAvg =
    typeof d.avg_confidence === "number" && Number.isFinite(d.avg_confidence)
      ? Math.round(d.avg_confidence * 10000) / 10000
      : null;
  const lines: OcrLineEntry[] = rawLines.map((ln: Record<string, unknown>, idx: number) => ({
    text: String(ln?.text || ""),
    confidence:
      typeof ln?.confidence === "number" && Number.isFinite(ln.confidence)
        ? ln.confidence
        : measuredAvg,
    row: Number(ln?.row ?? idx),
  }));
  const text = normalizeThaiText(String(d.text || ""));
  const confidenceUnknown = Boolean(d.confidence_unknown) || measuredAvg === null;
  const droppedCount = Number.isFinite(Number(d.dropped_count)) ? Number(d.dropped_count) : 0;
  return {
    text,
    lines,
    avgConfidence: measuredAvg,
    confidenceUnknown,
    droppedCount,
    blankPage: Boolean(d.blank_page) || !text.trim(),
    engine: String(d.engine || "OpenThai 2.2 OCR"),
    provider: String(d.provider || "local"),
  };
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("อ่านไฟล์ภาพไม่สำเร็จ"));
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("แปลงภาพหน้า PDF ไม่สำเร็จ"))),
      mime,
      quality,
    );
  });
}

export async function processUploadedFileInBrowser(
  file: File,
  options: ClientOcrOptions,
  onProgress?: (done: number, total: number, detail: string) => void,
): Promise<ProcessedClientDocument> {
  const lower = file.name.toLowerCase();
  const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";

  if (!isPdf) {
    onProgress?.(0, 1, "กำลังอ่านภาพด้วย OpenThai 2.2 OCR...");
    const previewUrl = await fileToDataUrl(file);
    const ocr = await callServerOcrForBlob(file, file.name, options);
    onProgress?.(1, 1, "อ่านภาพเสร็จแล้ว");
    const page: IntakePageRecord = {
      pageNo: 1,
      extractionMode: ocr.provider === "iapp_cloud_api" ? "ocr_cloud" : "ocr_local",
      avgConfidence: ocr.avgConfidence,
      confidenceUnknown: ocr.confidenceUnknown,
      droppedCount: ocr.droppedCount,
      blankPage: ocr.blankPage,
      text: ocr.text,
      lines: ocr.lines,
    };
    return {
      pages: [page],
      pagePreviews: { 1: previewUrl },
      rawText: ocr.text,
      avgConfidence: ocr.avgConfidence,
      confidenceUnknown: ocr.confidenceUnknown,
      droppedCount: ocr.droppedCount,
      blankPageCount: ocr.blankPage ? 1 : 0,
      ocrEngine: ocr.engine,
      pageCount: 1,
    };
  }

  // Load PDF via PDF.js right inside the browser (bypasses Vercel 4.5 MB limit cleanly)
  onProgress?.(0, 1, "กำลังเปิดไฟล์ PDF...");
  const buffer = await file.arrayBuffer();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const targetPages =
    options.selectedPages && options.selectedPages.length > 0
      ? Array.from(
          new Set(
            options.selectedPages
              .map((p) => Math.floor(p))
              .filter((p) => p >= 1 && p <= totalPages),
          ),
        ).sort((a, b) => a - b)
      : Array.from({ length: totalPages }, (_, i) => i + 1);
  const workTotal = Math.max(1, targetPages.length);
  const pages: IntakePageRecord[] = [];
  const pagePreviews: Record<number, string> = {};
  let usedOcrEngine = "";
  let usedDigital = false;

  try {
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNo = targetPages[idx];
      onProgress?.(
        idx,
        workTotal,
        `กำลังอ่านหน้า ${pageNo} (${idx + 1}/${workTotal} หน้าจากทั้งหมด ${totalPages} หน้า)...`,
      );
      const page = await pdfDoc.getPage(pageNo);

      // 1. Render preview JPEG (~130 DPI) for side-by-side visual number verification
      const prevVp = page.getViewport({ scale: 130 / 72 });
      const prevCanvas = document.createElement("canvas");
      prevCanvas.width = Math.max(1, Math.round(prevVp.width));
      prevCanvas.height = Math.max(1, Math.round(prevVp.height));
      const prevCtx = prevCanvas.getContext("2d");
      if (prevCtx) {
        await page.render({ canvasContext: prevCtx, viewport: prevVp }).promise;
        pagePreviews[pageNo] = prevCanvas.toDataURL("image/jpeg", 0.84);
      }
      prevCanvas.width = 0;
      prevCanvas.height = 0;

      // 2. Check PDF.js embedded text layer (free 0-cost extraction if clean Thai!)
      let digitalText = "";
      if (!options.forceOcr) {
        try {
          const textContent = await page.getTextContent();
          const linesByY: Array<{ y: number; parts: string[] }> = [];
          for (const rawItem of textContent.items) {
            const item = rawItem as { str?: string; transform?: number[] };
            const str = item.str || "";
            if (!str) continue;
            const y = Array.isArray(item.transform) ? Math.round(item.transform[5] / 4) * 4 : 0;
            const existing = linesByY.find((row) => Math.abs(row.y - y) <= 4);
            if (existing) existing.parts.push(str);
            else linesByY.push({ y, parts: [str] });
          }
          linesByY.sort((a, b) => b.y - a.y);
          digitalText = linesByY.map((r) => r.parts.join(" ").trim()).join("\n");
        } catch {
          digitalText = "";
        }
      }

      if (!options.forceOcr && isCleanThaiTextLayer(digitalText)) {
        usedDigital = true;
        const clean = normalizeThaiText(digitalText);
        const lines: OcrLineEntry[] = clean
          .split("\n")
          .filter((l) => l.trim())
          .map((l, rowIdx) => ({ text: l, confidence: 1.0, row: rowIdx }));
        pages.push({
          pageNo,
          extractionMode: "digital_pdf",
          avgConfidence: 1.0,
          text: clean,
          lines,
        });
      } else {
        // 3. Render page at 200 DPI PNG and send ONLY this single page to /api/ocr
        onProgress?.(
          idx,
          workTotal,
          `กำลังอ่าน OCR หน้า ${pageNo} (${idx + 1}/${workTotal})...`,
        );
        const ocrVp = page.getViewport({ scale: 200 / 72 });
        const ocrCanvas = document.createElement("canvas");
        ocrCanvas.width = Math.max(1, Math.round(ocrVp.width));
        ocrCanvas.height = Math.max(1, Math.round(ocrVp.height));
        const ocrCtx = ocrCanvas.getContext("2d");
        if (!ocrCtx) throw new Error("ไม่สามารถสร้าง Canvas สำหรับอ่านหน้า PDF ได้");
        await page.render({ canvasContext: ocrCtx, viewport: ocrVp }).promise;
        const pageBlob = await canvasToBlob(ocrCanvas, "image/png");
        ocrCanvas.width = 0;
        ocrCanvas.height = 0;

        const ocr = await callServerOcrForBlob(
          pageBlob,
          `${file.name.replace(/\.pdf$/i, "")}_p${pageNo}.png`,
          options,
        );
        usedOcrEngine = ocr.engine;
        pages.push({
          pageNo,
          extractionMode: ocr.provider === "iapp_cloud_api" ? "ocr_cloud" : "ocr_local",
          avgConfidence: ocr.avgConfidence,
          confidenceUnknown: ocr.confidenceUnknown,
          droppedCount: ocr.droppedCount,
          blankPage: ocr.blankPage,
          text: ocr.text,
          lines: ocr.lines,
        });
      }

      page.cleanup();
      onProgress?.(idx + 1, workTotal, `อ่านเสร็จ ${idx + 1}/${workTotal} หน้า`);
    }
  } finally {
    void pdfDoc.destroy();
  }

  const measuredPages = pages.filter(
    (p) => !p.confidenceUnknown && typeof p.avgConfidence === "number" && p.text.trim(),
  );
  const avgConfidence = measuredPages.length
    ? Math.round(
        (measuredPages.reduce((s, p) => s + Number(p.avgConfidence || 0), 0) / measuredPages.length) *
          10000,
      ) / 10000
    : null;
  const droppedCount = pages.reduce((sum, p) => sum + Number(p.droppedCount || 0), 0);
  const blankPageCount = pages.filter((p) => p.blankPage || !p.text.trim()).length;
  const ocrEngine =
    usedOcrEngine && usedDigital
      ? `Hybrid (Digital PDF + ${usedOcrEngine})`
      : usedOcrEngine || "Digital PDF Text (PDF.js ฟรี)";

  return {
    pages,
    pagePreviews,
    rawText: pages
      .map((p) => p.text)
      .filter((t) => t.trim())
      .join("\n\n"),
    avgConfidence,
    confidenceUnknown: avgConfidence === null,
    droppedCount,
    blankPageCount,
    ocrEngine,
    pageCount: pages.length,
  };
}
