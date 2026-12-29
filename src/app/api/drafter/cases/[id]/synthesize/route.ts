import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import { applyCaseAction, buildCaseBundle, CaseActionError } from "@/lib/drafter/caseActions";
import {
  CloudDbOfflineError,
  getCaseById,
  mutateCase,
  PrimaryDatabaseError,
  recordAudit,
  StoreCorruptError,
  VersionConflictError,
} from "@/lib/drafter/db";
import { synthesizeGrievanceDecision } from "@/lib/drafter/grievanceSynthesizer";
import {
  DECISION_STAGE_ORDER,
  type DecisionStageBlockType,
  type SynthesisMode,
  type VerdictDirection,
} from "@/lib/drafter/types";

export const dynamic = "force-dynamic";

const VALID_VERDICTS = new Set<VerdictDirection>(["neutral", "remedy", "dismiss", "inadmissible"]);
const VALID_MODES = new Set<SynthesisMode>(["rule_free", "gemini_free", "ollama_free"]);
const VALID_STAGES = new Set<string>(DECISION_STAGE_ORDER);

/**
 * POST /api/drafter/cases/[id]/synthesize
 * Admin / Commissioner-only End-to-End 8-stage Grievance Decision Synthesizer (0-Baht Free-First).
 * Officers visiting `/drafter` directly without signing into Master cannot invoke this endpoint.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "เฉพาะผู้ดูแลระบบหรือกรรมการที่เข้าสู่ระบบเว็บมาสเตอร์แล้วเท่านั้นที่ใช้งานสังเคราะห์คำวินิจฉัย End-to-End ได้" },
      { status: 401 },
    );
  }
  const allowed =
    user.role === "ADMIN" ||
    user.role === "COMMISSIONER" ||
    hasPermission(user.role, "USE_ANALYSIS");
  if (!allowed) {
    return NextResponse.json(
      { error: "บัญชีของท่านไม่มีสิทธิ์ใช้งานโหมดสังเคราะห์คำวินิจฉัยฝั่งกรรมการ/แอดมิน" },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawVerdict = String(body.verdictDirection || "neutral") as VerdictDirection;
    const verdictDirection: VerdictDirection = VALID_VERDICTS.has(rawVerdict) ? rawVerdict : "neutral";
    const rawMode = String(body.mode || "rule_free") as SynthesisMode;
    const mode: SynthesisMode = VALID_MODES.has(rawMode) ? rawMode : "rule_free";
    const nearRetirement = Boolean(body.nearRetirement);
    const customGuidance = String(body.customGuidance || "").trim().slice(0, 1200);
    const geminiApiKey = String(body.geminiApiKey || "").trim();
    const ollamaBaseUrl = String(body.ollamaBaseUrl || "").trim();
    const saveToDraft = body.saveToDraft !== false;
    const expectedVersion =
      typeof body.expectedVersion === "number" ? body.expectedVersion : undefined;

    const rawStages = Array.isArray(body.targetStages) ? body.targetStages.map(String) : [];
    const targetStages = rawStages.filter((s): s is DecisionStageBlockType => VALID_STAGES.has(s));

    const found = await getCaseById(id);
    if (!found) {
      return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
    }

    const actorLabel = user.name || user.email || "แอดมิน ก.พ.ค.ตร.";
    const synthesis = await synthesizeGrievanceDecision(found, {
      verdictDirection,
      nearRetirement,
      customGuidance,
      targetStages: targetStages.length ? targetStages : undefined,
      mode,
      geminiApiKey: geminiApiKey || undefined,
      ollamaBaseUrl: ollamaBaseUrl || undefined,
      actorName: actorLabel,
    });

    if (!saveToDraft) {
      return NextResponse.json({
        ok: true,
        synthesis,
        bundle: buildCaseBundle(found),
      });
    }

    let extra: Record<string, unknown> = {};
    const saved = await mutateCase(
      id,
      (latest) => {
        const res = applyCaseAction(
          latest,
          {
            action: "apply_synthesis_blocks",
            stages: synthesis.stages.map((s) => ({
              blockType: s.blockType,
              title: s.title,
              content: s.content,
              reviewNotes: s.reviewNotes,
              aiCallStatus: s.aiCallStatus,
            })),
            mode: synthesis.modeUsed,
            aiCallStatus: synthesis.aiCallStatus,
            verdictDirection,
            summary: synthesis.summary,
          },
          actorLabel,
        );
        extra = res.extra;
        return {
          ...res.updated,
          syncSource: "portal",
        };
      },
      { expectedVersion, bumpVersion: true },
    );

    if (!saved) {
      return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
    }

    await recordAudit({
      username: user.email || user.id || "admin",
      displayName: actorLabel,
      action: "GRIEVANCE_SYNTHESIS_8STAGE",
      targetId: saved.id,
      detail: `สังเคราะห์คำวินิจฉัยร้องทุกข์ ๘ ขั้นตอน (${synthesis.modeUsed} · ธง=${verdictDirection} · ${synthesis.stages.length} ส่วน)`,
    });

    return NextResponse.json({
      ok: true,
      synthesis,
      bundle: buildCaseBundle(saved),
      ...extra,
    });
  } catch (err) {
    if (err instanceof CaseActionError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof VersionConflictError) {
      return NextResponse.json({ error: err.message, code: "VERSION_CONFLICT" }, { status: 409 });
    }
    if (err instanceof PrimaryDatabaseError || err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สังเคราะห์คำวินิจฉัยไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
