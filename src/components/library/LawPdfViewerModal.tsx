"use client";

import React, { useEffect, useState } from "react";
import { X, ExternalLink, Download, FileText, ShieldCheck, Loader2, Globe } from "lucide-react";
import { resolvePdfViewerInfo } from "@/lib/thai-law/policeworkerLive";

export interface LawPdfViewerTarget {
  title: string;
  subtitle?: string;
  pdfUrl: string;
  source?: string;
}

interface LawPdfViewerModalProps {
  target: LawPdfViewerTarget | null;
  onClose: () => void;
}

export default function LawPdfViewerModal({ target, onClose }: LawPdfViewerModalProps) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const viewer = resolvePdfViewerInfo(target.pdfUrl);
  const isLoading = loadedUrl !== viewer.embedUrl;
  const isLocal = viewer.sourceKind === "local";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={target.title}
    >
      <div
        className="relative w-full max-w-6xl h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-[#121215] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#18181e]">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/60 text-[#d62839] dark:text-red-400 shrink-0 mt-0.5">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    isLocal
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60"
                      : "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60"
                  }`}
                >
                  {isLocal ? <ShieldCheck className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                  {viewer.badgeLabel}
                </span>
                {target.subtitle && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {target.subtitle}
                  </span>
                )}
              </div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                {target.title}
              </h2>
              {target.source && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {target.source}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={viewer.openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#202028] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>เปิดแท็บใหม่</span>
            </a>
            {viewer.downloadUrl && (
              <a
                href={viewer.downloadUrl}
                download={isLocal ? true : undefined}
                target={isLocal ? undefined : "_blank"}
                rel={isLocal ? undefined : "noopener noreferrer"}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d62839] hover:bg-red-700 text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>ดาวน์โหลด PDF</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
              title="ปิดหน้าต่าง (Esc)"
              aria-label="ปิดหน้าต่าง PDF"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Embedded PDF / Google Drive Preview */}
        <div className="flex-1 bg-slate-100 dark:bg-[#0d0d10] relative">
          {viewer.canEmbed ? (
            <>
              {isLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-100/90 dark:bg-[#0d0d10]/90 text-slate-600 dark:text-slate-300 pointer-events-none">
                  <Loader2 className="h-6 w-6 animate-spin text-[#d62839]" />
                  <span className="text-xs font-medium">กำลังโหลดเอกสารต้นฉบับ...</span>
                </div>
              )}
              <iframe
                key={viewer.embedUrl}
                src={viewer.embedUrl}
                title={target.title}
                className="w-full h-full border-0"
                allow="autoplay"
                onLoad={() => setLoadedUrl(viewer.embedUrl)}
              />
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#18181e] border border-slate-200 dark:border-white/10 shadow-sm max-w-md space-y-3">
                <FileText className="h-10 w-10 text-[#d62839] mx-auto" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  เอกสารนี้โฮสต์บนเซิร์ฟเวอร์ภายนอก (HTTP)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  เพื่อความปลอดภัยของเบราว์เซอร์ กรุณากดเปิดไฟล์ต้นฉบับในแท็บใหม่เพื่ออ่านหรือดาวน์โหลดเอกสาร
                </p>
                <a
                  href={viewer.openUrl}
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
        </div>

        {/* Subtle Footer Fallback */}
        <div className="px-4 sm:px-6 py-2.5 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#18181e] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            หากเบราว์เซอร์บนมือถือไม่แสดงไฟล์ในกรอบ สามารถกด &ldquo;เปิดแท็บใหม่&rdquo;
            {viewer.downloadUrl ? " หรือ \"ดาวน์โหลด PDF\"" : ""} เพื่อเปิดอ่านได้ทันที
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-600 dark:text-slate-300 font-medium hover:underline"
          >
            ปิดหน้าต่าง (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
