"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import {
  Search,
  ExternalLink,
  Sparkles,
  Shield,
  Filter,
  AlertCircle,
  BookOpen,
  FileText,
  RefreshCw,
  CheckCircle2,
  Globe,
  ChevronDown,
} from "lucide-react";
import regulationsData from "@/data/thai-law/policeworker-regulations.json";
import LawPdfViewerModal, { LawPdfViewerTarget } from "./LawPdfViewerModal";
import {
  POLICEWORKER_HOME_URL,
  POLICEWORKER_LAWS_URL,
  type PoliceWorkerRegulationItem,
  type PoliceWorkerSyncResult,
} from "@/lib/thai-law/policeworkerLive";

const CATEGORIES = [
  "ทั้งหมด",
  "อัปเดตล่าสุดจากหน้าแรก",
  "วินัยและการร้องทุกข์อุทธรณ์",
  "ก.พ.ค.ตร. และการพิทักษ์ระบบคุณธรรม",
  "การแต่งตั้งและกำลังพล",
  "การมอบอำนาจหน้าที่และโครงสร้างบริหาร",
  "กฎหมาย ระเบียบ ประกาศ ตร.",
  "ระเบียบการตำรวจไม่เกี่ยวกับคดี",
  "ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน",
  "งานสารบรรณและแนวทางปฏิบัติ ตร.",
  "จริยธรรมและจรรยาบรรณตำรวจ",
  "นโยบายและแผนยุทธศาสตร์ ตร.",
];

const POPULAR_SEARCHES = [
  { label: "คำสั่ง ตร. ๕๑๕/๒๕๖๙ (วินัย · NEW)", query: "๕๑๕" },
  { label: "ว ๒๔๕๖ รอง ผบก.-สว. (NEW)", query: "ว ๒๔๕๖" },
  { label: "วินัย 2569 (NEW)", query: "วินัย" },
  { label: "พ.ร.บ.ตำรวจแห่งชาติ 2565", query: "ตำรวจแห่งชาติ" },
  { label: "คำสั่ง ตร. 424/2569", query: "๔๒๔" },
  { label: "นโยบาย ผบ.ตร. 2570", query: "นโยบาย" },
  { label: "ก.พ.ค.ตร.", query: "ก.พ.ค.ตร." },
  { label: "แต่งตั้ง", query: "แต่งตั้ง" },
  { label: "ป.อาญา / สอบสวน", query: "อาญา" },
];

const PAGE_STEP = 36;

