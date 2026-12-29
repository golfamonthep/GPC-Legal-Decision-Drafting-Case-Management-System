import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import {
  CloudDbOfflineError,
  getCaseById,
  mutateCase,
  PrimaryDatabaseError,
  recordAudit,
  StoreCorruptError,
} from "@/lib/drafter/db";
import { generateGroundedReasoningSuggestions } from "@/lib/drafter/reasoningAssistant";
import type { AiUsageAuditEntry, DecisionStageBlockType, SynthesisMode } from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

const VALID_STAGES = new Set<string>(["admissibility", "merit_procedure", "merit_discretion"]);
const VALID_MODES = new Set<SynthesisMode>(["rule_free", "ollama_free", "gemini_free"]);

/**
 * POST /api/drafter/cases/[id]/reasoning-suggestions
 * Lane B — Grounded Reasoning Assistant (ADMIN/COMMISSIONER only).
 * Requires `caseData.committeeDirection` recorded by a commissioner/admin first.
 * NEVER auto-writes into `draftBlocks`; returns selectable, evidence-linked suggestions with
 * counterpoints and gaps for one-by-one human review, and logs actual tool usage in `aiUsageLog`.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "เฉพาะผู้ดูแลระบบหรือกรรมการที่เข้าสู่ระบบแล้วเท่านั้นที่ใช้งานผู้ช่วยเสนอเหตุผลได้" },
      { status: 401 },
    );
  }
  const allowed =
    user.role === "ADMIN" ||
    user.role === "COMMISSIONER" ||
    hasPermission(user.role, "USE_ANALYSIS");
  if (!allowed) {
    return NextResponse.json(
      { error: "บัญชีของท่านไม่มีสิทธิ์ใช้งานผู้ช่วยเสนอเหตุผลฝั่งกรรมการ" },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawStage = String(body.targetStage || "merit_discretion");
    const targetStage = (
      VALID_STAGES.has(rawStage) ? rawStage : "merit_discretion"
    ) as Extract<DecisionStageBlockType, "admissibility" | "merit_procedure" | "merit_discretion">;
    const rawMode = String(body.mode || "rule_free") as SynthesisMode;
    const mode: SynthesisMode = VALID_MODES.has(rawMode) ? rawMode : "rule_free";
    const geminiApiKey = String(body.geminiApiKey || "").trim();
    const ollamaBaseUrl = String(body.ollamaBaseUrl || "").trim();
    const ollamaModel = String(body.ollamaModel || "").trim();

    const found = await getCaseById(id);
    if (!found) {
      return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
    }
    if (!found.committeeDirection?.direction) {
      return NextResponse.json(
        {
          error:
            "กรุณาบันทึกแนวทางผลเบื้องต้นโดยกรรมการก่อน (set_committee_direction) จึงจะขอข้อเสนอเหตุผลที่ผูกหลักฐานได้",
          code: "COMMITTEE_DIRECTION_REQUIRED",
        },
        { status: 400 },
      );
    }

    const actorLabel = user.name || user.email || "กรรมการ ก.พ.ค.ตร.";
    const result = await generateGroundedReasoningSuggestions(found, {
      targetStage,
      mode,
      geminiApiKey: geminiApiKey || undefined,
      ollamaBaseUrl: ollamaBaseUrl || undefined,
      ollamaModel: ollamaModel || undefined,
    });

    const toolLabel =
      result.modeUsed === "gemini_free"
        ? "Gemini Free (ผ่านด่าน PII ๒ ชั้น)"
        : result.modeUsed === "ollama_free"
          ? "Ollama ในเครื่อง"
          : "ระบบกฎอิงหลักฐานออฟไลน์ (ไม่ใช้ AI)";

    const usageEntry: AiUsageAuditEntry = {
      id: `aiu_${crypto.randomBytes(5).toString("hex")}`,
      caseVersion: found.version,
      tool: toolLabel,
      purpose: `เสนอประเด็นเหตุผลประกอบตามแนวทางกรรมการ (${result.direction})`,
      section: targetStage,
      aiCallStatus: result.aiCallStatus,
      adoptedScope: "อยู่ระหว่างเสนอให้กรรมการเลือกทีละข้อ (ยังมิได้บันทึกลงร่าง)",
      reviewer: actorLabel,
      verifiedAgainst: "เอกสารคำร้อง/คำแก้และตัวบทคัดตรงในคลัง",
      reviewOutcome: `ผ่านด่านตรวจ ${result.suggestions.length} ข้อ · ถูกตัดออก ${result.rejectedSuggestions.length} ข้อ`,
      disclosureStatus: "รอหน่วยงานกำหนดรูปแบบการเปิดเผยตามแนวทางข้อ ๔ วรรคสอง",
      createdAt: new Date().toISOString(),
    };

    await mutateCase(
      id,
      (latest) => ({
        ...latest,
        aiUsageLog: [usageEntry, ...(latest.aiUsageLog || []).slice(0, 49)],
      }),
      { bumpVersion: false },
    );

    await recordAudit({
      username: user.email || user.id || "admin",
      displayName: actorLabel,
      action: "REASONING_SUGGESTIONS_GENERATED",
      targetId: found.id,
      detail: `ขอข้อเสนอเหตุผลส่วน ${targetStage} (${result.modeUsed} · สถานะ=${result.aiCallStatus} · ผ่าน ${result.suggestions.length} ข้อ · ตัด ${result.rejectedSuggestions.length} ข้อ)`,
    });

    return NextResponse.json({
      ok: true,
      result,
      usageEntry,
    });
  } catch (err) {
    if (err instanceof PrimaryDatabaseError || err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สร้างข้อเสนอเหตุผลไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
