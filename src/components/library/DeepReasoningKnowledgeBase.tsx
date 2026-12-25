"use client";

import { useState, useMemo } from "react";
import {
  Brain,
  Scale,
  FileText,
  ExternalLink,
  Copy,
  Check,
  ShieldAlert,
  BookOpen,
  Layers,
  Search,
  ChevronDown,
  ChevronUp,
  Users,
} from "lucide-react";
import rawKb from "@/data/analysis/deep-reasoning-kb.json";
import type { DeepReasoningKb, DeepReasoningDoctrine } from "@/lib/analysis/deepReasoningData.mjs";

const kb = rawKb as unknown as DeepReasoningKb;

export default function DeepReasoningKnowledgeBase() {
  const [query, setQuery] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedLawMap, setExpandedLawMap] = useState<Record<string, boolean>>({});
  const [showTemplate, setShowTemplate] = useState(true);
  const [showRefCase, setShowRefCase] = useState(true);

  const filteredDoctrines = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return kb.doctrines || [];
    return (kb.doctrines || []).filter((d) => {
      const hay = [
        d.code,
        d.title,
        d.shortTitle,
        d.category,
        d.issueSummary,
        d.coreThesis,
        ...(d.keywords || []),
        ...(d.statutoryHierarchy || []).map((s) => `${s.actTitle} ${s.sections.map((x) => `${x.section} ${x.summary}`).join(" ")}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [query]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const toggleLaw = (id: string) => {
    setExpandedLawMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderDoctrine = (doctrine: DeepReasoningDoctrine) => {
    const fullTwoPara = `${doctrine.decisionTemplates.paragraph1_law}\n\n${doctrine.decisionTemplates.paragraph2_analysis}`;
    return (
      <article
        key={doctrine.id}
        className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#121215] shadow-sm overflow-hidden"
      >
        {/* Doctrine Header */}
        <div className="p-5 sm:p-6 border-b border-slate-200/80 dark:border-white/10 bg-gradient-to-r from-[#7B1120]/[0.04] via-transparent to-amber-500/[0.04]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[#7B1120] text-white">
                <Brain className="h-3.5 w-3.5" />
                {doctrine.code}
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                ยืนยันตัวบทฉบับจริงแล้ว · {doctrine.verifiedDate}
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300">
                {doctrine.category}
              </span>
            </div>

            {doctrine.combinedPdfUrl ? (
              <a
                href={doctrine.combinedPdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="รวมกฎหมายทั่วไป ๔ ฉบับ (แยก พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และ กฎ ก.ตร. แต่งตั้งฯ พ.ศ. ๒๕๖๗ ออกเป็นไฟล์รายฉบับด้านล่าง)"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#7B1120] hover:bg-[#610d19] text-white shadow-sm transition-colors"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>
                  {doctrine.combinedPdfLabel ||
                    `เปิด PDF รวมกฎหมายทั่วไป ๔ ฉบับ (${doctrine.combinedPdfPages || 0} หน้า)`}
                </span>
                <ExternalLink className="h-3 w-3 opacity-80" />
              </a>
            ) : null}
          </div>

          <h2 className="mt-3 text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug">
            {doctrine.title}
          </h2>

          <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 p-3.5">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                ประเด็นข้อพิพาท / คำร้องทุกข์
              </div>
              <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                {doctrine.issueSummary}
              </p>
            </div>
            <div className="rounded-xl bg-[#7B1120]/[0.04] dark:bg-red-950/20 border border-[#7B1120]/20 dark:border-red-900/40 p-3.5">
              <div className="text-xs font-bold text-[#7B1120] dark:text-red-300 uppercase tracking-wide">
                แก่นตรรกะการวินิจฉัย (Core Legal Thesis)
              </div>
              <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                {doctrine.coreThesis}
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* 4 Reasoning Pillars */}
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Layers className="h-4 w-4 text-[#7B1120] dark:text-red-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                โครงสร้างการคิดวิเคราะห์ ๔ เสาหลัก (Reasoning Pillars)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {doctrine.reasoningPillars.map((p) => (
                <div
                  key={p.pillar}
                  className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="shrink-0 w-6 h-6 rounded-full bg-[#7B1120] text-white text-xs font-bold flex items-center justify-center mt-0.5">
                      {p.pillar}
                    </span>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {p.title}
                      </h4>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {p.statutes.map((st) => (
                          <span
                            key={st}
                            className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-white/10 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200 font-medium"
                          >
                            {st}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {p.logic}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Statutory Hierarchy + Official PDF Links */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#7B1120] dark:text-red-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  ชุดกฎหมายเรียงตามลำดับศักดิ์และมาตรา พร้อม PDF ฉบับจริงคัดหน้า ({doctrine.statutoryHierarchy.length} ฉบับ)
                </h3>
              </div>
            </div>

            <div className="space-y-2.5">
              {doctrine.statutoryHierarchy.map((law) => {
                const isOpen = !!expandedLawMap[law.actId];
                return (
                  <div
                    key={law.actId}
                    className="rounded-xl border border-slate-200/80 dark:border-white/10 overflow-hidden bg-white dark:bg-white/[0.02]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/80 dark:bg-white/[0.03]">
                      <button
                        type="button"
                        onClick={() => toggleLaw(law.actId)}
                        className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                      >
                        <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-white/10 text-slate-800 dark:text-slate-200">
                          ศักดิ์ที่ {law.rank} · {law.hierarchyLevel}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {law.actTitle}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                          {law.extractedPages}
                        </span>
                        {law.pdfUrl ? (
                          <a
                            href={law.pdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 text-[#7B1120] dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>PDF ฉบับจริง</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                            อ้างอิงราชกิจจาฯ / กค.
                          </span>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="px-4 py-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          แหล่งต้นฉบับ: {law.officialSource} · {law.extractedPages}
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-white/5">
                          {law.sections.map((sec) => (
                            <div key={sec.section} className="py-2 first:pt-1 last:pb-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-[#7B1120] dark:text-red-300">
                                  {sec.section}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  (หน้า {sec.page})
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                                {sec.summary}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2-Paragraph Decision Template */}
          <section className="rounded-xl border border-slate-200/80 dark:border-white/10 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50 dark:bg-white/[0.04] border-b border-slate-200/80 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowTemplate((v) => !v)}
                className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"
              >
                <BookOpen className="h-4 w-4 text-[#7B1120] dark:text-red-400" />
                <span>แม่แบบบทความคำวินิจฉัย ๒ พารากราฟ (พิเคราะห์แล้วเห็นว่า / พิจารณาแล้วเห็นว่า)</span>
                {showTemplate ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => copyText(`${doctrine.id}-p1`, doctrine.decisionTemplates.paragraph1_law)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/15"
                >
                  {copiedKey === `${doctrine.id}-p1` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>คัดลอกพารากราฟ ๑</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText(`${doctrine.id}-p2`, doctrine.decisionTemplates.paragraph2_analysis)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/15"
                >
                  {copiedKey === `${doctrine.id}-p2` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>คัดลอกพารากราฟ ๒</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText(`${doctrine.id}-all`, fullTwoPara)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#7B1120] text-white hover:bg-[#610d19]"
                >
                  {copiedKey === `${doctrine.id}-all` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>คัดลอกทั้งหมด</span>
                </button>
              </div>
            </div>

            {showTemplate && (
              <div className="p-4 sm:p-5 space-y-4 bg-white dark:bg-[#121215]">
                <div>
                  <div className="text-xs font-bold text-[#7B1120] dark:text-red-300 mb-1.5">
                    พารากราฟที่ ๑ · วางหลักกฎหมายเรียงตามศักดิ์และมาตรา
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-7 indent-8 whitespace-pre-wrap">
                    {doctrine.decisionTemplates.paragraph1_law}
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-100 dark:border-white/10">
                  <div className="text-xs font-bold text-[#7B1120] dark:text-red-300 mb-1.5">
                    พารากราฟที่ ๒ · วิเคราะห์ประเด็นปรับข้อเท็จจริงและอธิบายเหตุผลทางศาลอย่างเป็นกลาง
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-7 indent-8 whitespace-pre-wrap">
                    {doctrine.decisionTemplates.paragraph2_analysis}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Risk Checks */}
          <section>
            <div className="flex items-center gap-2 mb-3">
              <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                ข้อพึงระวังและการปิดช่องโหว่สำนวน (Risk Checks)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {doctrine.riskChecks.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/20 p-3.5"
                >
                  <span
                    className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      r.severity === "HIGH"
                        ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                    }`}
                  >
                    ความสำคัญ: {r.severity === "HIGH" ? "สูงมาก" : "ปานกลาง"}
                  </span>
                  <h4 className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                    {r.title}
                  </h4>
                  <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {r.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Reference Case Structure */}
          {doctrine.referenceCaseData && (
            <section className="rounded-xl border border-slate-200/80 dark:border-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRefCase((v) => !v)}
                className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50 dark:bg-white/[0.04] text-left"
              >
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {doctrine.referenceCaseData.title}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 font-semibold">
                    reference_only
                  </span>
                </div>
                {showRefCase ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
              </button>

              {showRefCase && (
                <div className="p-4 space-y-3 bg-white dark:bg-[#121215] border-t border-slate-200/80 dark:border-white/10">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {doctrine.referenceCaseData.disclaimer} · รอง ผบ.ตร. ทั้งหมด {doctrine.referenceCaseData.totalDeputyCommissioners} ท่าน + จตช. {doctrine.referenceCaseData.totalInspectorGenerals} ท่าน · แคนดิเดตตาม ม.๗๗ (๑) จำนวน {doctrine.referenceCaseData.totalEligibleCandidates} ท่าน · {doctrine.referenceCaseData.krtVote}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3 font-semibold">ลำดับอาวุโส</th>
                          <th className="py-2 pr-3 font-semibold">ยศ-ชื่อ-สกุล</th>
                          <th className="py-2 pr-3 font-semibold">ตำแหน่งขณะคัดเลือก</th>
                          <th className="py-2 pr-3 font-semibold">เกษียณ พ.ศ.</th>
                          <th className="py-2 font-semibold">สถานะ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {doctrine.referenceCaseData.candidates.map((c) => (
                          <tr key={c.name} className={c.selected ? "bg-emerald-50/60 dark:bg-emerald-950/20" : ""}>
                            <td className="py-2 pr-3 font-semibold text-slate-800 dark:text-slate-200">อันดับ {c.seniorityOrder}</td>
                            <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">{c.name}</td>
                            <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{c.positionAtSelection}</td>
                            <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{c.retirementYearBE}</td>
                            <td className="py-2">
                              {c.selected ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                  ได้รับมติ ก.ตร. เป็น ผบ.ตร. คนที่ ๑๖
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400 text-xs">แคนดิเดต</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {doctrine.referenceCaseData.retiringDeputiesNotEligible.map((r) => (
                          <tr key={r.name} className="text-slate-500 dark:text-slate-400">
                            <td className="py-2 pr-3">—</td>
                            <td className="py-2 pr-3">{r.name}</td>
                            <td className="py-2 pr-3">{r.position}</td>
                            <td className="py-2 pr-3">{r.retirementYearBE}</td>
                            <td className="py-2 text-xs">{r.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-5">
      {/* Methodology Banner */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#121215] p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="h-5 w-5 text-[#7B1120] dark:text-red-400" />
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                {kb.title}
              </h2>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {kb.subtitle} · อัปเดต {kb.updatedAt} · เชื่อมตรงเข้าสู่ระบบวิเคราะห์ AI (/analysis) และถาม-ตอบกฎหมาย (/legal-qa) อัตโนมัติ
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นแนวคิด, มาตรา (เช่น ม.๗๘, ม.๙๐, ม.๗๙, CGIA)..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7B1120]/30"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          {kb.methodology.stages.map((st) => (
            <div
              key={st.stage}
              className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 p-3"
            >
              <div className="text-xs font-bold text-[#7B1120] dark:text-red-300">
                ขั้นที่ {st.stage} · {st.openingPhrase}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {st.purpose}
              </p>
            </div>
          ))}
        </div>

        {kb.methodology.decisionStructure8Stages && kb.methodology.decisionStructure8Stages.length > 0 && (
          <div className="mt-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.02] border border-slate-200/70 dark:border-white/10 p-3.5">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
              โครงสร้างการจัดทำคำวินิจฉัยทางการ ก.พ.ค.ตร. (๘ ขั้นตอนมาตรฐาน)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {kb.methodology.decisionStructure8Stages.map((step) => (
                <div
                  key={step}
                  className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 bg-white dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10 rounded-lg p-2"
                >
                  {step}
                </div>
              ))}
            </div>
          </div>
        )}

        {kb.methodology.judicialStyleRules && (
          <div className="mt-3 rounded-xl bg-[#7B1120]/[0.03] dark:bg-red-950/20 border border-[#7B1120]/20 dark:border-red-900/40 p-3.5">
            <div className="text-xs font-bold text-[#7B1120] dark:text-red-300">
              มาตรฐานถ้อยคำทางศาลและความเป็นกลาง (Judicial Neutrality Standard)
            </div>
            <p className="mt-1 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {kb.methodology.judicialStyleRules.principle}
            </p>
            <div className="mt-2.5 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-white dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 p-2.5">
                <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300 mb-1">
                  ถ้อยคำที่ควรหลีกเลี่ยงและแนวทางปรับแก้
                </div>
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                  {kb.methodology.judicialStyleRules.avoidTerms.map((term) => (
                    <li key={term}>{term}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg bg-white dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 p-2.5">
                <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 mb-1">
                  รูปแบบเชื่อมความและอธิบายเหตุผลทางศาลที่แนะนำ
                </div>
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                  {kb.methodology.judicialStyleRules.preferredTransitions.map((tr) => (
                    <li key={tr}>{tr}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Doctrines List */}
      {filteredDoctrines.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center text-sm text-slate-500">
          ไม่พบฐานคิดวิเคราะห์เชิงลึกที่ตรงกับคำค้น “{query}”
        </div>
      ) : (
        <div className="space-y-6">{filteredDoctrines.map(renderDoctrine)}</div>
      )}
    </div>
  );
}
