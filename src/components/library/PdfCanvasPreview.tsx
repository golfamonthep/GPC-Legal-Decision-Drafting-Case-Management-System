"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";

interface PdfCanvasPreviewProps {
  fetchUrl: string;
  openUrl: string;
  onFallbackToIframe?: () => void;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspectRatio: number;
  scrollRoot: HTMLDivElement | null;
  onVisible: (pageNumber: number) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  defaultAspectRatio,
  scrollRoot,
  onVisible,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);
  const [renderedSize, setRenderedSize] = useState<{ w: number; h: number } | null>(null);
  const [isRendering, setIsRendering] = useState(false);

  // Lazy-activate rendering when near viewport
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const lazyObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldRender(true);
        }
      },
      { root: scrollRoot, rootMargin: "900px 0px" }
    );
    lazyObserver.observe(el);

    const activeObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onVisible(pageNumber);
        }
      },
      { root: scrollRoot, threshold: 0.5 }
    );
    activeObserver.observe(el);

    return () => {
      lazyObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [pageNumber, scrollRoot, onVisible]);

  // Render PDF page onto crisp HiDPI canvas
  useEffect(() => {
    if (!shouldRender || targetWidth <= 0) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    async function renderPage() {
      setIsRendering(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const cssScale = targetWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: cssScale * dpr });
        const cssWidth = Math.round(baseViewport.width * cssScale);
        const cssHeight = Math.round(baseViewport.height * cssScale);

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        // White paper background before drawing
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({
          canvasContext: ctx,
          viewport,
        });

        await renderTask.promise;
        if (!cancelled) {
          setRenderedSize({ w: cssWidth, h: cssHeight });
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name !== "RenderingCancelledException") {
          // Ignore cancelled renders; surface unexpected issues quietly
        }
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // noop
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, shouldRender]);

  const placeholderHeight = Math.round(targetWidth * defaultAspectRatio);

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className="relative mx-auto bg-white shadow-md rounded-sm overflow-hidden border border-slate-200/80 dark:border-slate-700/60"
      style={{
        width: renderedSize ? `${renderedSize.w}px` : `${targetWidth}px`,
        minHeight: renderedSize ? `${renderedSize.h}px` : `${placeholderHeight}px`,
      }}
    >
      <canvas ref={canvasRef} className="block mx-auto" />
      {(!renderedSize || isRendering) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/85 text-slate-500 text-xs pointer-events-none">
          <Loader2 className="h-5 w-5 animate-spin text-[#d62839]" />
          <span>กำลังแสดงหน้า {pageNumber}...</span>
        </div>
      )}
      <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-slate-900/65 text-white text-[10px] font-medium pointer-events-none">
        หน้า {pageNumber}
      </div>
    </div>
  );
}

