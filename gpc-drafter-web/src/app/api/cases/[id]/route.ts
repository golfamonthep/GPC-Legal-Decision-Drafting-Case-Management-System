import { NextRequest, NextResponse } from "next/server";
import {
  enqueueCaseDeleteSync,
  pushCaseDeleteToPortal,
  scheduleCaseAutoSync,
} from "@/lib/autoSync";
import { applyCaseAction, buildCaseBundle, CaseActionError } from "@/lib/caseActions";
import {
  CloudDbOfflineError,
  deleteCaseById,
  getCaseById,
  mutateCase,
  PrimaryDatabaseError,
  recordAudit,
  StoreCorruptError,
  VersionConflictError,
} from "@/lib/db";
import {
  ensureLocalMachineActivated,
  isLocalOfficerMode,
  readLocalOfficerConfig,
} from "@/lib/localMode";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

function mapDbError(err: unknown, fallbackMsg: string): NextResponse {
  if (err instanceof CaseActionError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  if (err instanceof VersionConflictError) {
    return NextResponse.json({ error: err.message, code: "VERSION_CONFLICT" }, { status: 409 });
  }
  if (err instanceof PrimaryDatabaseError) {
    return NextResponse.json({ error: err.message, code: "PRIMARY_DB_UNAVAILABLE" }, { status: 503 });
  }
  if (err instanceof StoreCorruptError) {
    return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
  }
  if (err instanceof CloudDbOfflineError) {
    return NextResponse.json(
      { error: err.message, code: "CLOUD_DB_OFFLINE", storage: "browser_local" },
      { status: 503 },
    );
  }
  return NextResponse.json(
    { error: err instanceof Error ? err.message : fallbackMsg },
    { status: 500 },
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const act = await ensureLocalMachineActivated();
  if (!act.ok) {
    return NextResponse.json({ error: act.error, code: "ACTIVATION_REQUIRED" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const found = await getCaseById(id);
    if (!found) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });
    return NextResponse.json(buildCaseBundle(found), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mapDbError(err, "โหลดสำนวนไม่สำเร็จ");
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const act = await ensureLocalMachineActivated();
  if (!act.ok) {
    return NextResponse.json({ error: act.error, code: "ACTIVATION_REQUIRED" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const existing = await getCaseById(id);
    const ok = await deleteCaseById(id);
    let syncedDelete = false;
    let pendingDeleteSync = false;
    if (ok) {
      await recordAudit({
        username: session.username,
        displayName: session.displayName,
        action: "CASE_DELETE",
        targetId: id,
        detail: `ลบงานสำนวน ${existing?.petitionerName || id}`,
      });
      if (isLocalOfficerMode()) {
        await enqueueCaseDeleteSync(id, existing?.petitionerName);
        const cfg = await readLocalOfficerConfig();
        if (cfg.autoSyncOnDraft && cfg.syncToken && process.env.GPC_DRAFTER_DISABLE_CLOUD !== "1") {
          const delSync = await pushCaseDeleteToPortal(id, {
            petitionerName: existing?.petitionerName,
            timeoutMs: 3500,
          });
          if (delSync.ok) {
            syncedDelete = true;
          } else {
            pendingDeleteSync = true;
            scheduleCaseAutoSync(id, 4000);
          }
        } else {
          pendingDeleteSync = true;
        }
      }
    }
    return NextResponse.json(
      { deleted: ok, syncedDelete, pendingDeleteSync },
      { status: ok ? 200 : 404, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return mapDbError(err, "ลบสำนวนไม่สำเร็จ");
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const act = await ensureLocalMachineActivated();
  if (!act.ok) {
    return NextResponse.json({ error: act.error, code: "ACTIVATION_REQUIRED" }, { status: 403 });
  }
  const { id } = await context.params;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body?.action || "update_meta");
    const expectedVersion =
      typeof body?.expectedVersion === "number" ? body.expectedVersion : undefined;
    const actor = `${session.displayName} (${session.username})`;

    let extra: Record<string, unknown> = {};
    let auditDetail = "";

    const saved = await mutateCase(
      id,
      (latest) => {
        const res = applyCaseAction(latest, body, actor);
        extra = res.extra;
        auditDetail = res.auditDetail;
        return res.updated;
      },
      { expectedVersion, bumpVersion: true },
    );

    if (!saved) return NextResponse.json({ error: "ไม่พบงานสำนวนนี้" }, { status: 404 });

    if (auditDetail) {
      await recordAudit({
        username: session.username,
        displayName: session.displayName,
        action: action.toUpperCase(),
        targetId: saved.id,
        detail: auditDetail,
      });
    }
    scheduleCaseAutoSync(saved.id);
    return NextResponse.json({ ...buildCaseBundle(saved), ...extra });
  } catch (err) {
    return mapDbError(err, "บันทึกข้อมูลไม่สำเร็จ");
  }
}
