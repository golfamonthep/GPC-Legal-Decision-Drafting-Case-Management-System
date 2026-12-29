"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Lightbulb,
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
  type DraftReviewNote,
  type IntakeCase,
  type SynthesisMode,
  type SynthesisSummaryMetadata,
  type VerdictDirection,
} from "@/lib/drafter/types";
import ReviewQueue, {
  type GroundedReasoningItem,
  type PreviewStageItem,
} from "./ReviewQueue";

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
    label: "ยังไม่กำหนดธงผล",
    desc: "วางตัวบทและสรุปสองฝ่ายรอชั่งน้ำหนัก",
  },
  {
    value: "remedy",
    label: "แนวทางกรรมการ: ให้เยียวยา",
    desc: "ให้คู่กรณีแก้ไข/ทบทวนให้ถูกต้องตามระบบคุณธรรม",
  },
  {
    value: "dismiss",
    label: "แนวทางกรรมการ: ให้ยกคำร้องทุกข์",
    desc: "ขั้นตอนชอบด้วยกฎหมายและดุลพินิจเหมาะสม",
  },
  {
    value: "inadmissible",
    label: "แนวทางกรรมการ: ไม่รับคำร้องทุกข์",
    desc: "เข้าลักษณะต้องห้ามรับไว้พิจารณาตามข้อ ๔๘",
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
    caseData.committeeDirection?.direction ||
      caseData.verdictDirection ||
      caseData.lastSynthesisSummary?.verdictDirection ||
      "neutral",
  );
  const [nearRetirement, setNearRetirement] = useState(
    Boolean(
      caseData.committeeDirection?.nearRetirement ??
        caseData.lastSynthesisSummary?.nearRetirement,
    ),
  );
  const [mode, setMode] = useState<SynthesisMode>("rule_free");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [customGuidance, setCustomGuidance] = useState(
    caseData.committeeDirection?.note || caseData.lastSynthesisSummary?.customGuidance || "",
  );
  const [runningStage, setRunningStage] = useState<string | null>(null);

  // Preview-first review queue state (saveToDraft: false -> commissioner accepts one by one)
  const [previewStages, setPreviewStages] = useState<PreviewStageItem[]>([]);
  const [previewSummary, setPreviewSummary] = useState<SynthesisSummaryMetadata | undefined>(
    undefined,
  );
  const [reasoningStage, setReasoningStage] = useState<
    Extract<DecisionStageBlockType, "admissibility" | "merit_procedure" | "merit_discretion">
  >("merit_discretion");
  const [reasoningSuggestions, setReasoningSuggestions] = useState<GroundedReasoningItem[]>([]);
  const [rejectedReasoning, setRejectedReasoning] = useState<
    Array<{ title: string; reasons: string[] }>
  >([]);

  const summary = previewSummary || caseData.lastSynthesisSummary;

  async function patchCaseAction(payload: Record<string, unknown>) {
    const res = await fetch(`/api/drafter/cases/${caseData.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, expectedVersion: caseData.version }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `บันทึกไม่สำเร็จ (HTTP ${res.status})`);
    }
    return data;
  }

  async function saveCommitteeDirection(): Promise<boolean> {
    setRunningStage("direction");
    try {
      const data = await patchCaseAction({
        action: "set_committee_direction",
        direction: verdictDirection,
        nearRetirement,
        note: customGuidance.trim(),
      });
      onSynthesized({ bundle: data.bundle });
      onNotify("บันทึกแนวทางผลโดยกรรมการเรียบร้อยแล้ว", "success");
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "บันทึกแนวทางผลไม่สำเร็จ", "error");
      return false;
    } finally {
      setRunningStage(null);
    }
  }

  async function runPreviewSynthesis(targetStages?: DecisionStageBlockType[]) {
    if (disabled || runningStage) return;
    if (mode === "gemini_free" && !freeAi.geminiEnvConfigured && !geminiApiKey.trim()) {
      onNotify(
        "กรุณากรอก Google Gemini API Key ฟรี หรือเลือกโหมดฐานตัวบทออฟไลน์ (๐ บาท)",
        "error",
      );
      return;
    }

    setRunningStage(targetStages?.length === 1 ? targetStages[0] : "preview");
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
          saveToDraft: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `สร้างตัวอย่างร่างไม่สำเร็จ (HTTP ${res.status})`);
      }

      const stages = (data.synthesis?.stages || []) as PreviewStageItem[];
      setPreviewStages(stages);
      setPreviewSummary(data.synthesis?.summary);

      if (data.synthesis?.fallbackNotice) {
        onNotify(data.synthesis.fallbackNotice, "info");
      } else {
        onNotify(
          `สร้างตัวอย่างร่าง ${toThaiDigits(String(stages.length))} ส่วนเข้าคิวตรวจด้านล่างแล้ว (ยังไม่ทับฉบับร่างจนกว่าผู้ตรวจจะกดยืนยัน)`,
          "success",
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "สร้างตัวอย่างร่างไม่สำเร็จ", "error");
    } finally {
      setRunningStage(null);
    }
  }

  async function requestGroundedReasoning() {
    if (disabled || runningStage) return;
    if (!caseData.committeeDirection?.direction) {
      const ok = await saveCommitteeDirection();
      if (!ok) return;
    }
    setRunningStage("reasoning");
    try {
      const reasoningMode: SynthesisMode =
        mode === "gemini_free"
          ? "gemini_free"
          : freeAi.ollamaConfigured
            ? "ollama_free"
            : "rule_free";
      const res = await fetch(`/api/drafter/cases/${caseData.id}/reasoning-suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetStage: reasoningStage,
          mode: reasoningMode,
          geminiApiKey:
            reasoningMode === "gemini_free" && geminiApiKey.trim()
              ? geminiApiKey.trim()
              : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `ขอข้อเสนอเหตุผลไม่สำเร็จ (HTTP ${res.status})`);
      }
      const list = (data.result?.suggestions || []) as GroundedReasoningItem[];
      const rejected = (data.result?.rejectedSuggestions || []) as Array<{
        title: string;
        reasons: string[];
      }>;
      setReasoningSuggestions(list);
      setRejectedReasoning(rejected);
      const notices = Array.isArray(data.result?.notices) ? data.result.notices : [];
      if (notices.length > 0) {
        onNotify(notices.join(" · "), "info");
      } else {
        onNotify(
          `พบข้อเสนอเหตุผลที่ผูกหลักฐานจริง ${toThaiDigits(String(list.length))} ข้อ กรุณาตรวจเลือกทีละข้อด้านล่าง`,
          "success",
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "ขอข้อเสนอเหตุผลไม่สำเร็จ", "error");
    } finally {
      setRunningStage(null);
    }
  }

  async function handleApplyStageDecision(params: {
    blockType: DecisionStageBlockType;
    decision: "accept" | "edit";
    title: string;
    content: string;
    markReviewed: boolean;
    reviewNotes?: DraftReviewNote[];
    tool: "human" | "rule_engine_offline" | "ai_polish";
  }) {
    setRunningStage(`apply_${params.blockType}`);
    try {
      const data = await patchCaseAction({
        action: "apply_review_decisions",
        decisions: [params],
        summary: previewSummary,
        aiUsageEntry: {
          tool:
            params.tool === "ai_polish"
              ? "เกลาสำนวน AI (ผ่านด่านตรวจสาระ)"
              : params.tool === "human"
                ? "ผู้ตรวจแก้ไขและยืนยันด้วยตนเอง"
                : "ระบบกฎและคลังตัวบทออฟไลน์ (ไม่ใช้ AI)",
          purpose: "ตรวจรับข้อเสนอรายส่วนลงฉบับร่าง",
          section: params.title,
          aiCallStatus: params.tool === "ai_polish" ? "applied" : "not_applicable",
          adoptedScope: params.markReviewed ? "ตรวจเทียบและรับรองแล้ว" : "นำลงฉบับร่างรอตรวจซ้ำ",
          reviewOutcome: params.markReviewed ? "ยืนยันแล้ว" : "รอตรวจซ้ำ",
        },
      });
      onSynthesized({
        bundle: data.bundle,
        appliedCount: data.appliedCount,
        skippedLocked: data.skippedLocked,
      });
      setPreviewStages((prev) => prev.filter((s) => s.blockType !== params.blockType));
      onNotify(`บันทึกส่วน "${params.title}" ลงฉบับร่างเรียบร้อยแล้ว`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "บันทึกข้อเสนอไม่สำเร็จ", "error");
    } finally {
      setRunningStage(null);
    }
  }

  async function handleAdoptReasoningSuggestion(params: {
    blockType: DecisionStageBlockType;
    suggestion: GroundedReasoningItem;
    editedText: string;
  }) {
    setRunningStage(`adopt_${params.suggestion.id}`);
    try {
      const isEdited = params.editedText.trim() !== params.suggestion.text.trim();
      const data = await patchCaseAction({
        action: "apply_review_decisions",
        decisions: [
          {
            blockType: params.blockType,
            decision: isEdited ? "edit" : "accept",
            appendText: params.editedText.trim(),
            markReviewed: false,
            tool:
              params.suggestion.origin === "rule_grounded_offline"
                ? "rule_engine_offline"
                : "ai_reasoning",
            purpose: `เลือกนำเหตุผลข้อ "${params.suggestion.title}" เข้าประกอบการวินิจฉัย`,
          },
        ],
        aiUsageEntry: {
          tool:
            params.suggestion.origin === "rule_grounded_offline"
              ? "ระบบกฎอิงหลักฐานออฟไลน์"
              : `ผู้ช่วยเสนอเหตุผล (${params.suggestion.origin})`,
          purpose: "นำข้อเสนอเหตุผลอิงหลักฐานต่อท้ายร่าง",
          section: DECISION_STAGE_LABELS[params.blockType],
          aiCallStatus:
            params.suggestion.origin === "rule_grounded_offline" ? "not_applicable" : "applied",
          adoptedScope: isEdited ? "นำข้อเสนอมาปรับแก้โดยผู้ตรวจ" : "ยอมรับข้อเสนอที่ตรวจเทียบหลักฐานแล้ว",
          reviewOutcome: "นำลงร่างแล้ว · รอตรวจรับรองขั้นสุดท้าย",
        },
      });
      onSynthesized({ bundle: data.bundle, appliedCount: data.appliedCount });
      setReasoningSuggestions((prev) => prev.filter((s) => s.id !== params.suggestion.id));
      onNotify(`เพิ่มข้อเสนอเหตุผลลงในส่วน "${DECISION_STAGE_LABELS[params.blockType]}" แล้ว`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "นำเหตุผลลงร่างไม่สำเร็จ", "error");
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
                ตรวจร่างคำวินิจฉัยตามข้อ ๑๘ / ข้อ ๕๒ และผู้ช่วยเสนอเหตุผลอิงหลักฐาน (ฝั่งกรรมการ/แอดมิน)
              </h4>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                ดูตัวอย่างก่อน · ยอมรับทีละจุด
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              AI ทำหน้าที่ผู้ช่วยนิติกรเท่านั้น ดุลพินิจเป็นของกรรมการ · คัดตัวบทจากคลังราชกิจจานุเบกษา · ป้องกัน PII ๒ ชั้นก่อนเกลาภาษา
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
              เปิดแผงตรวจร่าง
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 p-5">
          {/* 1. Committee Direction Picker (explicitly recorded by Commissioner) */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                ๑. แนวทางผลคำวินิจฉัยโดยกรรมการ (ไม่ส่งเข้าการเกลาสำนวน)
              </div>
              {caseData.committeeDirection && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  บันทึกโดย {caseData.committeeDirection.decidedBy}
                </span>
              )}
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

            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              {verdictDirection === "remedy" && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-semibold text-amber-950">
                  <input
                    type="checkbox"
                    checked={nearRetirement}
                    onChange={(e) => setNearRetirement(e.target.checked)}
                    className="h-4 w-4 rounded border-amber-400 text-[#991b1b]"
                  />
                  ผู้ร้องทุกข์ใกล้เกษียณอายุราชการ (เพิ่มแนวทางเยียวยาสิทธิประโยชน์)
                </label>
              )}
              <button
                type="button"
                disabled={disabled || Boolean(runningStage)}
                onClick={() => void saveCommitteeDirection()}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {runningStage === "direction" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                บันทึกแนวทางผลของกรรมการ
              </button>
            </div>
          </div>

          {/* 2. Tool Mode & Commissioner Note */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-bold text-slate-800">
                ๒. เครื่องมือช่วยจัดเตรียมร่างและเกลาสำนวน (ลู่ ก · ไม่ส่งธงผล)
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
                  <div>ฐานตัวบทออฟไลน์ (ไม่ใช้ AI)</div>
                  <div className="text-[10.5px] font-normal text-slate-600">
                    คัดตรงราชกิจจาฯ · ข้อมูลไม่ออกนอกเครื่อง
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("ollama_free")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                    mode === "ollama_free"
                      ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div>Ollama ในเครื่อง (ค่าเริ่มต้น AI)</div>
                  <div className="text-[10.5px] font-normal text-slate-600">
                    {freeAi.ollamaConfigured ? freeAi.ollamaModel : "ต้องเปิดบริการในเครื่อง"}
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
                  <div>เกลาด้วย Gemini ฟรี (ด่าน PII ๒ ชั้น)</div>
                  <div className="text-[10.5px] font-normal text-slate-600">
                    หยุดอัตโนมัติหากพบพยาน/ความลับ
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
                ๓. บันทึกช่วยจำของกรรมการ (ไม่ใช้แทนหลักฐานวันที่และไม่ส่งเข้าการเกลาสำนวน)
              </label>
              <input
                id="admin-synthesis-guidance"
                value={customGuidance}
                onChange={(e) => setCustomGuidance(e.target.value)}
                placeholder="เช่น ประเด็นที่ต้องตรวจรายงานการประชุม ก.ตร. เพิ่มเติม"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* 3. Preview Actions (Lane A) & Grounded Reasoning Assistant (Lane B) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled || Boolean(runningStage)}
                onClick={() => void runPreviewSynthesis()}
                className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-bold disabled:opacity-60"
              >
                {runningStage === "preview" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                สร้างตัวอย่างร่างเข้าคิวตรวจ (ยังไม่ทับร่าง)
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/70 px-2 py-1">
                <select
                  aria-label="เลือกประเด็นขอข้อเสนอเหตุผล"
                  value={reasoningStage}
                  onChange={(e) =>
                    setReasoningStage(
                      e.target.value as Extract<
                        DecisionStageBlockType,
                        "admissibility" | "merit_procedure" | "merit_discretion"
                      >,
                    )
                  }
                  className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-950 border border-indigo-200"
                >
                  <option value="admissibility">เงื่อนไขรับคำร้อง</option>
                  <option value="merit_procedure">ประเด็นขั้นตอนกฎหมาย</option>
                  <option value="merit_discretion">ประเด็นดุลพินิจ</option>
                </select>
                <button
                  type="button"
                  disabled={disabled || Boolean(runningStage)}
                  onClick={() => void requestGroundedReasoning()}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-800 disabled:opacity-60"
                >
                  {runningStage === "reasoning" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lightbulb className="h-3.5 w-3.5" />
                  )}
                  ขอข้อเสนอเหตุผลอิงหลักฐาน (ลู่ ข)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">ดูตัวอย่างเฉพาะส่วน:</span>
              {DECISION_STAGE_ORDER.map((stage) => (
                <button
                  key={stage}
                  type="button"
                  disabled={disabled || Boolean(runningStage)}
                  onClick={() => void runPreviewSynthesis([stage])}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-[#991b1b] disabled:opacity-50"
                >
                  {runningStage === stage && <Loader2 className="h-3 w-3 animate-spin" />}
                  <Sparkles className="h-3 w-3 opacity-60" />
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

          {/* 4. Latest Status Summary (accurate legal wording — no premature "รับได้") */}
          {summary && (
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  ความเป็นกลางทางศาล:{" "}
                  {summary.toneWarningCount === 0
                    ? "ไม่พบคำต้องห้าม"
                    : `พบ ${toThaiDigits(String(summary.toneWarningCount))} จุด`}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-semibold text-slate-700">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#991b1b]" />
                  กรอบ ๓๐ วัน (ข้อ ๘/๑๐/๑๕/๓๓):{" "}
                  {summary.admissibilityStatus === "pass" && summary.dayDelta !== null
                    ? `ภายในกำหนดตามหลักฐาน (${toThaiDigits(String(summary.dayDelta))} วัน · รอกรรมการวินิจฉัยอำนาจ/สิทธิ)`
                    : summary.admissibilityStatus === "fail_late" && summary.dayDelta !== null
                      ? `ระยะห่าง ${toThaiDigits(String(summary.dayDelta))} วัน (รอตรวจหลักฐานต้นฉบับก่อนวินิจฉัยข้อ ๔๘ (๔))`
                      : summary.admissibilityStatus === "conflict"
                        ? "ข้อมูลวันที่ขัดแย้งกัน · ต้องตรวจต้นฉบับ"
                        : summary.admissibilityStatus === "needs_holiday_check"
                          ? "ต้องตรวจวันหยุดราชการและหลักฐานการยื่นตามข้อ ๑๐/ข้อ ๓๓"
                          : "รอหลักฐานวันทราบคำสั่ง (ข้อ ๑๕) และวันยื่น (ข้อ ๑๐)"}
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
                    รายการหลักฐานและจุดที่ผู้ตรวจต้องยืนยัน ({toThaiDigits(String(summary.gaps.length))} รายการ):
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

          {/* 5. Side-by-Side Review Queue, Lane B Suggestions & AI Disclosure Log */}
          <ReviewQueue
            caseData={caseData}
            previewStages={previewStages}
            reasoningSuggestions={reasoningSuggestions}
            rejectedReasoning={rejectedReasoning}
            busy={Boolean(runningStage)}
            targetReasoningStage={reasoningStage}
            onApplyStageDecision={handleApplyStageDecision}
            onDismissPreviewStage={(bt) =>
              setPreviewStages((prev) => prev.filter((s) => s.blockType !== bt))
            }
            onAdoptReasoningSuggestion={handleAdoptReasoningSuggestion}
            onDismissReasoningSuggestion={(id) =>
              setReasoningSuggestions((prev) => prev.filter((s) => s.id !== id))
            }
            onNotify={onNotify}
          />
        </div>
      )}
    </div>
  );
}
