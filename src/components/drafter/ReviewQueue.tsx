"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  Scale,
  X,
} from "lucide-react";
import {
  AGENCY_POLICY_OPEN_ITEMS,
  formatAiDisclosureRecord,
} from "../../../shared/gpc-drafting-policy.mjs";
import { toThaiDigits } from "@/lib/drafter/proofreader";
import type {
  AiUsageAuditEntry,
  DecisionStageBlockType,
  DraftReviewNote,
  IntakeCase,
} from "@/lib/drafter/types";

export interface PreviewStageItem {
  blockType: DecisionStageBlockType;
  title: string;
  content: string;
  toneWarnings?: string[];
  styleWarnings?: string[];
  reviewNotes?: DraftReviewNote[];
  statuteCitations?: Array<{
    citationKey: string;
    actTitle: string;
    sectionLabel: string;
    source: string;
    verificationLevel: string;
  }>;
  aiCallStatus?: string;
}

export interface GroundedReasoningItem {
  id: string;
  title: string;
  text: string;
  factRefs: Array<{ sourceId: string; docLabel: string; quote: string }>;
  lawRefs: Array<{
    citationKey: string;
    actTitle: string;
    sectionLabel: string;
    source: string;
    verificationLevel: string;
  }>;
  answersArgument: string;
  counterpoints: string[];
  gapsToVerify: string[];
  origin: string;
}

interface ReviewQueueProps {
  caseData: IntakeCase;
  previewStages: PreviewStageItem[];
  reasoningSuggestions: GroundedReasoningItem[];
  rejectedReasoning?: Array<{ title: string; reasons: string[] }>;
  busy?: boolean;
  onApplyStageDecision: (params: {
    blockType: DecisionStageBlockType;
    decision: "accept" | "edit";
    title: string;
    content: string;
    markReviewed: boolean;
    reviewNotes?: DraftReviewNote[];
    tool: "human" | "rule_engine_offline" | "ai_polish";
  }) => Promise<void>;
  onDismissPreviewStage: (blockType: DecisionStageBlockType) => void;
  onAdoptReasoningSuggestion: (params: {
    blockType: DecisionStageBlockType;
    suggestion: GroundedReasoningItem;
    editedText: string;
  }) => Promise<void>;
  onDismissReasoningSuggestion: (id: string) => void;
  targetReasoningStage: DecisionStageBlockType;
  onNotify: (text: string, kind?: "info" | "success" | "error") => void;
}

const SEVERITY_RANK: Record<string, number> = {
  blocker: 0,
  warning: 1,
  info: 2,
};

