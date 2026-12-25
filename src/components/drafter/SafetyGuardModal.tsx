"use client";

import React from "react";
import { ShieldAlert } from "lucide-react";
import { toThaiDigits } from "@/lib/drafter/proofreader";

export interface SafetyGuardState {
  kind: "export" | "append";
  docId?: string;
  replaceExisting?: boolean;
  alertCount: number;
  discrepancyCount: number;
  targetDocId?: string;
}

interface SafetyGuardModalProps {
  guard: SafetyGuardState;
  onClose: () => void;
  onProceedAnyway: () => void;
  onReviewNumbers: () => void;
}

export default function SafetyGuardModal({
  guard,
  onClose,
  onProceedAnyway,
  onReviewNumbers,
}: SafetyGuardModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-guard-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h3 id="safety-guard-title" className="text-base font-bold text-slate-900">
              ยังมีจุดตัวเลขเสี่ยงผิดเพี้ยนที่ยังไม่ยืนยัน
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {guard.alertCount > 0 && (
                <>
                  พบตัวเลขแจ้งเตือนที่ยังไม่ติ๊กยืนยัน{" "}
                  <strong className="text-red-700">
                    {toThaiDigits(String(guard.alertCount))} จุด
                  </strong>{" "}
                </>
              )}
              {guard.discrepancyCount > 0 && (
                <>
                  และเลขคำสั่ง/เลขคดีต่างกัน ๑ หลักข้ามเอกสาร{" "}
                  <strong className="text-red-700">
                    {toThaiDigits(String(guard.discrepancyCount))} คู่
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
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onProceedAnyway}
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
          >
            {guard.kind === "export" ? "ดาวน์โหลด Word เลย" : "นำเข้าต่อท้ายร่างเลย"}
          </button>
          <button
            type="button"
            onClick={onReviewNumbers}
            className="rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17]"
          >
            ตรวจตัวเลขก่อน (แนะนำ)
          </button>
        </div>
      </div>
    </div>
  );
}
