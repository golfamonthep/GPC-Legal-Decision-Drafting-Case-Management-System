"use client";

import React, { useEffect, useRef, useState } from "react";
import type { OfficialPreviewModel } from "@/lib/draftComposer";

interface DraftA4PreviewProps {
  preview: OfficialPreviewModel;
}

// True A4 page at 96 DPI (21.0 cm = 794 px) matching docxExporter.ts margins:
// Top 2.5cm (94px), Bottom 3.2cm (121px), Left 3.0cm (113px), Right 2.2cm (83px) -> usable width 598px
const A4_WIDTH_PX = 794;

export default function DraftA4Preview({ preview }: DraftA4PreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.72);
  const [paperHeight, setPaperHeight] = useState(1123);

  useEffect(() => {
    const container = containerRef.current;
    const paper = paperRef.current;
    if (!container || !paper) return;

    const recalc = () => {
      const availW = Math.max(280, container.clientWidth - 36);
      const nextScale = Math.min(1, availW / A4_WIDTH_PX);
      setScale(nextScale);
      setPaperHeight(Math.max(1123, paper.scrollHeight));
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(container);
    ro.observe(paper);
    return () => ro.disconnect();
  }, [preview]);

  const scaledWidth = Math.round(A4_WIDTH_PX * scale);
  const scaledHeight = Math.round(paperHeight * scale);

  return (
    <div
      ref={containerRef}
      className="block min-h-[78vh] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl bg-slate-600 p-4"
    >
      <div
        className="relative mx-auto"
        style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
      >
        <div
          ref={paperRef}
          style={{
            width: `${A4_WIDTH_PX}px`,
            minHeight: "1123px",
            paddingTop: "94px",
            paddingBottom: "121px",
            paddingLeft: "113px",
            paddingRight: "83px",
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif',
          }}
          className="bg-white text-[24px] leading-[1.32] text-slate-900 shadow-2xl"
        >
          {/* Official Top Header: Top-left ◯ คำวินิจฉัย | Center Garuda ONLY | Bottom-right Bold เลขดำ/แดง */}
          <div className="grid grid-cols-[170px_1fr_240px] items-start">
            <div className="flex items-center gap-2 pt-1 whitespace-nowrap text-[24px]">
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
            <div className="pt-[84px] text-right text-[24px] font-bold leading-[1.25] whitespace-nowrap">
              <div>{preview.header.blackDisplay}</div>
              <div>{preview.header.redDisplay}</div>
            </div>
          </div>

          <div className="mt-3 text-center text-[24px] font-bold">
            {preview.header.committeeTitle}
          </div>
          <div className="mb-5 pl-[64px] text-center text-[24px] whitespace-nowrap">
            {preview.header.dateLine}
          </div>

          {/* Official 5-Column Party Block on 598px usable width using items-stretch grid */}
          <div className="mb-5 grid grid-cols-[74px_28px_1fr] items-stretch text-[24px] leading-[1.32]">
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
          <div className="mb-4 mt-2 grid grid-cols-[56px_1fr] items-start">
            <strong className="whitespace-nowrap">เรื่อง</strong>
            <div className="text-justify">{preview.header.subject}</div>
          </div>

          {preview.narrativeBlocks.length === 0 ? (
            <div className="my-4 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 italic text-slate-500">
              [ยังไม่มีเนื้อหาจากเอกสาร — อัปโหลด PDF และกดนำเข้าต่อท้ายฉบับร่างเพื่อดูตัวอย่างเต็ม]
            </div>
          ) : (
            preview.narrativeBlocks.map((blk) =>
              blk.pendingConfirmation ? (
                <div
                  key={blk.id}
                  className="my-3 rounded-lg border border-dashed border-amber-400 bg-amber-50/70 px-3 py-2 text-[20px] text-amber-950"
                >
                  <div className="text-[15px] font-bold text-amber-800">
                    [ข้อเสนอรอยืนยัน — จะยังไม่รวมในไฟล์ Word จนกว่าจะกดยืนยันด้านซ้าย]
                  </div>
                  {blk.paragraphs.map((p, i) => (
                    <p key={`${blk.id}_${i}`} className="indent-[48px] italic">
                      {p}
                    </p>
                  ))}
                </div>
              ) : (
                blk.paragraphs.map((p, i) => (
                  <p key={`${blk.id}_${i}`} className="mb-2 text-justify indent-[48px]">
                    {p}
                  </p>
                ))
              ),
            )
          )}

          <p className="mb-2 mt-5 text-justify indent-[48px]">
            {preview.closingSkeleton.meetingLine}
          </p>

          <div className="my-4 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-4 italic text-slate-600">
            <div>{preview.closingSkeleton.issuesPlaceholder}</div>
            <div className="mt-2">{preview.closingSkeleton.lawPlaceholder}</div>
            <div className="mt-1">{preview.closingSkeleton.factPlaceholder}</div>
            <div className="mt-2 font-bold not-italic text-slate-800">
              {preview.closingSkeleton.verdictPlaceholder}
            </div>
          </div>

          <p className="mb-8 text-justify indent-[48px]">
            {preview.closingSkeleton.courtRight}
          </p>

          {/* Official Left-Aligned 7-Commissioner Signature Block */}
          <div className="mt-10 space-y-10">
            {preview.closingSkeleton.committeeMembers.map((m, i) => (
              <div key={i} className="grid grid-cols-[1.35fr_1fr] items-start">
                <div className="text-left leading-[1.3]">
                  <div>{m.name}</div>
                  <div>{m.role}</div>
                </div>
                <div />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
