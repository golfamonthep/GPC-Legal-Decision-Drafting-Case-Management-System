"use client";

import { useState, useMemo, useTransition } from "react";
import {
  BookOpen,
  ExternalLink,
  Edit2,
  AlertCircle,
  Database,
  Loader2,
  Trash2,
  Cpu,
  Scale,
  FileCheck2,
  ScanText,
  Brain,
} from "lucide-react";
import dynamic from "next/dynamic";
import LegalSourceForm from "./LegalSourceForm";
import { ingestLegalSource, deleteChunks } from "./actions";
import { generateAllMissingEmbeddings } from "./actions/embedding";
import PoliceLawCatalog from "@/components/library/PoliceLawCatalog";

const PoliceWorkerRegulations = dynamic(
  () => import("@/components/library/PoliceWorkerRegulations"),
  {
    loading: () => (
      <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-[#121215]/80 p-8 text-center text-slate-500 animate-pulse">
        กำลังโหลดระเบียบและคำสั่ง ตร....
      </div>
    ),
  }
);

const DocumentOcrWorkbench = dynamic(
  () => import("@/components/library/DocumentOcrWorkbench"),
  {
    loading: () => (
      <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-[#121215]/80 p-8 text-center text-slate-500 animate-pulse">
        กำลังโหลดระบบถอดข้อความ OCR...
      </div>
    ),
  }
);

const DeepReasoningKnowledgeBase = dynamic(
  () => import("@/components/library/DeepReasoningKnowledgeBase"),
  {
    loading: () => (
      <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-[#121215]/80 p-8 text-center text-slate-500 animate-pulse">
        กำลังโหลดฐานคิดวิเคราะห์เชิงลึก ก.พ.ค.ตร....
      </div>
    ),
  }
);

interface LibraryClientProps {
  initialResources: any[];
  lawStats?: { totalActs: number; activeActs: number; totalSections: number };
  initialActId?: string | null;
  initialTab?: "catalog" | "regulations" | "deep-reasoning" | "ocr" | "archive";
  initialQuery?: string;
}

export default function LibraryClient({
  initialResources,
  lawStats = { totalActs: 40, activeActs: 38, totalSections: 2422 },
  initialActId = null,
  initialTab = "catalog",
  initialQuery = "",
}: LibraryClientProps) {
  const [activeTab, setActiveTab] = useState<"catalog" | "regulations" | "deep-reasoning" | "ocr" | "archive">(initialTab);
  const [selectedActFromLink, setSelectedActFromLink] = useState<string | null>(initialActId);
  const [resources, setResources] = useState(initialResources || []);
  const [editingSource, setEditingSource] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isPending, startTransition] = useTransition();
  const [ingestingId, setIngestingId] = useState<string | null>(null);
  const [isGeneratingEmbeddings, setIsGeneratingEmbeddings] = useState(false);

  const [filters, setFilters] = useState({
    documentType: "",
    year: "",
    caseType: "",
    decisionResult: "",
    sourceStatus: "",
  });

  const filteredResources = useMemo(() => {
    return resources.filter((r) => {
      const query = searchQuery.toLowerCase();
      const matchSearch =
        !query ||
        r.title.toLowerCase().includes(query) ||
        (r.issueTags && r.issueTags.some((tag: string) => tag.toLowerCase().includes(query)));

      const matchDocType = !filters.documentType || r.documentType === filters.documentType;
      const matchYear = !filters.year || r.year?.toString() === filters.year;
      const matchCaseType = !filters.caseType || r.caseType === filters.caseType;
      const matchDecision = !filters.decisionResult || r.decisionResult === filters.decisionResult;
      const matchStatus = !filters.sourceStatus || r.sourceStatus === filters.sourceStatus;

      return matchSearch && matchDocType && matchYear && matchCaseType && matchDecision && matchStatus;
    });
  }, [resources, searchQuery, filters]);

  const uniqueYears = Array.from(new Set(resources.map((r) => r.year).filter(Boolean))).sort();
  const uniqueDocTypes = Array.from(new Set(resources.map((r) => r.documentType).filter(Boolean)));
  const uniqueCaseTypes = Array.from(new Set(resources.map((r) => r.caseType).filter(Boolean)));
  const uniqueResults = Array.from(new Set(resources.map((r) => r.decisionResult).filter(Boolean)));
  const uniqueStatuses = Array.from(new Set(resources.map((r) => r.sourceStatus).filter(Boolean)));

  const handleUpdate = (updated: any) => {
    setResources(resources.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
  };

  const handleIngest = async (id: string) => {
    if (!confirm("ยืนยันการนำเข้าข้อมูลเพื่อสร้าง Chunks หรือไม่?")) return;
    setIngestingId(id);
    startTransition(async () => {
      try {
        await ingestLegalSource(id, "user-id-placeholder");
        alert("นำเข้าข้อมูลสำเร็จ");
      } catch (err: any) {
        alert("เกิดข้อผิดพลาด: " + err.message);
      } finally {
        setIngestingId(null);
      }
    });
  };

  const handleDeleteChunks = async (id: string) => {
    if (!confirm("คุณต้องการลบ Chunks และล้างข้อมูลการนำเข้าใช่หรือไม่?")) return;
    startTransition(async () => {
      try {
        await deleteChunks(id, "user-id-placeholder");
        alert("ลบข้อมูล Chunks สำเร็จ");
      } catch (err: any) {
        alert("เกิดข้อผิดพลาด: " + err.message);
      }
    });
  };

  const handleGenerateAllEmbeddings = async () => {
    if (!confirm("ยืนยันการสร้าง Embeddings สำหรับ Chunks ทั้งหมดที่ยังไม่มี Embeddings หรือไม่?")) return;
    setIsGeneratingEmbeddings(true);
    try {
      const res = await generateAllMissingEmbeddings("user-id-placeholder");
      if (res.success) {
        alert(`สร้าง Embeddings สำเร็จจำนวน ${res.count} chunks`);
      } else {
        alert("เกิดข้อผิดพลาด: " + res.error);
      }
    } catch (err: any) {
      alert("เกิดข้อผิดพลาด: " + err.message);
    } finally {
      setIsGeneratingEmbeddings(false);
    }
  };

  const handleOpenActInCatalog = (actId: string) => {
    setSelectedActFromLink(actId);
    setActiveTab("catalog");
  };

  return (
    <div className="py-6 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
      {/* Clean Minimal Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            คลังความรู้กฎหมาย
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            สืบค้นและเลือกตัวบทกฎหมายตำรวจสำหรับงานอุทธรณ์ (วินัย) และร้องทุกข์ (แต่งตั้ง) ก.พ.ค.ตร. พร้อมส่งเข้าส่วนวิเคราะห์ได้ทันที
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 dark:bg-white/5 dark:text-slate-300 border border-slate-200/80 dark:border-white/10">
            {lawStats.totalActs} ฉบับ · {lawStats.totalSections.toLocaleString()} มาตรา/ข้อ
          </span>
          {activeTab === "archive" && (
            <button
              type="button"
              onClick={handleGenerateAllEmbeddings}
              disabled={isGeneratingEmbeddings}
              className="flex items-center gap-1.5 rounded-lg bg-[#d62839] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              {isGeneratingEmbeddings ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
              <span>Generate Embeddings</span>
            </button>
          )}
        </div>
      </div>

      {/* Clean Compact Navigation Tabs */}
      <div className="mt-4 flex overflow-x-auto border-b border-slate-200/80 dark:border-white/10 gap-1 sm:gap-6 scrollbar-none">
        <button
          type="button"
          onClick={() => setActiveTab("catalog")}
          className={`pb-3 px-2 text-sm font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
            activeTab === "catalog"
              ? "border-[#d62839] text-[#d62839] dark:text-red-400 dark:border-red-500"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <Scale className="h-4 w-4 shrink-0" />
          <span>คลังตัวบทกฎหมาย</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-medium">
            {lawStats.totalActs} ฉบับ
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("regulations")}
          className={`pb-3 px-2 text-sm font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
            activeTab === "regulations"
              ? "border-[#d62839] text-[#d62839] dark:text-red-400 dark:border-red-500"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <FileCheck2 className="h-4 w-4 shrink-0" />
          <span>ระเบียบและคำสั่ง ตร.</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold">
            อัปเดต ๒๕๖๙
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("deep-reasoning")}
          className={`pb-3 px-2 text-sm font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
            activeTab === "deep-reasoning"
              ? "border-[#d62839] text-[#d62839] dark:text-red-400 dark:border-red-500"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <Brain className="h-4 w-4 shrink-0" />
          <span>ฐานคิดวิเคราะห์เชิงลึก</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-[#7B1120] dark:text-red-300 font-semibold">
            Deep Learning
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ocr")}
          className={`pb-3 px-2 text-sm font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
            activeTab === "ocr"
              ? "border-[#d62839] text-[#d62839] dark:text-red-400 dark:border-red-500"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <ScanText className="h-4 w-4 shrink-0" />
          <span>ถอดข้อความ OCR</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("archive")}
          className={`pb-3 px-2 text-sm font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors ${
            activeTab === "archive"
              ? "border-[#d62839] text-[#d62839] dark:text-red-400 dark:border-red-500"
              : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>คำวินิจฉัยและเอกสารอ้างอิง</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-medium">
            {resources.length}
          </span>
        </button>
      </div>

      {/* Content Area */}
      {activeTab === "catalog" ? (
        <div className="mt-5">
          <PoliceLawCatalog initialActId={selectedActFromLink} initialQuery={initialQuery} />
        </div>
      ) : activeTab === "regulations" ? (
        <div className="mt-5">
          <PoliceWorkerRegulations onOpenCatalogAct={handleOpenActInCatalog} />
        </div>
      ) : activeTab === "deep-reasoning" ? (
        <div className="mt-5">
          <DeepReasoningKnowledgeBase />
        </div>
      ) : activeTab === "ocr" ? (
        <div className="mt-5">
          <DocumentOcrWorkbench />
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-[#121215] p-5 rounded-xl shadow-sm border border-slate-200 dark:border-white/10 space-y-4">
            <div className="flex flex-col md:flex-row gap-4">
              <input
                type="text"
                placeholder="ค้นหาชื่อเรื่อง หรือประเด็นกฎหมายในคลังเอกสาร..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2.5 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <select
                className="rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-red-500"
                value={filters.documentType}
                onChange={(e) => setFilters({ ...filters, documentType: e.target.value })}
              >
                <option value="">ประเภทเอกสาร (ทั้งหมด)</option>
                {uniqueDocTypes.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>

              <select
                className="rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-red-500"
                value={filters.year}
                onChange={(e) => setFilters({ ...filters, year: e.target.value })}
              >
                <option value="">ปี (ทั้งหมด)</option>
                {uniqueYears.map((y) => (
                  <option key={String(y)} value={String(y)}>{y}</option>
                ))}
              </select>

              <select
                className="rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-red-500"
                value={filters.caseType}
                onChange={(e) => setFilters({ ...filters, caseType: e.target.value })}
              >
                <option value="">ประเภทคดี (ทั้งหมด)</option>
                {uniqueCaseTypes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select
                className="rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-red-500"
                value={filters.decisionResult}
                onChange={(e) => setFilters({ ...filters, decisionResult: e.target.value })}
              >
                <option value="">ผลคำวินิจฉัย (ทั้งหมด)</option>
                {uniqueResults.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>

              <select
                className="rounded-lg border border-slate-300 dark:border-white/10 dark:bg-[#18181e] dark:text-white p-2 text-xs shadow-sm focus:outline-none focus:ring-1 focus:ring-red-500"
                value={filters.sourceStatus}
                onChange={(e) => setFilters({ ...filters, sourceStatus: e.target.value })}
              >
                <option value="">สถานะเอกสาร (ทั้งหมด)</option>
                {uniqueStatuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Cards Grid */}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredResources.map((resource) => (
              <div
                key={resource.id}
                className="group relative flex flex-col justify-between rounded-xl bg-white dark:bg-[#121215] p-5 shadow-sm border border-slate-200 dark:border-white/10 hover:border-red-500/60 dark:hover:border-red-500/50 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                      <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                      <span>{resource.documentType || resource.type}</span>
                    </div>
                    <button
                      onClick={() => setEditingSource(resource)}
                      className="text-slate-400 hover:text-red-600 transition-colors p-1"
                      title="แก้ไข Metadata"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {(resource.sourceStatus === "ร่าง" || resource.sourceStatus !== "ใช้งาน") && (
                    <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 text-xs font-medium border border-amber-200 dark:border-amber-900/40">
                      <AlertCircle className="h-3 w-3" />
                      สถานะ: {resource.sourceStatus}
                    </div>
                  )}

                  <h3 className="mt-3 text-sm font-semibold leading-6 text-slate-900 dark:text-white line-clamp-3">
                    {resource.title}
                  </h3>

                  <div className="mt-3 space-y-1">
                    {resource.referenceNumber && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">เลขที่อ้างอิง: {resource.referenceNumber}</p>
                    )}
                    {resource.year && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">ปี พ.ศ.: {resource.year}</p>
                    )}

                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/5">
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">การนำเข้าข้อมูล</span>
                          {resource.ingestionJobs && resource.ingestionJobs.length > 0 && (
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full ${
                                resource.ingestionJobs[0].status === "COMPLETED"
                                  ? "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300"
                                  : resource.ingestionJobs[0].status === "FAILED"
                                    ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                                    : "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                              }`}
                            >
                              {resource.ingestionJobs[0].status}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleIngest(resource.id)}
                            disabled={isPending || ingestingId === resource.id}
                            className="flex-1 inline-flex justify-center items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/40 disabled:opacity-50 transition-colors"
                          >
                            {ingestingId === resource.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Database className="h-3.5 w-3.5" />
                            )}
                            {(resource._count?.documentChunks ?? 0) > 0 ? "Re-ingest" : "Ingest"}
                          </button>

                          {(resource._count?.documentChunks ?? 0) > 0 && (
                            <button
                              onClick={() => handleDeleteChunks(resource.id)}
                              disabled={isPending}
                              className="inline-flex justify-center items-center p-1.5 text-xs font-medium rounded-lg bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300 disabled:opacity-50 transition-colors"
                              title="ลบ Chunks"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {(resource._count?.documentChunks ?? 0) > 0 && (
                          <a
                            href={`/library/${resource.id}/chunks`}
                            className="text-xs text-red-600 hover:text-red-700 dark:text-red-400 flex items-center justify-center mt-1 font-medium"
                          >
                            ดู {resource._count.documentChunks} มาตรา/ข้อ <ExternalLink className="ml-1 h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between">
                  {String(resource.sourceFileUrl || resource.url || "").startsWith("/library?act=") ? (
                    <button
                      type="button"
                      onClick={() => handleOpenActInCatalog(resource.id)}
                      className="flex items-center text-xs font-medium text-red-600 hover:text-red-800 dark:text-red-400"
                    >
                      เปิดอ่านในคลังกฎหมาย
                      <ExternalLink className="ml-1 h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <a
                      href={resource.sourceFileUrl || resource.url || "#"}
                      className="flex items-center text-xs font-medium text-red-600 hover:text-red-800 dark:text-red-400"
                    >
                      อ่านต้นฉบับ
                      <ExternalLink className="ml-1 h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
            {filteredResources.length === 0 && (
              <div className="col-span-full py-12 text-center text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#121215] rounded-xl border border-slate-200 dark:border-white/10 border-dashed">
                ไม่พบข้อมูลเอกสารที่ตรงกับเงื่อนไขการค้นหา
              </div>
            )}
          </div>

          {editingSource && (
            <LegalSourceForm
              source={editingSource}
              onClose={() => setEditingSource(null)}
              onUpdated={handleUpdate}
            />
          )}
        </div>
      )}
    </div>
  );
}
