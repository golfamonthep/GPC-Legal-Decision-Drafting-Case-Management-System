"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import type { OfficialPreviewModel } from "@/lib/drafter/draftComposer";
import { toThaiDigits } from "@/lib/drafter/proofreader";
import {
  A4_CONTENT_WIDTH,
  A4_HEADER_TOP,
  A4_HEIGHT_PX,
  A4_LINE_HEIGHT_PX,
  A4_PAD_BOTTOM,
  A4_PAD_LEFT,
  A4_PAD_RIGHT,
  A4_PAD_TOP,
  A4_USABLE_FLOW_HEIGHT,
  A4_WIDTH_PX,
  buildInitialFlowItems,
  paginateFlowItems,
  type A4FlowItem,
  type A4Measurer,
  type A4Page,
} from "@/lib/drafter/a4Pagination";

interface DraftA4PreviewProps {
  preview: OfficialPreviewModel;
}

const DOC_FONT_FAMILY = '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif';
const PAGE_GAP_PX = 24;

function OfficialHeaderBlock({ preview }: { preview: OfficialPreviewModel }) {
  return (
    <div>
      {/* Official Top Header: Top-left ◯ คำวินิจฉัย | Center Garuda ONLY | Bottom-right Bold เลขดำ/แดง */}
      <div className="grid grid-cols-[170px_1fr_240px] items-start">
        <div className="flex items-center gap-2 pt-1 whitespace-nowrap text-[24px] leading-[32px]">
          <span
            aria-hidden="true"
            className="inline-block h-[18px] w-[18px] shrink-0 rounded-full border-[1.6px] border-slate-900"
          />
          <span>{preview.header.heading}</span>
        </div>
        <div className="text-center">
          <img
            src="/garuda.png"
            alt="ตราครุฑ"
            className="mx-auto h-[98px] w-[92px] object-contain"
          />
        </div>
        <div className="pt-[84px] text-right text-[24px] font-bold leading-[30px] whitespace-nowrap">
          <div>{preview.header.blackDisplay}</div>
          <div>{preview.header.redDisplay}</div>
        </div>
      </div>

      <div className="mt-3 text-center text-[24px] font-bold leading-[32px]">
        {preview.header.committeeTitle}
      </div>
      <div className="mb-5 pl-[64px] text-center text-[24px] leading-[32px] whitespace-nowrap">
        {preview.header.dateLine}
      </div>

      {/* Official 5-Column Party Block on 598px usable width using items-stretch grid */}
      <div className="mb-5 grid grid-cols-[74px_28px_1fr] items-stretch text-[24px] leading-[32px]">
        <div className="flex items-center whitespace-nowrap font-bold">ระหว่าง</div>
        <div className="flex items-stretch justify-center py-1">
          <img
            src="/brace-left.png"
            alt=""
            aria-hidden="true"
            className="h-full w-[16px] object-fill"
          />
        </div>
        <div>
          <div className="grid grid-cols-[1fr_54px_166px] items-start">
            <div>{preview.header.petitionerName}</div>
            <div />
            <div className="whitespace-nowrap text-right">{preview.header.petitionerRole}</div>
          </div>
          <div className="h-[34px]" />
          {preview.header.respondents.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_54px_166px] items-start">
              <div>{r.name}</div>
              <div className="whitespace-nowrap text-center">{r.orderLabel}</div>
              <div className="whitespace-nowrap text-right">{r.role}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Subject with exact hanging indent matching official layout */}
      <div className="mt-2 grid grid-cols-[56px_1fr] items-start text-[24px] leading-[32px]">
        <strong className="whitespace-nowrap">เรื่อง</strong>
        <div className="text-justify">{preview.header.subject}</div>
      </div>
    </div>
  );
}

function EmptyNoticeBlock() {
  return (
    <div className="rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 text-[24px] italic leading-[32px] text-slate-500">
      [ยังไม่มีเนื้อหาจากเอกสาร — อัปโหลด PDF และกดนำเข้าต่อท้ายฉบับร่างเพื่อดูตัวอย่างเต็ม]
    </div>
  );
}

function PendingHeaderBlock() {
  return (
    <div className="rounded-t-lg border-x border-t border-dashed border-amber-400 bg-amber-50/70 px-3 pt-2 pb-1 text-[15px] font-bold leading-[22px] text-amber-800">
      [ข้อเสนอรอยืนยัน — จะยังไม่รวมในไฟล์ Word จนกว่าจะกดยืนยันด้านซ้าย]
    </div>
  );
}