export default function PdfCanvasPreview({
  fetchUrl,
  openUrl,
  onFallbackToIframe,
}: PdfCanvasPreviewProps) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(820);
  const [defaultAspectRatio, setDefaultAspectRatio] = useState(1.414); // A4 ratio
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Measure available width for fit-to-width crisp scaling
  useEffect(() => {
    if (!scrollEl) return;
    const updateWidth = () => {
      const inner = Math.max(280, scrollEl.clientWidth - 32);
      setContainerWidth(Math.min(inner, 900));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(scrollEl);
    return () => observer.disconnect();
  }, [scrollEl]);

  // Load PDF bytes via fetch() and parse with PDF.js
  useEffect(() => {
    const controller = new AbortController();
    let activeDoc: PDFDocumentProxy | null = null;
    let cancelled = false;

    async function loadPdf() {
      setLoading(true);
      setErrorMsg(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setPageInput("1");

      try {
        const res = await fetch(fetchUrl, {
          signal: controller.signal,
          credentials: "same-origin",
        });

        if (res.status === 422 && onFallbackToIframe) {
          onFallbackToIframe();
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const buffer = await res.arrayBuffer();
        if (cancelled) return;

        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (cancelled) return;

        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(buffer),
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          useSystemFonts: true,
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          void doc.destroy();
          return;
        }

        activeDoc = doc;
        const firstPage = await doc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        if (vp.width > 0 && vp.height > 0) {
          setDefaultAspectRatio(vp.height / vp.width);
        }

        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === "AbortError")) return;
        if (onFallbackToIframe && fetchUrl.startsWith("/api/thai-law/pdf-proxy")) {
          onFallbackToIframe();
          return;
        }
        setErrorMsg("ไม่สามารถโหลดพรีวิว PDF ในหน้าต่างนี้ได้ กรุณากดเปิดแท็บใหม่หรือดาวน์โหลด PDF");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPdf();

    return () => {
      cancelled = true;
      controller.abort();
      if (activeDoc) {
        void activeDoc.destroy();
      }
    };
  }, [fetchUrl, onFallbackToIframe]);

  const handleVisiblePage = useCallback((pageNum: number) => {
    setCurrentPage(pageNum);
    setPageInput(String(pageNum));
  }, []);

  const scrollToPage = useCallback(
    (pageNum: number) => {
      const clamped = Math.max(1, Math.min(numPages || 1, pageNum));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      const targetEl = scrollEl?.querySelector<HTMLElement>(
        `[data-pdf-page="${clamped}"]`
      );
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [numPages, scrollEl]
  );

  const pageWidth = Math.round(containerWidth * zoom);

  return (
    <div className="flex flex-col h-full w-full">
      {/* Compact PDF Reader Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2 border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#141419] text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollToPage(currentPage - 1)}
            disabled={loading || currentPage <= 1}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
            title="หน้าก่อนหน้า"
            aria-label="หน้าก่อนหน้า"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseInt(pageInput, 10);
              if (!Number.isNaN(parsed)) scrollToPage(parsed);
            }}
            className="flex items-center gap-1.5"
          >
            <span className="text-slate-500 dark:text-slate-400">หน้า</span>
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ""))}
              onBlur={() => {
                const parsed = parseInt(pageInput, 10);
                if (!Number.isNaN(parsed)) {
                  scrollToPage(parsed);
                } else {
                  setPageInput(String(currentPage));
                }
              }}
              className="w-12 text-center py-1 rounded-md border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#1e1e26] text-slate-900 dark:text-white font-semibold"
              aria-label="หมายเลขหน้า"
            />
            <span className="text-slate-500 dark:text-slate-400">
              / {numPages > 0 ? numPages.toLocaleString() : "..."}
            </span>
          </form>

          <button
            type="button"
            onClick={() => scrollToPage(currentPage + 1)}
            disabled={loading || currentPage >= numPages}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
            title="หน้าถัดไป"
            aria-label="หน้าถัดไป"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
            disabled={loading || zoom <= 0.6}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
            title="ย่อ"
            aria-label="ย่อขนาดเอกสาร"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[46px] text-center font-semibold text-slate-700 dark:text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
            disabled={loading || zoom >= 2.2}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
            title="ขยาย"
            aria-label="ขยายขนาดเอกสาร"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            disabled={loading || zoom === 1}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 transition-colors"
            title="ปรับพอดีความกว้างหน้าจอ"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">พอดีจอ</span>
          </button>
        </div>
      </div>

      {/* Scrollable Canvas Area */}
      <div
        ref={setScrollEl}
        className="flex-1 overflow-auto bg-slate-200/80 dark:bg-[#0b0b0f] p-4 space-y-4"
      >
        {loading && (
          <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-slate-300">
            <Loader2 className="h-7 w-7 animate-spin text-[#d62839]" />
            <div className="text-center">
              <p className="text-sm font-semibold">กำลังโหลดและเรนเดอร์ไฟล์ PDF ต้นฉบับ...</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                แสดงผลโดยตรงบนเบราว์เซอร์ด้วย PDF.js (ไม่ต้องพึ่งปลั๊กอิน)
              </p>
            </div>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md rounded-2xl bg-white dark:bg-[#18181e] border border-slate-200 dark:border-white/10 p-6 shadow-sm space-y-3">
              <AlertTriangle className="h-9 w-9 text-amber-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">{errorMsg}</p>
              <a
                href={openUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#d62839] hover:bg-red-700 text-white text-xs font-semibold transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>เปิดไฟล์ต้นฉบับในแท็บใหม่</span>
              </a>
            </div>
          </div>
        )}

        {!loading &&
          !errorMsg &&
          pdfDoc &&
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNumber) => (
            <PdfPageCanvas
              key={`${fetchUrl}-p${pageNumber}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNumber}
              targetWidth={pageWidth}
              defaultAspectRatio={defaultAspectRatio}
              scrollRoot={scrollEl}
              onVisible={handleVisiblePage}
            />
          ))}
      </div>
    </div>
  );
}
