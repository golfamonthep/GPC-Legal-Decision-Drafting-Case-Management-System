"use client";

import { applyCaseAction, buildCaseBundle } from "@/lib/drafter/caseActions";
import type { OfficialPreviewModel } from "@/lib/drafter/draftComposer";
import {
  DEFAULT_COMMITTEE_MEMBERS,
  type CrossDocDiscrepancy,
  type IntakeCase,
  type IntakeCaseSummary,
  type RespondentEntry,
} from "@/lib/drafter/types";
import {
  deleteBrowserCase,
  getBrowserCase,
  listBrowserCases,
  saveBrowserCase,
} from "./pdfClientProcessor";

function makeClientId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function summarizeBrowserCase(c: IntakeCase): IntakeCaseSummary {
  const pendingAlerts = (c.documents || []).reduce(
    (sum, d) =>
      sum +
      (d.numericAudits || []).filter(
        (a) => !a.verified && (a.severity === "critical" || a.severity === "warning"),
      ).length,
    0,
  );
  return {
    id: c.id,
    version: c.version || 1,
    petitionerName: c.petitionerName,
    blackNumber: c.blackNumber,
    subject: c.subject,
    docCount: (c.documents || []).length,
    draftedDocCount: (c.documents || []).filter((d) => d.isInDraft).length,
    blockCount: (c.draftBlocks || []).length,
    pendingAlerts,
    createdBy: c.createdBy || "",
    updatedBy: c.updatedBy || "",
    syncedByOfficer: c.syncedByOfficer,
    syncedAt: c.syncedAt,
    syncedLocalVersion: c.syncedLocalVersion,
    syncSource: c.syncSource,
    updatedAt: c.updatedAt,
  };
}

export function buildBrowserBundle(c: IntakeCase): {
  case: IntakeCase;
  discrepancies: CrossDocDiscrepancy[];
  preview: OfficialPreviewModel;
} {
  return buildCaseBundle(c);
}

export async function listBrowserCaseSummaries(q = ""): Promise<IntakeCaseSummary[]> {
  const all = await listBrowserCases();
  const needle = q.trim().toLowerCase();
  const filtered = needle
    ? all.filter(
        (c) =>
          c.petitionerName.toLowerCase().includes(needle) ||
          c.blackNumber.toLowerCase().includes(needle) ||
          c.subject.toLowerCase().includes(needle),
      )
    : all;
  return filtered.map(summarizeBrowserCase);
}

export async function createBrowserCase(payload: {
  petitionerName: string;
  title?: string;
  petitionerPosition?: string;
  blackNumber?: string;
  redNumber?: string;
  subject?: string;
  decisionMonthText?: string;
  decisionYearBe?: string;
  meetingNo?: string;
  meetingDateText?: string;
  respondents?: Array<{ name: string; representative?: string }>;
}): Promise<IntakeCase> {
  const now = new Date().toISOString();
  const respondents: RespondentEntry[] = (payload.respondents || [])
    .map((r, i) => ({
      index: i + 1,
      name: (r.name || "").trim(),
      representative: (r.representative || "").trim(),
    }))
    .filter((r) => Boolean(r.name));
  const item: IntakeCase = {
    id: makeClientId("case"),
    version: 1,
    title: (payload.title || payload.petitionerName).trim(),
    petitionerName: payload.petitionerName.trim(),
    petitionerPosition: (payload.petitionerPosition || "").trim(),
    blackNumber: (payload.blackNumber || "").trim(),
    redNumber: (payload.redNumber || "").trim(),
    subject: (payload.subject || "").trim(),
    decisionMonthText: (payload.decisionMonthText || "").trim(),
    decisionYearBe: (payload.decisionYearBe || "๒๕๖๙").trim(),
    meetingNo: (payload.meetingNo || "").trim(),
    meetingDateText: (payload.meetingDateText || "").trim(),
    respondents,
    committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
    documents: [],
    draftBlocks: [],
    exports: [],
    createdBy: "local",
    updatedBy: "local",
    createdAt: now,
    updatedAt: now,
  };
  return saveBrowserCase(item);
}

/**
 * GPC-27: Uses the exact same shared `applyCaseAction` pure engine as `/api/cases/[id]`
 * so browser IndexedDB mode enforces identical lock protection, audit reconciliation, and deletion rules!
 */
export async function patchBrowserCase(
  caseId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const current = await getBrowserCase(caseId);
  if (!current) throw new Error("ไม่พบงานสำนวนนี้ในหน่วยความจำเครื่อง");
  const { updated, extra } = applyCaseAction(current, body, "local");
  const saved = await saveBrowserCase({ ...updated, version: (current.version || 0) + 1 });
  return { ...buildBrowserBundle(saved), ...extra };
}

export { deleteBrowserCase, getBrowserCase, saveBrowserCase };
