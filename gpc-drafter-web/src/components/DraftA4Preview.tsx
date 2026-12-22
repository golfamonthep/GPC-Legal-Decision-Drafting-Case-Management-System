"use client";

import React from "react";
import type { OfficialPreviewModel } from "@/lib/draftComposer";

interface DraftA4PreviewProps {
  preview: OfficialPreviewModel;
}

export default function DraftA4Preview({ preview }: DraftA4PreviewProps) {
  return (
    <div className="block min-h-[78vh] max-h-[88vh] overflow-y-auto rounded-2xl bg-slate-600 p-5">
      <div
        style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
        className="mx-auto h-auto w-full max-w-[740px] bg-white px-12 py-11 text-[20px] leading-[1.45] text-slate-900 shadow-2xl"
      >
        <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[1fr_1.2fr_1.3fr]">
          <div className="hidden sm:block" />
          <div className="text-center">
            <img
              src="/garuda.png"
              alt="ตราครุฑ"
              className="mx-auto mb-1 w-[72px] object-contain"
            />
            <div className="text-[26px] font-bold">{preview.header.heading}</div>
          </div>
          <div className="pt-2 text-right text-[19px] leading-snug sm:pt-8">
            <div>{preview.header.blackDisplay}</div>
            <div>{preview.header.redDisplay}</div>
          </div>
        </div>

        <div className="mt-1 text-center text-[21px] font-bold">
          {preview.header.committeeTitle}
        </div>
        <div className="mb-3 text-center">{preview.header.dateLine}</div>

        <table className="mb-3 w-full border-collapse">
          <tbody>
            <tr>
              <td className="pl-10 align-top">{preview.header.petitionerName}</td>
              <td className="whitespace-nowrap text-right align-top">
                {preview.header.petitionerRole}
              </td>
            </tr>
            <tr>
              <td className="font-bold">ระหว่าง</td>
              <td />
            </tr>
            {preview.header.respondents.map((r, i) => (
              <tr key={i}>
                <td className="pl-10 align-top">{r.name}</td>
                <td className="whitespace-nowrap text-right align-top">{r.role}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mb-3 mt-2">
          <strong>เรื่อง</strong>&nbsp;&nbsp;{preview.header.subject}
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

        <p className="mb-4 text-justify indent-10">
          {preview.closingSkeleton.courtRight}
        </p>

        <div className="mt-6 space-y-5">
          {preview.closingSkeleton.committeeMembers.map((m, i) => (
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
  );
}
