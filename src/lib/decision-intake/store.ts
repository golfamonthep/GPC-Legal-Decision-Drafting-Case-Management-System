import fs from "fs/promises";
import path from "path";
import prisma from "@/lib/db";
import type { IntakeCase, IntakeCaseSummary } from "./types";

const TABLE_NAME = "gpc_decision_intake_cases";
const FALLBACK_FILE = path.join(process.cwd(), ".state", "decision-intake-cases.json");

let tableEnsured = false;

function hasUsableDatabaseUrl(): boolean {
  const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  return Boolean(url) && !url.includes("offline:offline@127.0.0.1");
}

async function ensurePostgresTable(): Promise<boolean> {
  if (!hasUsableDatabaseUrl()) return false;
  if (tableEnsured) return true;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    tableEnsured = true;
    return true;
  } catch {
    return false;
  }
}

async function readFallbackFile(): Promise<Record<string, IntakeCase>> {
  try {
    const raw = await fs.readFile(FALLBACK_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeFallbackFile(data: Record<string, IntakeCase>): Promise<void> {
  await fs.mkdir(path.dirname(FALLBACK_FILE), { recursive: true });
  await fs.writeFile(FALLBACK_FILE, JSON.stringify(data, null, 2), "utf8");
}

export function summarizeIntakeCase(c: IntakeCase): IntakeCaseSummary {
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
    petitionerName: c.petitionerName,
    blackNumber: c.blackNumber,
    subject: c.subject,
    docCount: (c.documents || []).length,
    draftedDocCount: (c.documents || []).filter((d) => d.isInDraft).length,
    blockCount: (c.draftBlocks || []).length,
    pendingAlerts,
    updatedAt: c.updatedAt,
  };
}

export async function getStorageBackendName(): Promise<"postgresql" | "local_file"> {
  return (await ensurePostgresTable()) ? "postgresql" : "local_file";
}

export async function listIntakeCases(query = ""): Promise<{
  cases: IntakeCaseSummary[];
  storage: "postgresql" | "local_file";
}> {
  const q = query.trim().toLowerCase();
  let all: IntakeCase[] = [];
  let storage: "postgresql" | "local_file" = "local_file";

  if (await ensurePostgresTable()) {
    try {
      const rows = (await prisma.$queryRawUnsafe(
        `SELECT payload FROM ${TABLE_NAME} ORDER BY updated_at DESC`,
      )) as Array<{ payload: IntakeCase | string }>;
      all = rows.map((r) => (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload));
      storage = "postgresql";
    } catch {
      const map = await readFallbackFile();
      all = Object.values(map);
    }
  } else {
    const map = await readFallbackFile();
    all = Object.values(map);
  }

  all.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const filtered = q
    ? all.filter(
        (c) =>
          c.petitionerName.toLowerCase().includes(q) ||
          c.blackNumber.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q),
      )
    : all;

  return {
    cases: filtered.map(summarizeIntakeCase),
    storage,
  };
}

export async function getIntakeCase(id: string): Promise<IntakeCase | null> {
  if (await ensurePostgresTable()) {
    try {
      const rows = (await prisma.$queryRawUnsafe(
        `SELECT payload FROM ${TABLE_NAME} WHERE id = $1 LIMIT 1`,
        id,
      )) as Array<{ payload: IntakeCase | string }>;
      if (!rows.length) return null;
      const p = rows[0].payload;
      return typeof p === "string" ? JSON.parse(p) : p;
    } catch {
      // Fallback below
    }
  }
  const map = await readFallbackFile();
  return map[id] || null;
}

export async function saveIntakeCase(caseData: IntakeCase): Promise<IntakeCase> {
  const stamped: IntakeCase = { ...caseData, updatedAt: new Date().toISOString() };
  if (await ensurePostgresTable()) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO ${TABLE_NAME} (id, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        stamped.id,
        JSON.stringify(stamped),
      );
      return stamped;
    } catch {
      // Fallback below
    }
  }
  const map = await readFallbackFile();
  map[stamped.id] = stamped;
  await writeFallbackFile(map);
  return stamped;
}

export async function deleteIntakeCase(id: string): Promise<boolean> {
  if (await ensurePostgresTable()) {
    try {
      const count = await prisma.$executeRawUnsafe(
        `DELETE FROM ${TABLE_NAME} WHERE id = $1`,
        id,
      );
      return Number(count) > 0;
    } catch {
      // Fallback below
    }
  }
  const map = await readFallbackFile();
  if (!map[id]) return false;
  delete map[id];
  await writeFallbackFile(map);
  return true;
}
