"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Scale,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toThaiDigits } from "@/lib/drafter/proofreader";
import {
  DECISION_STAGE_LABELS,
  DECISION_STAGE_ORDER,
  type DecisionStageBlockType,
  type IntakeCase,
  type SynthesisMode,
  type SynthesisSummaryMetadata,
  type VerdictDirection,
} from "@/lib/drafter/types";

interface FreeAiCapabilities {
  geminiEnvConfigured: boolean;
  ollamaConfigured: boolean;
  geminiModel: string;
  ollamaModel: string;
}

interface AdminSynthesisPanelProps {
  caseData: IntakeCase;
  freeAi: FreeAiCapabilities;
  disabled?: boolean;
  onSynthesized: (payload: {
    bundle: unknown;
    appliedCount?: number;
    skippedLocked?: string[];
    fallbackNotice?: string;
    summary?: SynthesisSummaryMetadata;
  }) => void;
  onNotify: (text: string, kind?: "info" | "success" | "error") => void;
}

const VERDICT_OPTIONS: Array<{
  value: VerdictDirection;
  label: string;
  desc: string;
}> = [
  {
    value: "neutral",
    label: "วิเคราะห์เป็นกลางก่อน",
    desc: "ชั่งน้ำหนักสองฝ่าย + ชี้จุดหลักฐานที่ขาด",
  },
  {
    value: "remedy",
    label: "ตั้งธง: ให้เยียวยา",
    desc: "ให้คู่กรณีแก้ไข/ทบทวนให้ถูกต้องตามระบบคุณธรรม",
  },
  {
    value: "dismiss",
    label: "ตั้งธง: ให้ยกคำร้องทุกข์",
    desc: "ขั้นตอนชอบด้วยกฎหมายและดุลพินิจเหมาะสมแล้ว",
  },
  {
    value: "inadmissible",
    label: "ตั้งธง: ไม่รับคำร้องทุกข์",
    desc: "พ้นกำหนด ๓๐ วัน หรือไม่อยู่ในเขตอำนาจ",
  },
];

