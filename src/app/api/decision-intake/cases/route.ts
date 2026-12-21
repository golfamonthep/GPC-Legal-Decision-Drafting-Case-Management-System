import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isIntakeRequestAuthorized } from "@/lib/decision-intake/accessGate";
import { CloudDatabaseOfflineError, listIntakeCases, saveIntakeCase } from "@/lib/decision-intake/store";
import {
  DEFAULT_COMMITTEE_MEMBERS,
  INTAKE_SLOT_CATALOG,
  type IntakeCase,
  type RespondentEntry,
} from "@/lib/decision-intake/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await isIntakeRequestAuthorized(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: "กรุณากรอกรหัสเข้าใช้งานก่อน" }, { status: 401 });
  }
  const q = req.nextUrl.searchParams.get("q") || "";
  const { cases, storage } = await listIntakeCases(q);
  return NextResponse.json({
    cases,
    storage,
    slotCatalog: INTAKE_SLOT_CATALOG,
  });
}

export async function POST(req: NextRequest) {
  const auth = await isIntakeRequestAuthorized(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: "กรุณากรอกรหัสเข้าใช้งานก่อน" }, { status: 401 });
  }
  try {
    const body = await req.json();
    const petitionerName = String(body?.petitionerName || "").trim();
    if (!petitionerName) {
      return NextResponse.json({ error: "กรุณาระบุชื่อผู้ร้องทุกข์ (ชื่องาน)" }, { status: 400 });
    }

    const rawRespondents = Array.isArray(body?.respondents) ? body.respondents : [];
    const respondents: RespondentEntry[] = rawRespondents
      .map((r: unknown, idx: number) => {
        if (typeof r === "string") {
          return { index: idx + 1, name: r.trim(), representative: "" };
        }
        const obj = r as { name?: string; representative?: string };
        return {
          index: idx + 1,
          name: String(obj?.name || "").trim(),
          representative: String(obj?.representative || "").trim(),
        };
      })
      .filter((r: RespondentEntry) => Boolean(r.name));

    const now = new Date().toISOString();
    const newCase: IntakeCase = {
      id: `case_${crypto.randomBytes(6).toString("hex")}`,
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
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveIntakeCase(newCase);
    return NextResponse.json({ case: saved }, { status: 201 });
  } catch (err) {
    if (err instanceof CloudDatabaseOfflineError) {
      return NextResponse.json(
        { error: err.message, code: "CLOUD_DB_OFFLINE", storage: "browser_local" },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สร้างงานไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