export default function PoliceWorkerRegulations({
  onOpenCatalogAct,
}: {
  onOpenCatalogAct?: (actId: string) => void;
}) {
  const [items, setItems] = useState<PoliceWorkerRegulationItem[]>(
    regulationsData as PoliceWorkerRegulationItem[]
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ทั้งหมด");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [onlyNew, setOnlyNew] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [pdfTarget, setPdfTarget] = useState<LawPdfViewerTarget | null>(null);

  // Live sync status with policeworker.one
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMeta, setSyncMeta] = useState<{
    source: "live" | "snapshot";
    fetchedAt?: string;
    pagesSynced?: number;
    totalPages?: number;
    error?: string | null;
  }>({ source: "snapshot" });

  const syncFromPoliceWorker = useCallback(async (forceRefresh = false) => {
    setIsSyncing(true);
    try {
      const endpoint = forceRefresh
        ? "/api/thai-law/policeworker?refresh=1"
        : "/api/thai-law/policeworker";
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as PoliceWorkerSyncResult;
      if (Array.isArray(data.items) && data.items.length > 0) {
        setItems(data.items);
        setSyncMeta({
          source: data.source,
          fetchedAt: data.fetchedAt,
          pagesSynced: data.pagesSynced,
          totalPages: data.totalPages,
          error: null,
        });
      }
    } catch {
      setSyncMeta((prev) => ({
        ...prev,
        error: "ใช้ฐานข้อมูลสำรองล่าสุด (ไม่สามารถติดต่อ policeworker.one ชั่วคราว)",
      }));
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    void syncFromPoliceWorker(false);
  }, [syncFromPoliceWorker]);

  const availableYears = useMemo(() => {
    return Array.from(new Set(items.map((i) => i.year)))
      .filter(Boolean)
      .sort((a, b) => b - a);
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedCategory !== "ทั้งหมด" && item.category !== selectedCategory) {
        return false;
      }
      if (selectedYear !== "all" && item.year !== parseInt(selectedYear, 10)) {
        return false;
      }
      if (onlyNew && !item.isNew) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inTitle = item.title.toLowerCase().includes(q);
        const inSummary = item.summary.toLowerCase().includes(q);
        const inCategory = item.category.toLowerCase().includes(q);
        const inYear = item.year.toString().includes(q);
        const inBadge = item.badgeText ? item.badgeText.toLowerCase().includes(q) : false;
        return inTitle || inSummary || inCategory || inYear || inBadge;
      }
      return true;
    });
  }, [items, selectedCategory, selectedYear, onlyNew, searchQuery]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const formattedSyncTime = useMemo(() => {
    if (!syncMeta.fetchedAt) return null;
    try {
      return new Date(syncMeta.fetchedAt).toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return null;
    }
  }, [syncMeta.fetchedAt]);

  const handleOpenPreview = (item: PoliceWorkerRegulationItem) => {
    setPdfTarget({
      title: item.title,
      subtitle: `${item.category} · ปี พ.ศ. ${item.year}`,
      pdfUrl: item.sourceUrl,
      source: item.authority || "สำนักงานตำรวจแห่งชาติ / PoliceWorker.one",
    });
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner with Live Sync Controls */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-50/80 via-slate-50 to-red-50/40 dark:from-slate-900 dark:via-indigo-950/70 dark:to-slate-900 p-6 md:p-7 text-slate-900 dark:text-white shadow-sm border border-indigo-200/80 dark:border-indigo-900/40">
        <div className="absolute -right-12 -top-12 h-64 w-64 rounded-full bg-indigo-600/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-xs font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {syncMeta.source === "live"
                  ? `ซิงค์สดจาก PoliceWorker.one (${syncMeta.pagesSynced}/${syncMeta.totalPages} หมวด${formattedSyncTime ? ` · ${formattedSyncTime} น.` : ""})`
                  : "เชื่อมโยง PoliceWorker.one อัตโนมัติ (เปิด PDF ในหน้าเว็บได้ทันที)"}
              </span>
              {syncMeta.error && (
                <span className="text-[11px] text-amber-700 dark:text-amber-300">
                  {syncMeta.error}
                </span>
              )}
            </div>

            <h2 className="text-xl md:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              คลังกฎหมาย ระเบียบ ประกาศ และคำสั่ง ตร. (ดึงสดจาก PoliceWorker.one)
            </h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
              รวบรวมเอกสารและไฟล์ PDF กฎหมาย ตร. ทุกหมวดงานรวม{" "}
              <strong className="text-indigo-700 dark:text-indigo-300">
                {items.length.toLocaleString()} ฉบับ
              </strong>{" "}
              อัปเดตตรงจาก{" "}
              <a
                href={POLICEWORKER_LAWS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900"
              >
                policeworker.one/กฎหมายระเบียบประกาศ
              </a>{" "}
              และ{" "}
              <a
                href={POLICEWORKER_HOME_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900"
              >
                หน้าแรก
              </a>{" "}
              พร้อมเปิดอ่านและดาวน์โหลดไฟล์ PDF ได้ทันที
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void syncFromPoliceWorker(true)}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#d62839] hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
              <span>{isSyncing ? "กำลังซิงค์ล่าสุด..." : "ซิงค์อัปเดตล่าสุด"}</span>
            </button>

            <a
              href={POLICEWORKER_LAWS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/15 text-xs font-semibold transition-colors"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>หน้ากฎหมาย ตร.</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>

            <a
              href={POLICEWORKER_HOME_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/15 text-xs font-semibold transition-colors"
            >
              <span>หน้าแรก PoliceWorker</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              placeholder="ค้นหาชื่อกฎหมาย, ระเบียบ, คำสั่ง ตร., วินัย 2569, เลขที่คำสั่ง, พ.ร.บ. ..."
              className="w-full pl-11 pr-14 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setVisibleCount(PAGE_STEP);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                ล้าง
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="all">ทุกปี พ.ศ.</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  ปี พ.ศ. {yr}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setOnlyNew(!onlyNew);
                setVisibleCount(PAGE_STEP);
              }}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border ${
                onlyNew
                  ? "bg-amber-500 text-white border-amber-600 shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              เฉพาะประกาศล่าสุด (NEW)
            </button>
          </div>
        </div>

        {/* Popular chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/60">
          <span className="text-xs text-slate-400 font-medium mr-1 flex items-center gap-1">
            <Filter className="h-3 w-3" /> ยอดนิยม:
          </span>
          {POPULAR_SEARCHES.map((item) => (
            <button
              type="button"
              key={item.label}
              onClick={() => {
                setSearchQuery(item.query);
                setSelectedCategory("ทั้งหมด");
                setVisibleCount(PAGE_STEP);
              }}
              className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap gap-1.5 pt-2">
          {CATEGORIES.map((cat) => {
            const isActive = selectedCategory === cat;
            return (
              <button
                type="button"
                key={cat}
                onClick={() => {
                  setSelectedCategory(cat);
                  setVisibleCount(PAGE_STEP);
                }}
                className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-all ${
                  isActive
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                    : "bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
        <span>
          พบกฎหมาย/ระเบียบ/คำสั่ง{" "}
          <strong className="text-slate-900 dark:text-slate-200 font-bold">
            {filteredItems.length.toLocaleString()}
          </strong>{" "}
          ฉบับ (แสดง {displayedItems.length.toLocaleString()} ฉบับ)
        </span>
        <span>แหล่งข้อมูล: สำนักงานตำรวจแห่งชาติ / PoliceWorker.one (เปิดดูไฟล์ PDF ในหน้าเว็บได้ทันที)</span>
      </div>

      {/* Regulation Grid / Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {displayedItems.map((item) => {
          const isInternalCatalogAct = item.sourceUrl.startsWith("/library?act=");
          return (
            <div
              key={item.id}
              className={`rounded-2xl p-5 border transition-all duration-200 flex flex-col justify-between bg-white dark:bg-slate-900 shadow-sm hover:shadow-md ${
                item.isNew
                  ? "border-amber-400/60 dark:border-amber-500/40 hover:border-amber-500 ring-1 ring-amber-400/20"
                  : "border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700"
              }`}
            >
              <div className="space-y-3">
                {/* Badges Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {item.isNew && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                        <Sparkles className="h-3 w-3" />
                        {item.badgeText || "NEW"}
                      </span>
                    )}
                    {item.category.includes("ก.พ.ค.ตร.") && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                        <Shield className="h-3 w-3" />
                        ก.พ.ค.ตร.
                      </span>
                    )}
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                      ปี พ.ศ. {item.year}
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 truncate max-w-[130px]">
                    {item.category.split(" ")[0]}
                  </span>
                </div>

                {/* Title */}
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm leading-snug line-clamp-3">
                  {item.title}
                </h3>

                {/* Summary */}
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                  {item.summary}
                </p>
              </div>

              {/* Card Footer / Action Buttons */}
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 truncate">
                  {item.authority || "สำนักงานตำรวจแห่งชาติ"}
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isInternalCatalogAct && onOpenCatalogAct ? (
                    <button
                      type="button"
                      onClick={() => onOpenCatalogAct(item.sourceUrl.replace("/library?act=", ""))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#d62839] hover:bg-red-700 text-white text-xs font-semibold transition-colors"
                    >
                      <BookOpen className="h-3 w-3" />
                      <span>เปิดอ่านครบทุกข้อ</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors"
                        title="เปิดดูไฟล์ PDF ในหน้าต่างนี้ทันที"
                      >
                        <FileText className="h-3 w-3" />
                        <span>เปิดดู PDF</span>
                      </button>
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors"
                        title="เปิดต้นฉบับในแท็บใหม่"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Load More / Show All */}
      {filteredItems.length > displayedItems.length && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_STEP)}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-sm transition-colors"
          >
            <ChevronDown className="h-4 w-4" />
            <span>
              แสดงเพิ่มอีก {Math.min(PAGE_STEP, filteredItems.length - displayedItems.length)} ฉบับ
            </span>
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount(filteredItems.length)}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            แสดงทั้งหมด ({filteredItems.length.toLocaleString()} ฉบับ)
          </button>
        </div>
      )}

      {filteredItems.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 space-y-3">
          <AlertCircle className="h-10 w-10 text-slate-400 mx-auto" />
          <h4 className="font-bold text-slate-800 dark:text-slate-200">
            ไม่พบระเบียบหรือคำสั่งที่ตรงกับเงื่อนไขการค้นหา
          </h4>
          <p className="text-xs text-slate-500">
            ลองล้างตัวกรองหรือใช้คำค้นหาที่สั้นลง เช่น &ldquo;วินัย&rdquo;, &ldquo;๔๒๔&rdquo;, &ldquo;แต่งตั้ง&rdquo;
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSelectedCategory("ทั้งหมด");
              setSelectedYear("all");
              setOnlyNew(false);
              setVisibleCount(PAGE_STEP);
            }}
            className="mt-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors"
          >
            ล้างตัวกรองทั้งหมด
          </button>
        </div>
      )}

      {/* Embedded PDF / Google Drive Modal */}
      <LawPdfViewerModal target={pdfTarget} onClose={() => setPdfTarget(null)} />
    </div>
  );
}