function VerdictPlaceholderBlock({ preview }: { preview: OfficialPreviewModel }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-400 bg-slate-50 p-4 text-[24px] italic leading-[32px] text-slate-600">
      <div>{preview.closingSkeleton.issuesPlaceholder}</div>
      <div className="mt-2">{preview.closingSkeleton.lawPlaceholder}</div>
      <div className="mt-1">{preview.closingSkeleton.factPlaceholder}</div>
      <div className="mt-2 font-bold not-italic text-slate-800">
        {preview.closingSkeleton.verdictPlaceholder}
      </div>
    </div>
  );
}

function SignatureItemBlock({ name, role }: { name: string; role: string }) {
  return (
    <div className="grid grid-cols-[1.35fr_1fr] items-start text-[24px] leading-[30px]">
      <div className="text-left">
        <div>{name}</div>
        <div>{role}</div>
      </div>
      <div />
    </div>
  );
}

function renderFlowItem(item: A4FlowItem, preview: OfficialPreviewModel) {
  const marginStyle: React.CSSProperties = {
    marginTop: item.marginTopPx ? `${item.marginTopPx}px` : undefined,
    marginBottom: item.marginBottomPx ? `${item.marginBottomPx}px` : undefined,
  };

  switch (item.kind) {
    case "header":
      return (
        <div key={item.key} style={marginStyle}>
          <OfficialHeaderBlock preview={preview} />
        </div>
      );
    case "emptyNotice":
      return (
        <div key={item.key} style={marginStyle}>
          <EmptyNoticeBlock />
        </div>
      );
    case "pendingHeader":
      return (
        <div key={item.key} style={marginStyle}>
          <PendingHeaderBlock />
        </div>
      );
    case "pendingParagraph":
      return (
        <p
          key={item.key}
          style={{
            ...marginStyle,
            textIndent: item.continued ? "0px" : "48px",
            textAlign: "justify",
            textAlignLast: item.splitAfter && item.justifyLastLine ? "justify" : "auto",
            overflowWrap: "break-word",
          }}
          className={`border-x border-dashed border-amber-400 bg-amber-50/70 px-3 text-[20px] italic leading-[28px] text-amber-950 ${
            item.isLastInBlock ? "rounded-b-lg border-b pb-2" : ""
          }`}
        >
          {item.text}
        </p>
      );
    case "paragraph":
      return (
        <p
          key={item.key}
          style={{
            ...marginStyle,
            fontSize: "24px",
            lineHeight: `${A4_LINE_HEIGHT_PX}px`,
            textIndent: item.continued ? "0px" : "48px",
            textAlign: "justify",
            textAlignLast: item.splitAfter && item.justifyLastLine ? "justify" : "auto",
            overflowWrap: "break-word",
          }}
        >
          {item.text}
        </p>
      );
    case "verdictBox":
      return (
        <div key={item.key} style={marginStyle}>
          <VerdictPlaceholderBlock preview={preview} />
        </div>
      );
    case "signature":
      return (
        <div key={item.key} style={marginStyle}>
          <SignatureItemBlock name={item.name} role={item.role} />
        </div>
      );
  }
}

