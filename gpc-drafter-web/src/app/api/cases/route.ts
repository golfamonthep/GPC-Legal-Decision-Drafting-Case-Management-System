import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { ensureAutoSyncDaemonStarted, scheduleCaseAutoSync } from "@/lib/autoSync";
import {
  CloudDbOfflineError,
  listCases,
  PrimaryDatabaseError,
  recordAudit,
  saveCase,
  StoreCorruptError,
} from "@/lib/db";
import { ensureLocalMachineActivated } from "@/lib/localMode";
import { getActiveSession } from "@/lib/sessionServer";
import {
  DEFAULT_COMMITTEE_MEMBERS,
  INTAKE_SLOT_CATALOG,
  type IntakeCase,
  type RespondentEntry,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const act = await ensureLocalMachineActivated();
  if (!act.ok) {
    return NextResponse.json({ error: act.error, code: "ACTIVATION_REQUIRED" }, { status: 403 });
  }
  const q = req.nextUrl.searchParams.get("q") || "";
  ensureAutoSyncDaemonStarted();
  try {
    const { cases, storage } = await listCases(q);
    return NextResponse.json(
      { cases, storage, slotCatalog: INTAKE_SLOT_CATALOG },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof PrimaryDatabaseError) {
      return NextResponse.json({ error: err.message, code: "PRIMARY_DB_UNAVAILABLE" }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "โหลดรายการสำนวนไม่สำเร็จ" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const act = await ensureLocalMachineActivated();
  if (!act.ok) {
    return NextResponse.json({ error: act.error, code: "ACTIVATION_REQUIRED" }, { status: 403 });
  }
  try {
    const body = await req.json();
    const petitionerName = String(body?.petitionerName || "").trim();
    if (!petitionerName) {
      return NextResponse.json({ error: "กรุณาระบุชื่อผู้ร้องทุกข์ (ชื่องาน)" }, { status: 400 });
    }
    const rawR = Array.isArray(body?.respondents) ? body.respondents : [];
    const respondents: RespondentEntry[] = rawR
      .map((r: unknown, idx: number) => {
        const obj = typeof r === "string" ? { name: r } : (r as { name?: string; representative?: string });
        return {
          index: idx + 1,
          name: String(obj?.name || "").trim(),
          representative: String(obj?.representative || "").trim(),
        };
      })
      .filter((r: RespondentEntry) => Boolean(r.name));

    const now = new Date().toISOString();
    const actor = `${session.displayName} (${session.username})`;
    const newCase: IntakeCase = {
      id: `case_${crypto.randomBytes(6).toString("hex")}`,
      version: 0,
      title: String(body?.title || petitionerName).trim(),
      petitionerName,
      petitionerPosition: String(body?.petitionerPosition || "").trim(),
      blackNumber: String(body?.blackNumber || "").trim(),
      redNumber: String(body?.redNumber || "").trim(),
      subject: String(body?.subject || "").trim(),
      decisionMonthText: String(body?.decisionMonthText || "").trim(),
      decisionYearBe: String(body?.decisionYearBe || "๒๕๖๙").trim(),
      meetingNo: String(body?.meetingNo || "").trim(),
      meetingDateText: String(body?.meetingDateText || "").trim(),
      respondents,
      committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
      documents: [],
      draftBlocks: [],
      exports: [],
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveCase(newCase);
    await recordAudit({
      username: session.username,
      displayName: session.displayName,
      action: "CASE_CREATE",
      targetId: saved.id,
      detail: `เปิดงานสำนวน: ${saved.petitionerName} (${saved.blackNumber || "ไม่ระบุเลขดำ"})`,
    });
    scheduleCaseAutoSync(saved.id);
    return NextResponse.json({ case: saved }, { status: 201 });
  } catch (err) {
    if (err instanceof PrimaryDatabaseError) {
      return NextResponse.json({ error: err.message, code: "PRIMARY_DB_UNAVAILABLE" }, { status: 503 });
    }
    if (err instanceof StoreCorruptError) {
      return NextResponse.json({ error: err.message, code: "STORE_CORRUPT" }, { status: 500 });
    }
    if (err instanceof CloudDbOfflineError) {
      return NextResponse.json({ error: err.message, code: "CLOUD_DB_OFFLINE", storage: "browser_local" }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สร้างงานสำนวนไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
