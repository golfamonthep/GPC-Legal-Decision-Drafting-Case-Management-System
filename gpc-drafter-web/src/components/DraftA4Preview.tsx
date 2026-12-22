"use client";

import React from "react";
import type { OfficialPreviewModel } from "@/lib/draftComposer";

interface DraftA4PreviewProps {
  preview: OfficialPreviewModel;
}

export default function DraftA4Preview({ preview }: DraftA4PreviewProps) {
  const totalPartyRows = 2 + preview.header.respondents.length;

  return (
    <div className="block min-h-[78vh] max-h-[88vh] overflow-y-auto rounded-2xl bg-slate-600 p-5">
      <div
        style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
        className="mx-auto h-auto w-full max-w-[740px] bg-white px-12 py-11 text-[20px] leading-[1.45] text-slate-900 shadow-2xl"
      >
        {/* Official Top Header: Top-left ◯ คำวินิจฉัย | Center Garuda | Bottom-right Bold เลขดำ/แดง */}
        <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[1fr_1.1fr_1.35fr]">
          <div className="flex items-center gap-2 pt-1 text-[19px]">
            <span
              aria-hidden="true"
              className="inline-block h-4 w-4 shrink-0 rounded-full border-[1.5px] border-slate-900"
            />
            <span>{preview.header.heading}</span>
          </div>
          <div className="text-center">
            <img
              src="/garuda.png"
              alt="ตราครุฑ"
              className="mx-auto w-[78px] object-contain"
            />
          </div>
          <div className="pt-2 text-right text-[19px] font-bold leading-snug sm:pt-16">
            <div>{preview.header.blackDisplay}</div>
            <div>{preview.header.redDisplay}</div>
          </div>
        </div>

        <div className="mt-2 text-center text-[21px] font-bold">
          {preview.header.committeeTitle}
        </div>
        <div className="mb-4 text-center sm:pl-14">{preview.header.dateLine}</div>

        {/* Official Party Block: ระหว่าง + tall left curly brace { + aligned ที่ ๑ / ที่ ๒ */}
        <table className="mb-4 w-full border-collapse">
          <tbody>
            <tr>
              <td
                rowSpan={totalPartyRows}
                className="w-[14%] whitespace-nowrap align-middle font-bold"
              >
                ระหว่าง
              </td>
              <td
                rowSpan={totalPartyRows}
                className="w-[4%] pr-2 align-middle"
              >
                <img
                  src="/brace-left.png"
                  alt=""
                  aria-hidden="true"
                  className="mx-auto w-[14px] object-fill"
                  style={{ height: `${Math.max(88, totalPartyRows * 28)}px` }}
                />
              </td>
              <td className="w-[46%] align-top">{preview.header.petitionerName}</td>
              <td className="w-[10%] align-top" />
              <td className="w-[26%] whitespace-nowrap text-right align-top">
                {preview.header.petitionerRole}
              </td>
            </tr>
            <tr>
              <td colSpan={3} className="h-6" />
            </tr>
            {preview.header.respondents.map((r, i) => (
              <tr key={i}>
                <td className="align-top">{r.name}</td>
                <td className="whitespace-nowrap text-center align-top">{r.orderLabel}</td>
                <td className="whitespace-nowrap text-right align-top">{r.role}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Subject with hanging indent matching official layout */}
        <div className="mb-3 mt-2 grid grid-cols-[auto_1fr] gap-x-3">
          <strong className="whitespace-nowrap">เรื่อง</strong>
          <div className="text-justify">{preview.header.subject}</div>
        </div>

        {preview.narrativeBlocks.length === 0 ? (
          <div className="my-3 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 italic text-slate-500">
            [ยังไม่มีเนื้อหาจากเอกสาร — อัปโหลด PDF และกดนำเข้าต่อท้ายฉบับร่างเพื่อดูตัวอย่างเต็ม]
          </div>
        ) : (
          preview.narrativeBlocks.map((blk) =>
            blk.pendingConfirmation ? (
              <div
                key={blk.id}
                className="my-2 rounded-lg border border-dashed border-amber-400 bg-amber-50/70 px-3 py-2 text-[17px] text-amber-950"
              >
                <div className="text-[13px] font-bold text-amber-800">
                  [ข้อเสนอรอยืนยัน — จะยังไม่รวมในไฟล์ Word จนกว่าจะกดยืนยันด้านซ้าย]
                </div>
                {blk.paragraphs.map((p, i) => (
                  <p key={`${blk.id}_${i}`} className="indent-8 italic">
                    {p}
                  </p>
                ))}
              </div>
            ) : (
              blk.paragraphs.map((p, i) => (
                <p key={`${blk.id}_${i}`} className="mb-2 text-justify indent-10">
                  {p}
                </p>
              ))
            ),
          )
        )}

        <p className="mb-2 mt-4 text-justify indent-10">
          {preview.closingSkeleton.meetingLine}
        </p>

        <div className="my-3 rounded-lg border border-dashed border-slate-400 bg-slate-50 p-3 italic text-slate-600">
          <div>{preview.closingSkeleton.issuesPlaceholder}</div>
          <div className="mt-1.5">{preview.closingSkeleton.lawPlaceholder}</div>
          <div className="mt-1">{preview.closingSkeleton.factPlaceholder}</div>
          <div className="mt-1.5 font-bold not-italic text-slate-800">
            {preview.closingSkeleton.verdictPlaceholder}
          </div>
        </div>

        <p className="mb-6 text-justify indent-10">
          {preview.closingSkeleton.courtRight}
        </p>

        {/* Official Left-Aligned 7-Commissioner Signature Block (open right space for handwritten signatures) */}
        <div className="mt-8 space-y-8">
          {preview.closingSkeleton.committeeMembers.map((m, i) => (
            <div key={i} className="grid grid-cols-[1.35fr_1fr] items-start">
              <div className="text-left leading-snug">
                <div>{m.name}</div>
                <div>{m.role}</div>
              </div>
              <div />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