export default function DraftA4Preview({ preview }: DraftA4PreviewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const measureHostRef = useRef<HTMLDivElement | null>(null);
  const headerMeasureRef = useRef<HTMLDivElement | null>(null);
  const emptyMeasureRef = useRef<HTMLDivElement | null>(null);
  const pendingHdrMeasureRef = useRef<HTMLDivElement | null>(null);
  const verdictMeasureRef = useRef<HTMLDivElement | null>(null);
  const sigNameProbeRef = useRef<HTMLDivElement | null>(null);
  const sigRoleProbeRef = useRef<HTMLDivElement | null>(null);
  const sigBoxProbeRef = useRef<HTMLDivElement | null>(null);
  const textProbeRef = useRef<HTMLParagraphElement | null>(null);

  const initialItems = useMemo(() => buildInitialFlowItems(preview), [preview]);

  const [scale, setScale] = useState(0.72);
  const [fontEpoch, setFontEpoch] = useState(0);
  const [pages, setPages] = useState<A4Page[]>(() => [
    { pageNumber: 1, pageNumberThai: "", items: initialItems },
  ]);
  const [activePage, setActivePage] = useState(1);

  // Re-measure once web fonts finish loading so Thai wrapping matches final glyphs
  useEffect(() => {
    let alive = true;
    const fontSet = typeof document !== "undefined" ? document.fonts : undefined;
    if (fontSet && typeof fontSet.ready?.then === "function") {
      fontSet.ready.then(() => {
        if (alive) setFontEpoch((n) => n + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  // Responsive scale-to-fit width without triggering re-pagination
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const recalcScale = () => {
      const availW = Math.max(280, container.clientWidth - 40);
      setScale(Math.min(1, availW / A4_WIDTH_PX));
    };

    recalcScale();
    const ro = new ResizeObserver(recalcScale);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // Measure unscaled 1:1 DOM heights in offscreen 598px box and paginate onto discrete A4 sheets
  useLayoutEffect(() => {
    const host = measureHostRef.current;
    const textProbe = textProbeRef.current;
    if (!host || !textProbe) return;
    if (host.getBoundingClientRect().width < 100) return;

    const headerH = Math.ceil(headerMeasureRef.current?.getBoundingClientRect().height || 430);
    const emptyH = Math.ceil(emptyMeasureRef.current?.getBoundingClientRect().height || 64);
    const pendingHdrH = Math.ceil(
      pendingHdrMeasureRef.current?.getBoundingClientRect().height || 34,
    );
    const verdictH = Math.ceil(verdictMeasureRef.current?.getBoundingClientRect().height || 200);

    const measureTextHeight = (
      text: string,
      opts: { continued: boolean; pending?: boolean },
    ): number => {
      if (opts.pending) {
        textProbe.style.fontSize = "20px";
        textProbe.style.lineHeight = "28px";
        textProbe.style.paddingLeft = "12px";
        textProbe.style.paddingRight = "12px";
        textProbe.style.borderLeft = "1px dashed transparent";
        textProbe.style.borderRight = "1px dashed transparent";
        textProbe.style.fontStyle = "italic";
      } else {
        textProbe.style.fontSize = "24px";
        textProbe.style.lineHeight = `${A4_LINE_HEIGHT_PX}px`;
        textProbe.style.paddingLeft = "0px";
        textProbe.style.paddingRight = "0px";
        textProbe.style.borderLeft = "0px";
        textProbe.style.borderRight = "0px";
        textProbe.style.fontStyle = "normal";
      }
      textProbe.style.textIndent = opts.continued ? "0px" : "48px";
      textProbe.textContent = text;
      return Math.ceil(textProbe.getBoundingClientRect().height);
    };

    const measureSignatureHeight = (name: string, role: string): number => {
      if (sigNameProbeRef.current && sigRoleProbeRef.current && sigBoxProbeRef.current) {
        sigNameProbeRef.current.textContent = name;
        sigRoleProbeRef.current.textContent = role;
        return Math.ceil(sigBoxProbeRef.current.getBoundingClientRect().height);
      }
      return 62;
    };

    const measurer: A4Measurer = {
      measureItemHeight(item: A4FlowItem): number {
        switch (item.kind) {
          case "header":
            return headerH;
          case "emptyNotice":
            return emptyH;
          case "pendingHeader":
            return pendingHdrH;
          case "verdictBox":
            return verdictH;
          case "signature":
            return measureSignatureHeight(item.name, item.role);
          case "paragraph":
            return measureTextHeight(item.text, { continued: item.continued, pending: false });
          case "pendingParagraph":
            return (
              measureTextHeight(item.text, { continued: item.continued, pending: true }) +
              (item.isLastInBlock ? 9 : 0)
            );
        }
      },
      measureTextHeight,
    };

    const computedPages = paginateFlowItems(initialItems, measurer, A4_USABLE_FLOW_HEIGHT);
    setPages(computedPages);
    setActivePage((prev) => Math.min(prev, computedPages.length));
  }, [initialItems, fontEpoch]);

  const scaledWidth = Math.round(A4_WIDTH_PX * scale);
  const scaledHeight = Math.round(A4_HEIGHT_PX * scale);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || pages.length <= 1) {
      setActivePage(1);
      return;
    }
    const stride = scaledHeight + PAGE_GAP_PX;
    if (stride <= 0) return;
    const idx = Math.floor((el.scrollTop + scaledHeight * 0.35) / stride) + 1;
    setActivePage(Math.min(pages.length, Math.max(1, idx)));
  }, [pages.length, scaledHeight]);

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.min(pages.length, Math.max(1, targetPage));
      const container = scrollRef.current;
      if (!container) return;
      const pageNode = container.querySelector<HTMLElement>(`[data-a4-page="${clamped}"]`);
      if (pageNode) {
        pageNode.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setActivePage(clamped);
    },
    [pages.length],
  );

  return (
    <div className="relative overflow-hidden rounded-2xl bg-slate-600 shadow-inner">
      {/* Offscreen 1:1 unscaled A4 text-width measurement host (598px) */}
      <div
        ref={measureHostRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          left: "-10000px",
          top: 0,
          width: `${A4_CONTENT_WIDTH}px`,
          visibility: "hidden",
          pointerEvents: "none",
          zIndex: -1,
          fontFamily: DOC_FONT_FAMILY,
          fontSize: "24px",
          lineHeight: `${A4_LINE_HEIGHT_PX}px`,
        }}
      >
        <div ref={headerMeasureRef}>
          <OfficialHeaderBlock preview={preview} />
        </div>
        <div ref={emptyMeasureRef}>
          <EmptyNoticeBlock />
        </div>
        <div ref={pendingHdrMeasureRef}>
          <PendingHeaderBlock />
        </div>
        <div ref={verdictMeasureRef}>
          <VerdictPlaceholderBlock preview={preview} />
        </div>
        <div
          ref={sigBoxProbeRef}
          className="grid grid-cols-[1.35fr_1fr] items-start text-[24px] leading-[30px]"
        >
          <div className="text-left">
            <div ref={sigNameProbeRef} />
            <div ref={sigRoleProbeRef} />
          </div>
          <div />
        </div>
        <p
          ref={textProbeRef}
          style={{
            margin: 0,
            textAlign: "justify",
            overflowWrap: "break-word",
            boxSizing: "border-box",
          }}
        />
      </div>

      {/* Slim Print-Ready Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-slate-800/95 px-3.5 py-2 text-xs text-slate-100">
        <div className="flex items-center gap-2">
          <FileText className="h-3.5 w-3.5 text-slate-300" />
          <span className="font-semibold">มุมมองพร้อมพิมพ์ A4</span>
          <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[11px] font-bold text-slate-100">
            รวม {toThaiDigits(String(pages.length))} หน้า
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToPage(activePage - 1)}
            disabled={activePage <= 1}
            aria-label="หน้าก่อนหน้า"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-600 bg-slate-700/80 text-slate-100 hover:bg-slate-600 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[74px] text-center font-medium tabular-nums text-slate-200">
            หน้า {toThaiDigits(String(activePage))} / {toThaiDigits(String(pages.length))}
          </span>
          <button
            type="button"
            onClick={() => jumpToPage(activePage + 1)}
            disabled={activePage >= pages.length}
            aria-label="หน้าถัดไป"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-600 bg-slate-700/80 text-slate-100 hover:bg-slate-600 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 Print Desk */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-[78vh] max-h-[84vh] overflow-y-auto overflow-x-hidden px-4 py-5"
      >
        <div
          className="flex flex-col items-center"
          style={{ gap: `${PAGE_GAP_PX}px` }}
        >
          {pages.map((page) => (
            <div
              key={page.pageNumber}
              data-a4-page={page.pageNumber}
              className="relative shrink-0 scroll-mt-4"
              style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
            >
              <div
                data-a4-paper-sheet="true"
                style={{
                  width: `${A4_WIDTH_PX}px`,
                  height: `${A4_HEIGHT_PX}px`,
                  paddingTop: `${A4_PAD_TOP}px`,
                  paddingBottom: `${A4_PAD_BOTTOM}px`,
                  paddingLeft: `${A4_PAD_LEFT}px`,
                  paddingRight: `${A4_PAD_RIGHT}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                  fontFamily: DOC_FONT_FAMILY,
                }}
                className="relative overflow-hidden bg-white text-[24px] leading-[32px] text-slate-900 ring-1 ring-slate-900/15 shadow-[0_12px_32px_rgba(15,23,42,0.42)]"
              >
                {/* Official centered Thai page number from page 2 onwards (page 1 blank per Word titlePage) */}
                {page.pageNumberThai && (
                  <div
                    style={{
                      position: "absolute",
                      top: `${A4_HEADER_TOP}px`,
                      left: 0,
                      right: 0,
                      fontSize: "21px",
                      lineHeight: "24px",
                      fontFamily: DOC_FONT_FAMILY,
                    }}
                    className="pointer-events-none text-center text-slate-900"
                  >
                    {page.pageNumberThai}
                  </div>
                )}

                {/* Page Flow Content */}
                <div style={{ width: `${A4_CONTENT_WIDTH}px` }}>
                  {page.items.map((item) => renderFlowItem(item, preview))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