export default function ReviewQueue({
  caseData,
  previewStages,
  reasoningSuggestions,
  rejectedReasoning = [],
  busy = false,
  onApplyStageDecision,
  onDismissPreviewStage,
  onAdoptReasoningSuggestion,
  onDismissReasoningSuggestion,
  targetReasoningStage,
  onNotify,
}: ReviewQueueProps) {
  const [editingMap, setEditingMap] = useState<Record<string, string>>({});
  const [editingReasoningMap, setEditingReasoningMap] = useState<Record<string, string>>({});
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);

  const existingByType = new Map(
    (caseData.draftBlocks || []).map((b) => [b.blockType, b]),
  );

  // Order review items: substantive blockers & missing evidence BEFORE style suggestions
  const sortedPreviewStages = [...previewStages].sort((a, b) => {
    const rankA = Math.min(
      2,
      ...(a.reviewNotes || []).map((n) => SEVERITY_RANK[n.severity] ?? 2),
    );
    const rankB = Math.min(
      2,
      ...(b.reviewNotes || []).map((n) => SEVERITY_RANK[n.severity] ?? 2),
    );
    return rankA - rankB;
  });

  const usageLog: AiUsageAuditEntry[] = caseData.aiUsageLog || [];
  const disclosureLines =
    usageLog.length > 0
      ? usageLog.map((e) => formatAiDisclosureRecord(e))
      : [
          formatAiDisclosureRecord({
            caseVersion: caseData.version,
            tool: "ระบบจัดทำร่างออฟไลน์ (ไม่ใช้ AI)",
            purpose: "รวบรวมเอกสาร ตรวจคำผิด/ตัวเลข และจัดรูปแบบคำวินิจฉัย",
            section: "ทั้งสำนวน",
            adoptedScope: "ร่างโดยเจ้าหน้าที่/กรรมการ",
            reviewer: caseData.updatedBy || "-",
            verifiedAgainst: "เอกสารต้นฉบับในสำนวนและตัวบทกฎหมาย",
            reviewedAt: caseData.updatedAt,
            reviewOutcome: "อยู่ระหว่างตรวจทาน",
          }),
        ];

  async function copyDisclosureReport() {
    const report = [
      `บันทึกการใช้เทคโนโลยีช่วยงานและผลการตรวจ — ${caseData.blackNumber || caseData.id}`,
      `ผู้ร้องทุกข์/ผู้อุทธรณ์: ${caseData.petitionerName || "-"}`,
      "",
      ...disclosureLines.map((l, idx) => `${toThaiDigits(String(idx + 1))}. ${l}`),
      "",
      "หมายเหตุนโยบายระดับองค์กร (รอ ก.พ.ค.ตร. กำหนดเป็นแนวปฏิบัติกลาง):",
      ...AGENCY_POLICY_OPEN_ITEMS.map((item) => `- ${item}`),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(report);
      onNotify("คัดลอกบันทึกการใช้เทคโนโลยีช่วยงานและผลการตรวจแล้ว", "success");
    } catch {
      onNotify("ไม่สามารถคัดลอกลงคลิปบอร์ดได้ กรุณาคัดลอกจากหน้าต่างบันทึก", "error");
    }
  }

  return (
    <div className="space-y-3">
      {/* 1. Pending Stage Preview Queue (side-by-side Original vs Proposed + Citations + Notes) */}
      {sortedPreviewStages.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-amber-950">
                คิวตรวจรับข้อเสนอรายส่วน ({toThaiDigits(String(sortedPreviewStages.length))} ส่วน · ยังไม่เขียนทับฉบับร่างจนกว่าผู้ตรวจจะกดยืนยัน)
              </div>
              <div className="text-[11px] text-amber-900/80">
                เรียงส่วนที่มีจุดรอตรวจสาระและหลักฐานขาดไว้ด้านบนสุด — บล็อกที่ล็อกไว้จะไม่ถูกเขียนทับ
              </div>
            </div>
          </div>

          {sortedPreviewStages.map((stage) => {
            const existing = existingByType.get(stage.blockType);
            const draftValue = editingMap[stage.blockType] ?? stage.content;
            const isEdited = draftValue.trim() !== stage.content.trim();
            const hasBlockers = (stage.reviewNotes || []).some((n) => n.severity === "blocker");
            const isLocked = Boolean(existing?.isLocked);

            return (
              <div
                key={stage.blockType}
                className={`rounded-2xl border bg-white p-3.5 shadow-2xs ${
                  hasBlockers ? "border-red-200" : "border-slate-200"
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">{stage.title}</span>
                    {isLocked && (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 border border-red-200">
                        บล็อกนี้ล็อกไว้ (ต้องปลดล็อกก่อนแก้)
                      </span>
                    )}
                    {stage.aiCallStatus === "applied" ? (
                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 border border-sky-200">
                        เกลาสำนวน AI (ผ่านด่านตรวจสาระแล้ว)
                      </span>
                    ) : stage.aiCallStatus === "rejected_by_guard" ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300">
                        ปฏิเสธผล AI (คงร่างฐานตัวบทเดิม)
                      </span>
                    ) : stage.aiCallStatus === "blocked_pii" ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300">
                        หยุด AI ตามด่าน PII ข้อ ๒
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                        ฐานตัวบทออฟไลน์ (ไม่ใช้ AI)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissPreviewStage(stage.blockType)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3 w-3" />
                    คงเดิม / ปิดรายการ
                  </button>
                </div>

                {/* Review Notes & Statute Sources */}
                {(stage.reviewNotes || []).length > 0 && (
                  <div className="mb-2.5 space-y-1">
                    {(stage.reviewNotes || []).map((note) => (
                      <div
                        key={note.id}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] ${
                          note.severity === "blocker"
                            ? "border-red-200 bg-red-50/70 text-red-950"
                            : note.severity === "warning"
                              ? "border-amber-200 bg-amber-50/70 text-amber-950"
                              : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      >
                        <div className="font-bold">{note.title}</div>
                        <div className="mt-0.5">{note.detail}</div>
                      </div>
                    ))}
                  </div>
                )}

                {(stage.statuteCitations || []).length > 0 && (
                  <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 font-bold text-slate-600">
                      <BookOpen className="h-3 w-3" />
                      ตัวบทคัดตรงจากคลัง:
                    </span>
                    {(stage.statuteCitations || []).map((c) => (
                      <span
                        key={c.citationKey}
                        title={`${c.actTitle} ${c.sectionLabel} · ${c.source}`}
                        className={`rounded-full border px-2 py-0.5 font-semibold ${
                          c.verificationLevel === "official_gazette"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        {c.sectionLabel}
                      </span>
                    ))}
                  </div>
                )}

                {/* Side-by-side Original vs Proposed/Editable */}
                <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[11px] font-bold text-slate-600">
                      ข้อความเดิมในฉบับร่าง
                    </div>
                    <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700">
                      {existing?.content?.trim() || "(ยังไม่มีข้อความเดิมในส่วนนี้)"}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-bold text-slate-800">
                      ข้อความที่เสนอ (ผู้ตรวจปรับแก้ได้โดยตรงก่อนยอมรับ)
                    </div>
                    <textarea
                      rows={6}
                      value={draftValue}
                      onChange={(e) =>
                        setEditingMap((prev) => ({
                          ...prev,
                          [stage.blockType]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-[#991b1b] focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Action buttons */}
                <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy || isLocked}
                    onClick={() =>
                      void onApplyStageDecision({
                        blockType: stage.blockType,
                        decision: isEdited ? "edit" : "accept",
                        title: stage.title,
                        content: draftValue,
                        markReviewed: false,
                        reviewNotes: stage.reviewNotes,
                        tool: isEdited
                          ? "human"
                          : stage.aiCallStatus === "applied"
                            ? "ai_polish"
                            : "rule_engine_offline",
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    นำลงร่าง (รอตรวจซ้ำ)
                  </button>
                  <button
                    type="button"
                    disabled={busy || isLocked}
                    onClick={() =>
                      void onApplyStageDecision({
                        blockType: stage.blockType,
                        decision: isEdited ? "edit" : "accept",
                        title: stage.title,
                        content: draftValue,
                        markReviewed: true,
                        reviewNotes: stage.reviewNotes,
                        tool: isEdited
                          ? "human"
                          : stage.aiCallStatus === "applied"
                            ? "ai_polish"
                            : "rule_engine_offline",
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    ตรวจเทียบแล้วและรับรองส่วนนี้
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Lane B: Grounded Reasoning Suggestions (selectable one-by-one, with citations + counterpoints) */}
      {(reasoningSuggestions.length > 0 || rejectedReasoning.length > 0) && (
        <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
            <Scale className="h-4 w-4 text-indigo-700" />
            ข้อเสนอเหตุผลอิงหลักฐานตามแนวทางกรรมการ (เลือกใช้ แก้เอง หรือไม่ใช้ทีละข้อ — ไม่ลงร่างอัตโนมัติ)
          </div>

          {reasoningSuggestions.map((sug) => {
            const val = editingReasoningMap[sug.id] ?? sug.text;
            return (
              <div key={sug.id} className="space-y-2 rounded-2xl border border-indigo-200/80 bg-white p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">{sug.title}</div>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    {sug.origin === "rule_grounded_offline" ? "อิงหลักฐานออฟไลน์" : sug.origin}
                  </span>
                </div>

                <textarea
                  rows={4}
                  value={val}
                  onChange={(e) =>
                    setEditingReasoningMap((prev) => ({ ...prev, [sug.id]: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900"
                />

                {/* Grounded Evidence & Law Citations */}
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-[11px]">
                    <div className="font-bold text-emerald-900">หลักฐานจากเอกสารในสำนวน:</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-emerald-950">
                      {sug.factRefs.map((f, i) => (
                        <li key={i}>
                          <span className="font-semibold">{f.docLabel}:</span> “{f.quote}”
                        </li>
                      ))}
                    </ul>
                    <div className="mt-1.5 font-bold text-emerald-900">ตัวบทที่ยืนยันจากคลัง:</div>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {sug.lawRefs.map((l) => (
                        <span
                          key={l.citationKey}
                          className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-900"
                        >
                          {l.actTitle} {l.sectionLabel}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-[11px]">
                    {sug.answersArgument && (
                      <div className="mb-1 text-amber-950">
                        <span className="font-bold">ประเด็นอีกฝ่ายที่ตอบ:</span> {sug.answersArgument}
                      </div>
                    )}
                    {sug.counterpoints.length > 0 && (
                      <div>
                        <div className="font-bold text-amber-950">ข้อโต้แย้งที่กรรมการควรชั่งน้ำหนักคู่กัน:</div>
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-amber-950">
                          {sug.counterpoints.map((cp, i) => (
                            <li key={i}>{cp}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {sug.gapsToVerify.length > 0 && (
                      <div className="mt-1.5">
                        <div className="font-bold text-red-900">หลักฐานที่ต้องตรวจยืนยันเพิ่มเติม:</div>
                        <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-red-900">
                          {sug.gapsToVerify.map((g, i) => (
                            <li key={i}>{g}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => onDismissReasoningSuggestion(sug.id)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    ไม่ใช้ข้อนี้
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onAdoptReasoningSuggestion({
                        blockType: targetReasoningStage,
                        suggestion: sug,
                        editedText: val,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-700 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    เพิ่มเหตุผลข้อนี้ต่อท้ายส่วนที่เลือก
                  </button>
                </div>
              </div>
            );
          })}

          {rejectedReasoning.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-2.5 text-[11px] text-red-950">
              <div className="mb-1 flex items-center gap-1 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" />
                ข้อเสนอที่ถูกด่านตรวจตัดทิ้ง ({toThaiDigits(String(rejectedReasoning.length))} ข้อ — ไม่ตรงเอกสารหรืออ้างตัวบทนอกคลัง):
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {rejectedReasoning.map((r, idx) => (
                  <li key={idx}>
                    <span className="font-semibold">{r.title}:</span> {r.reasons.join("; ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 3. AI Usage & Verification Disclosure Record Drawer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-slate-700">
          <FileText className="h-4 w-4 text-[#991b1b]" />
          <span className="font-semibold">
            บันทึกการใช้เทคโนโลยีช่วยงานและผลการตรวจ ({toThaiDigits(String(usageLog.length))} รายการ)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDisclosureModal((v) => !v)}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            {showDisclosureModal ? "ซ่อนบันทึก" : "ดูบันทึกแนบสำนวน"}
          </button>
          <button
            type="button"
            onClick={() => void copyDisclosureReport()}
            className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ClipboardCopy className="h-3 w-3" />
            คัดลอกบันทึก
          </button>
        </div>
      </div>

      {showDisclosureModal && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-[11px] text-slate-800">
          <div className="font-bold text-slate-900">
            ตัวอย่างบันทึกการใช้เทคโนโลยีช่วยงานและผลการตรวจ (สำหรับแนบสำนวนภายใน)
          </div>
          <ol className="list-decimal space-y-1.5 pl-4">
            {disclosureLines.map((line, i) => (
              <li key={i} className="leading-relaxed">
                {line}
              </li>
            ))}
          </ol>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2 text-[10.5px] text-amber-950">
            ระบบช่วยตรวจและเก็บบันทึกตามจริง แต่ไม่รับรองความถูกต้องแทนผู้ตรวจและไม่อ้างว่าผ่านข้อกำหนดของศาล
            รูปแบบและตำแหน่งการเปิดเผยการใช้ AI ในคำวินิจฉัยจริงตามแนวทางข้อ ๔ วรรคสอง รอ ก.พ.ค.ตร. กำหนดเป็นแนวปฏิบัติกลาง
          </div>
        </div>
      )}
    </div>
  );
}
