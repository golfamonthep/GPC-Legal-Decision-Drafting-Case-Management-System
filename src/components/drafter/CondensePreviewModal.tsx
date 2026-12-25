"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Sparkles, X } from "lucide-react";
import {
  condenseLegalDocument,
  type CondenseLevel,
} from "@/lib/drafter/legalCondenser";
import { toThaiDigits } from "@/lib/drafter/proofreader";
import { INTAKE_SLOT_CATALOG, type IntakeSlotType } from "@/lib/drafter/types";

interface CondensePreviewModalProps {
  sourceText: string;
  slotType: IntakeSlotType;
  respondentName?: string;
  onApply: (condensedText: string) => void;
  onClose: () => void;
}

const CAT_LABELS: Record<string, string> = {
  order_no: "เลขคำสั่ง",
  case_no: "เลขคดี",
  date: "วันที่",
  seniority: "ลำดับอาวุโส",
  statute: "มาตรา/ข้อ",
  percentage: "ร้อยละ",
};

export default function CondensePreviewModal({
  sourceText,
  slotType,
  respondentName,
  onApply,
  onClose,
}: CondensePreviewModalProps) {
  const [level, setLevel] = useState<CondenseLevel>("standard");
  const [showTrimmed, setShowTrimmed] = useState(false);

  const result = useMemo(
    () =>
      condenseLegalDocument({
        text: sourceText,
        slotType,
        respondentName,
        level,
      }),
    [sourceText, slotType, respondentName, level],
  );

  const [draftText, setDraftText] = useState(result.condensedText);

  useEffect(() => {
    setDraftText(result.condensedText);
  }, [result.condensedText]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const slotLabel = INTAKE_SLOT_CATALOG[slotType]?.short || "เอกสาร";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="condense-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#7b1120] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-amber-200" />
            <div>
              <h3 id="condense-modal-title" className="text-base font-bold">
                สรุปความอัตโนมัติ (ออฟไลน์ ๑๐๐%) · {slotLabel}
              </h3>
              <p className="text-xs text-rose-100/90">
                ตัดข้อความซ้ำซ้อน หัว-ท้ายหนังสือ และบทคัดลอกกฎหมายยาว โดยคงประเด็นและตัวเลขสำคัญตามความยาวจริง (ไม่จำกัดหน้า)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="ปิดหน้าต่าง"
            onClick={onClose}
            className="rounded-lg p-1.5 text-rose-100 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switch & Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3">
          <div className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setLevel("standard")}
              className={`rounded-md px-3 py-1.5 ${
                level === "standard"
                  ? "bg-[#7b1120] text-white"
                  : "text-stone-700 hover:bg-stone-100"
              }`}
            >
              กระชับตามสาระสำคัญ (แนะนำ)
            </button>
            <button
              type="button"
              onClick={() => setLevel("light")}
              className={`rounded-md px-3 py-1.5 ${
                level === "light"
                  ? "bg-[#7b1120] text-white"
                  : "text-stone-700 hover:bg-stone-100"
              }`}
            >
              เก็บละเอียด (ตัดเฉพาะซ้ำและหัว-ท้าย)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-stone-700 border border-stone-200">
              {toThaiDigits(String(result.stats.originalChars))} →{" "}
              <strong className="text-[#7b1120]">{toThaiDigits(String(result.stats.condensedChars))}</strong>{" "}
              ตัวอักษร (กระชับลง {toThaiDigits(String(result.stats.reductionPct))}%)
            </span>
            {result.stats.duplicateCount > 0 && (
              <span className="rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-900 border border-sky-200">
                ตัดซ้ำ {toThaiDigits(String(result.stats.duplicateCount))} จุด
              </span>
            )}
            {result.stats.quotedLawCount > 0 && (
              <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-900 border border-indigo-200">
                ย่อตัวบทกฎหมาย {toThaiDigits(String(result.stats.quotedLawCount))} จุด
              </span>
            )}
            {result.omittedNumbers.length === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 border border-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                ตัวเลขสำคัญครบ ({toThaiDigits(String(result.preservedNumbersCount))})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-bold text-amber-900 border border-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                มีตัวเลขในส่วนที่ถูกตัด {toThaiDigits(String(result.omittedNumbers.length))} จุด
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {result.omittedNumbers.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <div className="font-bold">
                ตรวจพบตัวเลขจากต้นฉบับที่อยู่ในส่วนที่ถูกตัด/ย่อออก (กรุณาเช็กว่าจำเป็นต้องคงไว้หรือไม่):
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {result.omittedNumbers.slice(0, 12).map((n, i) => (
                  <span
                    key={i}
                    title={n.context}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 font-semibold text-amber-950"
                  >
                    {CAT_LABELS[n.category] || n.category}: {n.value}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="condensed-preview-textarea"
              className="mb-1.5 block text-xs font-bold text-stone-700"
            >
              ข้อความสรุปความ (ตรวจแก้เพิ่มเติมได้ทันที — ไม่ลบต้นฉบับ OCR เดิม)
            </label>
            <textarea
              id="condensed-preview-textarea"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              spellCheck={false}
              style={{ fontFamily: '"TH SarabunPSK", "TH Sarabun New", "Sarabun", serif' }}
              className="min-h-[340px] h-[44vh] w-full resize-y rounded-xl border border-stone-300 bg-white p-4 text-[21px] leading-[1.6] text-stone-900 focus:border-[#7b1120] focus:outline-none focus:ring-2 focus:ring-[#7b1120]/15"
            />
          </div>

          {result.trimmedItems.length > 0 && (
            <div className="rounded-xl border border-stone-200 bg-stone-50">
              <button
                type="button"
                onClick={() => setShowTrimmed((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-100"
              >
                <span>
                  ดูรายการส่วนที่ถูกตัด/ย่อออก ({toThaiDigits(String(result.trimmedItems.length))} รายการ)
                </span>
                {showTrimmed ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
              {showTrimmed && (
                <div className="max-h-44 space-y-1.5 overflow-y-auto border-t border-stone-200 p-3 text-xs">
                  {result.trimmedItems.map((it, idx) => (
                    <div key={idx} className="rounded-lg border border-stone-200 bg-white p-2">
                      <span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-700">
                        {it.reasonLabel}
                      </span>
                      <span className="text-stone-600">{it.excerpt}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3.5">
          <span className="text-xs text-stone-500">
            ต้นฉบับเต็มจาก OCR ยังเก็บไว้ครบ สามารถกด &ldquo;ดึงต้นฉบับ OCR เต็ม&rdquo; คืนได้ตลอดเวลา
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={!draftText.trim()}
              onClick={() => onApply(draftText)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              นำข้อความสรุปนี้ใส่ช่องแก้ไข
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
