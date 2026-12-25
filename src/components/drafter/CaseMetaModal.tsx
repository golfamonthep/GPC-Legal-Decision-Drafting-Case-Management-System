"use client";

import React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

interface CaseMetaModalProps {
  editingExisting: boolean;
  showMoreCaseFields: boolean;
  onToggleMoreFields: () => void;
  petitionerName: string;
  onPetitionerNameChange: (val: string) => void;
  petitionerPos: string;
  onPetitionerPosChange: (val: string) => void;
  blackNo: string;
  onBlackNoChange: (val: string) => void;
  redNo: string;
  onRedNoChange: (val: string) => void;
  month: string;
  onMonthChange: (val: string) => void;
  year: string;
  onYearChange: (val: string) => void;
  subject: string;
  onSubjectChange: (val: string) => void;
  respondents: string;
  onRespondentsChange: (val: string) => void;
  meetingNo: string;
  onMeetingNoChange: (val: string) => void;
  meetingDate: string;
  onMeetingDateChange: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onDelete: () => void;
}

export default function CaseMetaModal({
  editingExisting,
  showMoreCaseFields,
  onToggleMoreFields,
  petitionerName,
  onPetitionerNameChange,
  petitionerPos,
  onPetitionerPosChange,
  blackNo,
  onBlackNoChange,
  redNo,
  onRedNoChange,
  month,
  onMonthChange,
  year,
  onYearChange,
  subject,
  onSubjectChange,
  respondents,
  onRespondentsChange,
  meetingNo,
  onMeetingNoChange,
  meetingDate,
  onMeetingDateChange,
  onClose,
  onSubmit,
  onDelete,
}: CaseMetaModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <h3 id="case-modal-title" className="text-base font-bold text-[#7b1120]">
            {editingExisting ? "แก้ไขหัวเรื่อง / คู่กรณี" : "เปิดงานใหม่"}
          </h3>
          <button
            type="button"
            aria-label="ปิดหน้าต่าง"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-stone-500 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>
        <form onSubmit={onSubmit} className="space-y-3 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="cf-petitioner-name" className="mb-1 block text-xs font-bold text-stone-800">
                ชื่อ–นามสกุลผู้ร้องทุกข์ *
              </label>
              <input
                id="cf-petitioner-name"
                required
                value={petitionerName}
                onChange={(e) => onPetitionerNameChange(e.target.value)}
                placeholder="เช่น พันตำรวจเอก สมชาย ใจดี"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cf-black-no" className="mb-1 block text-xs font-bold text-stone-800">
                เรื่องดำที่ รท.
              </label>
              <input
                id="cf-black-no"
                value={blackNo}
                onChange={(e) => onBlackNoChange(e.target.value)}
                placeholder="เช่น ๗๑/๒๕๖๙"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cf-year" className="mb-1 block text-xs font-bold text-stone-800">
                ปี พ.ศ.
              </label>
              <input
                id="cf-year"
                value={year}
                onChange={(e) => onYearChange(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="cf-respondents" className="mb-1 block text-xs font-bold text-stone-800">
                คู่กรณี (บรรทัดละ ๑ ตำแหน่ง)
              </label>
              <textarea
                id="cf-respondents"
                rows={2}
                value={respondents}
                onChange={(e) => onRespondentsChange(e.target.value)}
                placeholder={"คณะกรรมการข้าราชการตำรวจ\nผู้บัญชาการตำรวจแห่งชาติ"}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={onToggleMoreFields}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7b1120] hover:underline"
              >
                {showMoreCaseFields ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                {showMoreCaseFields ? "ซ่อนข้อมูลเพิ่มเติม" : "ข้อมูลเพิ่มเติม"}
              </button>
            </div>

            {showMoreCaseFields && (
              <>
                <div className="sm:col-span-2">
                  <label htmlFor="cf-petitioner-pos" className="mb-1 block text-xs font-bold text-slate-800">
                    ตำแหน่งของผู้ร้องทุกข์ (เว้นว่างให้ OCR ดึงจากคำร้องทุกข์ได้)
                  </label>
                  <input
                    id="cf-petitioner-pos"
                    value={petitionerPos}
                    onChange={(e) => onPetitionerPosChange(e.target.value)}
                    placeholder="เช่น รองผู้บังคับการ ตำรวจภูธรจังหวัด..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="cf-red-no" className="mb-1 block text-xs font-bold text-slate-800">
                    เรื่องแดงที่ รท.
                  </label>
                  <input
                    id="cf-red-no"
                    value={redNo}
                    onChange={(e) => onRedNoChange(e.target.value)}
                    placeholder="เว้นว่างไว้เติมหลังมีมติ"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="cf-month" className="mb-1 block text-xs font-bold text-slate-800">
                    เดือน (หัวคำวินิจฉัย)
                  </label>
                  <input
                    id="cf-month"
                    value={month}
                    onChange={(e) => onMonthChange(e.target.value)}
                    placeholder="เช่น ธันวาคม"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="cf-subject" className="mb-1 block text-xs font-bold text-slate-800">
                    เรื่อง (หัวคำวินิจฉัย)
                  </label>
                  <input
                    id="cf-subject"
                    value={subject}
                    onChange={(e) => onSubjectChange(e.target.value)}
                    placeholder="เช่น ร้องทุกข์กรณีไม่ได้รับความเป็นธรรมในการแต่งตั้งข้าราชการตำรวจ วาระประจำปี ๒๕๖๙"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="cf-meeting-no" className="mb-1 block text-xs font-bold text-slate-800">
                    ประชุมครั้งที่
                  </label>
                  <input
                    id="cf-meeting-no"
                    value={meetingNo}
                    onChange={(e) => onMeetingNoChange(e.target.value)}
                    placeholder="เว้นว่างได้"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="cf-meeting-date" className="mb-1 block text-xs font-bold text-slate-800">
                    วันที่ประชุม
                  </label>
                  <input
                    id="cf-meeting-date"
                    value={meetingDate}
                    onChange={(e) => onMeetingDateChange(e.target.value)}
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
                  onClick={onDelete}
                  className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                >
                  ลบงานนี้
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17]"
              >
                บันทึก
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