export default function AdminSynthesisPanel({
  caseData,
  freeAi,
  disabled = false,
  onSynthesized,
  onNotify,
}: AdminSynthesisPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [verdictDirection, setVerdictDirection] = useState<VerdictDirection>(
    caseData.verdictDirection || caseData.lastSynthesisSummary?.verdictDirection || "neutral",
  );
  const [nearRetirement, setNearRetirement] = useState(
    Boolean(caseData.lastSynthesisSummary?.nearRetirement),
  );
  const [mode, setMode] = useState<SynthesisMode>("rule_free");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [customGuidance, setCustomGuidance] = useState(
    caseData.lastSynthesisSummary?.customGuidance || "",
  );
  const [runningStage, setRunningStage] = useState<"all" | DecisionStageBlockType | null>(null);

  const summary = caseData.lastSynthesisSummary;
  const hasRealDecisionBlocks = (caseData.draftBlocks || []).some((b) =>
    (DECISION_STAGE_ORDER as readonly string[]).includes(b.blockType),
  );

  async function runSynthesis(targetStages?: DecisionStageBlockType[]) {
    if (disabled || runningStage) return;
    if (mode === "gemini_free" && !freeAi.geminiEnvConfigured && !geminiApiKey.trim()) {
      onNotify(
        "กรุณากรอก Google Gemini API Key ฟรี (จาก Google AI Studio) หรือเลือกโหมดฐานคิดเชิงลึก 0 บาทออฟไลน์",
        "error",
      );
      return;
    }

    setRunningStage(targetStages?.length === 1 ? targetStages[0] : "all");
    try {
      const res = await fetch(`/api/drafter/cases/${caseData.id}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verdictDirection,
          nearRetirement,
          customGuidance: customGuidance.trim(),
          targetStages: targetStages?.length ? targetStages : undefined,
          mode,
          geminiApiKey: mode === "gemini_free" && geminiApiKey.trim() ? geminiApiKey.trim() : undefined,
          expectedVersion: caseData.version,
          saveToDraft: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `สังเคราะห์คำวินิจฉัยไม่สำเร็จ (HTTP ${res.status})`);
      }

      onSynthesized({
        bundle: data.bundle,
        appliedCount: data.appliedCount,
        skippedLocked: data.skippedLocked,
        fallbackNotice: data.synthesis?.fallbackNotice,
        summary: data.synthesis?.summary,
      });

      const skipped = Array.isArray(data.skippedLocked) ? data.skippedLocked : [];
      if (data.synthesis?.fallbackNotice) {
        onNotify(data.synthesis.fallbackNotice, "info");
      } else if (skipped.length > 0) {
        onNotify(
          `สังเคราะห์ลงร่างแล้ว ${toThaiDigits(String(data.appliedCount || 0))} ส่วน (ข้ามบล็อกที่ล็อกไว้: ${skipped.join(", ")})`,
          "info",
        );
      } else {
        onNotify(
          `สังเคราะห์ร่างคำวินิจฉัย ๘ ขั้นตอนลงฉบับร่างและพรีวิว A4 เรียบร้อยแล้ว (${toThaiDigits(String(data.appliedCount || 0))} ส่วน)`,
          "success",
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "สังเคราะห์คำวินิจฉัยไม่สำเร็จ", "error");
    } finally {
      setRunningStage(null);
    }
  }

  return (
    <div className="exec-card overflow-hidden border-red-200/80">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-red-50/40 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#991b1b] text-white shadow-xs">
            <Scale className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-[#09090b]">
                สังเคราะห์คำวินิจฉัยเรื่องร้องทุกข์ ๘ ขั้นตอน (End-to-End · ฝั่งกรรมการ/แอดมิน)
              </h4>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                ฟรี ๐ บาท
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              นำเอกสาร ๖ กล่องในสำนวน + ฐานคิดเชิงลึก ก.พ.ค.ตร. มาวางโครงสร้างคำวินิจฉัยจริง ๕ ส่วนลงในพรีวิว A4 และ Word (.docx)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {expanded ? (
            <>
              ซ่อนแผง
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              เปิดแผงสังเคราะห์
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 p-5">
          {/* 1. Verdict Direction Flag Picker */}
          <div>
            <div className="mb-2 text-xs font-bold text-slate-800">
              ๑. เลือกแนวทาง / ตั้งธงผลคำวินิจฉัย
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {VERDICT_OPTIONS.map((opt) => {
                const active = verdictDirection === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setVerdictDirection(opt.value)}
                    className={`rounded-2xl border p-3 text-left transition ${
                      active
                        ? "exec-slot-active ring-1 ring-[#b91c1c]/30"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div
                      className={`text-xs font-bold ${
                        active ? "text-[#991b1b]" : "text-slate-900"
                      }`}
                    >
                      {opt.label}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-600">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {verdictDirection === "remedy" && (
              <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-950">
                <input
                  type="checkbox"
                  checked={nearRetirement}
                  onChange={(e) => setNearRetirement(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-400 text-[#991b1b]"
                />
                ผู้ร้องทุกข์ใกล้เกษียณอายุราชการ (เพิ่มแนวทางเยียวยาสิทธิประโยชน์/พิจารณาย้อนหลัง)
              </label>
            )}
          </div>

          {/* 2. Engine Mode (100% Free 0-Baht Options Only) & Custom Guidance */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-bold text-slate-800">
                ๒. โหมดสังเคราะห์ (ฟรี ๐ บาท · ไม่ใช้ API เสียเงิน)
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setMode("rule_free")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                    mode === "rule_free"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div>ฐานคิดเชิงลึกออฟไลน์ (๐ บาท)</div>
                  <div className="text-[10.5px] font-normal text-slate-600">
                    ไม่ต้องใช้คีย์ · ข้อมูลไม่ออกนอกระบบ
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("gemini_free")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                    mode === "gemini_free"
                      ? "border-sky-300 bg-sky-50 text-sky-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div>เกลาด้วย Gemini ฟรี (๐ บาท)</div>
                  <div className="text-[10.5px] font-normal text-slate-600">
                    {freeAi.geminiEnvConfigured
                      ? "พร้อมใช้งาน · ปิดบังชื่อ PII อัตโนมัติ"
                      : "ใส่คีย์ฟรี Google AI Studio · ปิดบังชื่อ PII"}
                  </div>
                </button>
              </div>

              {mode === "gemini_free" && !freeAi.geminiEnvConfigured && (
                <div className="mt-2">
                  <input
                    type="password"
                    aria-label="Google Gemini API Key ฟรี"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder="วาง Google Gemini API Key ฟรี (ไม่เก็บลงฐานข้อมูล)"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="admin-synthesis-guidance"
                className="mb-1.5 block text-xs font-bold text-slate-800"
              >
                ๓. ประเด็นเน้นย้ำเฉพาะคดี (ไม่บังคับ)
              </label>
              <input
                id="admin-synthesis-guidance"
                value={customGuidance}
                onChange={(e) => setCustomGuidance(e.target.value)}
                placeholder="เช่น เน้นประเด็นขอยกเว้นคุณสมบัติ ม.๙๐ ไม่ปรากฏเหตุจำเป็น หรือแยกตอบคำชี้แจงคู่กรณีที่ ๑–๒"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* 3. Primary & Per-Stage Synthesis Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled || Boolean(runningStage)}
                onClick={() => void runSynthesis()}
                className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-bold disabled:opacity-60"
              >
                {runningStage === "all" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {hasRealDecisionBlocks
                  ? "สังเคราะห์ปรับปรุงครบทั้ง ๕ ส่วนคำวินิจฉัย"
                  : "สังเคราะห์คำวินิจฉัยครบ ๕ ส่วนลงฉบับร่าง"}
              </button>

              <span className="text-[11px] text-slate-500">
                (บล็อกที่กดล็อกไว้จะไม่ถูกเขียนทับ)
              </span>
            </div>

            {/* Individual Stage Quick Regenerate */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">สร้างเฉพาะส่วน:</span>
              {DECISION_STAGE_ORDER.map((stage) => (
                <button
                  key={stage}
                  type="button"
                  disabled={disabled || Boolean(runningStage)}
                  onClick={() => void runSynthesis([stage])}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-[#991b1b] disabled:opacity-50"
                >
                  {runningStage === stage && <Loader2 className="h-3 w-3 animate-spin" />}
                  {stage === "established_facts"
                    ? "ข้อเท็จจริงฯ"
                    : stage === "admissibility"
                      ? "เงื่อนไข ๓๐ วัน"
                      : stage === "merit_procedure"
                        ? "ขั้นตอนกฎหมาย"
                        : stage === "merit_discretion"
                          ? "ดุลพินิจ"
                          : DECISION_STAGE_LABELS[stage]}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Latest Synthesis Report (Matched Doctrines, 30-day Clock, Tone Audit, Gaps) */}
          {summary && (
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  ตรวจถ้อยคำทางศาลเป็นกลาง:{" "}
                  {summary.toneWarningCount === 0
                    ? "ผ่าน ๐ จุดเตือน"
                    : `พบ ${toThaiDigits(String(summary.toneWarningCount))} จุด`}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-semibold text-slate-700">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#991b1b]" />
                  กรอบ ๓๐ วัน:{" "}
                  {summary.admissibilityStatus === "pass" && summary.dayDelta !== null
                    ? `ยื่นภายใน ${toThaiDigits(String(summary.dayDelta))} วัน (รับได้)`
                    : summary.admissibilityStatus === "fail_late" && summary.dayDelta !== null
                      ? `ยื่นหลัง ${toThaiDigits(String(summary.dayDelta))} วัน (เกิน ๓๐ วัน)`
                      : "รอตรวจวันทราบคำสั่ง/วันยื่น"}
                </span>
                {summary.matchedDoctrines.map((d) => (
                  <span
                    key={d.code}
                    className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 font-bold text-[#991b1b]"
                  >
                    {d.code}
                  </span>
                ))}
              </div>

              {summary.gaps.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950">
                  <div className="mb-1 flex items-center gap-1 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    จุดที่ควรตรวจสอบหลักฐานเพิ่มเติมในสำนวน ({toThaiDigits(String(summary.gaps.length))} รายการ):
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {summary.gaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
