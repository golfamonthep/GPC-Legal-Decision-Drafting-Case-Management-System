import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { get as blobGet, put as blobPut } from "@vercel/blob";
import { Pool } from "pg";
import { hashPassword, MAX_USERS_LIMIT, verifyPassword } from "./auth";
import type {
  AuditLogEntry,
  IntakeCase,
  IntakeCaseSummary,
  PublicUser,
  UserRecord,
  UserRole,
} from "./types";

export type StorageBackend = "postgresql" | "vercel_blob" | "local_file" | "browser_local";

export class CloudDbOfflineError extends Error {
  constructor() {
    super("ยังไม่ได้เชื่อมต่อ PostgreSQL บน Vercel — กรุณาเพิ่ม Neon หรือ Supabase Postgres ใน Vercel Storage");
    this.name = "CloudDbOfflineError";
  }
}

export class VersionConflictError extends Error {
  constructor() {
    super("มีนิติกรท่านอื่นเพิ่งบันทึกแก้ไขสำนวนนี้ กรุณากดรีเฟรชเพื่อโหลดข้อมูลล่าสุดก่อนบันทึก");
    this.name = "VersionConflictError";
  }
}

export class UserSeatLimitError extends Error {
  constructor(limit: number) {
    super(`จำนวนบัญชีผู้ใช้ครบกำหนดสูงสุด ${limit} คนแล้ว กรุณาลบหรือระงับบัญชีเดิมก่อนเพิ่มใหม่`);
    this.name = "UserSeatLimitError";
  }
}

interface LocalStoreFile {
  users: UserRecord[];
  cases: Record<string, IntakeCase>;
  audits: AuditLogEntry[];
}

const LOCAL_STORE_PATH = path.join(process.cwd(), "data", "drafter-store.json");
const BLOB_STORE_PATH = "gpc-drafter/store-v1.json";

let pgPool: Pool | null = null;
let pgSchemaReady = false;

function hasBlobStore(): boolean {
  return Boolean((process.env.BLOB_READ_WRITE_TOKEN || "").trim());
}

function isVercelReadOnly(): boolean {
  return Boolean(process.env.VERCEL) && !hasBlobStore();
}

function getDatabaseUrl(): string {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
}

function getPool(): Pool | null {
  const url = getDatabaseUrl();
  if (!url || url.includes("offline:offline@127.0.0.1")) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 6_000,
    });
  }
  return pgPool;
}

async function ensurePgReady(): Promise<Pool | null> {
  const pool = getPool();
  if (!pool) return null;
  if (pgSchemaReady) return pool;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS drafter_users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'OFFICER',
        password_hash TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_login_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS drafter_cases (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1,
        owner_username TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS drafter_audit_logs (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        target_id TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_drafter_cases_updated ON drafter_cases (updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_drafter_audits_created ON drafter_audit_logs (created_at DESC);
    `);
    pgSchemaReady = true;
    await bootstrapInitialAdminPg(pool);
    return pool;
  } catch {
    return null;
  }
}

function getBootstrapAdminConfig(): { username: string; password: string; displayName: string } | null {
  const username = (process.env.ADMIN_USERNAME || "").trim();
  const password = (process.env.ADMIN_PASSWORD || "").trim();
  if (!username || !password) return null;
  const displayName = (process.env.ADMIN_DISPLAY_NAME || `ผู้ดูแลระบบ (${username})`).trim();
  return { username, password, displayName };
}

async function bootstrapInitialAdminPg(pool: Pool): Promise<void> {
  const cntRes = await pool.query<{ c: string }>("SELECT COUNT(*)::text AS c FROM drafter_users");
  if (Number(cntRes.rows[0]?.c || 0) > 0) return;
  const cfg = getBootstrapAdminConfig();
  if (!cfg) return;
  await pool.query(
    `INSERT INTO drafter_users (id, username, display_name, role, password_hash, is_active)
     VALUES ($1, $2, $3, 'ADMIN', $4, TRUE)
     ON CONFLICT (username) DO NOTHING`,
    [`usr_${crypto.randomBytes(6).toString("hex")}`, cfg.username, cfg.displayName, hashPassword(cfg.password)],
  );
}

async function readRawStoreText(): Promise<string | null> {
  if (hasBlobStore()) {
    try {
      const res = await blobGet(BLOB_STORE_PATH, { access: "private", useCache: false });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      return await new Response(res.stream).text();
    } catch {
      return null;
    }
  }
  try {
    return await fs.readFile(LOCAL_STORE_PATH, "utf8");
  } catch {
    return null;
  }
}

async function readLocalStore(): Promise<LocalStoreFile> {
  if (isVercelReadOnly()) return { users: [], cases: {}, audits: [] };
  const raw = await readRawStoreText();
  let parsed: Partial<LocalStoreFile> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Partial<LocalStoreFile>;
    } catch {
      parsed = {};
    }
  }
  const store: LocalStoreFile = {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    cases: parsed.cases && typeof parsed.cases === "object" ? parsed.cases : {},
    audits: Array.isArray(parsed.audits) ? parsed.audits : [],
  };
  if (store.users.length === 0) {
    const cfg = getBootstrapAdminConfig();
    if (cfg) {
      store.users.push({
        id: `usr_${crypto.randomBytes(6).toString("hex")}`,
        username: cfg.username,
        displayName: cfg.displayName,
        role: "ADMIN",
        passwordHash: hashPassword(cfg.password),
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
      });
      await writeLocalStore(store);
    }
  }
  return store;
}

async function writeLocalStore(store: LocalStoreFile): Promise<void> {
  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const body = JSON.stringify(store, null, hasBlobStore() ? 0 : 2);
  if (hasBlobStore()) {
    await blobPut(BLOB_STORE_PATH, body, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }
  await fs.mkdir(path.dirname(LOCAL_STORE_PATH), { recursive: true });
  await fs.writeFile(LOCAL_STORE_PATH, body, "utf8");
}

function toPublicUser(u: UserRecord): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

export async function getStorageBackend(): Promise<StorageBackend> {
  const pool = await ensurePgReady();
  if (pool) return "postgresql";
  if (hasBlobStore()) return "vercel_blob";
  return isVercelReadOnly() ? "browser_local" : "local_file";
}

// ---------- User Management (Hard Limit: <= 10 Accounts) ----------

export async function authenticateUser(username: string, password: string): Promise<PublicUser | null> {
  const cleanUser = username.trim();
  if (!cleanUser || !password) return null;

  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query(
      "SELECT id, username, display_name, role, password_hash, is_active, last_login_at, created_at FROM drafter_users WHERE username = $1 LIMIT 1",
      [cleanUser],
    );
    const row = res.rows[0];
    if (!row || !row.is_active) return null;
    if (!verifyPassword(password, row.password_hash)) return null;
    const now = new Date().toISOString();
    await pool.query("UPDATE drafter_users SET last_login_at = $1 WHERE id = $2", [now, row.id]);
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role as UserRole,
      isActive: Boolean(row.is_active),
      lastLoginAt: now,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  // Env-only fallback on Vercel when Postgres isn't connected yet
  if (isVercelReadOnly()) {
    const cfg = getBootstrapAdminConfig();
    if (!cfg) return null;
    const uA = Buffer.from(cleanUser, "utf8");
    const uB = Buffer.from(cfg.username, "utf8");
    const pA = Buffer.from(password, "utf8");
    const pB = Buffer.from(cfg.password, "utf8");
    if (
      uA.length === uB.length &&
      pA.length === pB.length &&
      crypto.timingSafeEqual(uA, uB) &&
      crypto.timingSafeEqual(pA, pB)
    ) {
      return {
        id: "env_admin",
        username: cfg.username,
        displayName: cfg.displayName,
        role: "ADMIN",
        isActive: true,
        lastLoginAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
    }
    return null;
  }

  const store = await readLocalStore();
  const found = store.users.find((u) => u.username === cleanUser);
  if (!found || !found.isActive || !verifyPassword(password, found.passwordHash)) return null;
  found.lastLoginAt = new Date().toISOString();
  await writeLocalStore(store);
  return toPublicUser(found);
}

export async function getUserById(uid: string): Promise<PublicUser | null> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query(
      "SELECT id, username, display_name, role, is_active, last_login_at, created_at FROM drafter_users WHERE id = $1 LIMIT 1",
      [uid],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role as UserRole,
      isActive: Boolean(row.is_active),
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }
  if (isVercelReadOnly() && uid === "env_admin") {
    const cfg = getBootstrapAdminConfig();
    if (!cfg) return null;
    return {
      id: "env_admin",
      username: cfg.username,
      displayName: cfg.displayName,
      role: "ADMIN",
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };
  }
  const store = await readLocalStore();
  const found = store.users.find((u) => u.id === uid);
  return found ? toPublicUser(found) : null;
}

export async function listUsers(): Promise<{ users: PublicUser[]; maxUsers: number; storage: StorageBackend }> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query(
      "SELECT id, username, display_name, role, is_active, last_login_at, created_at FROM drafter_users ORDER BY created_at ASC",
    );
    return {
      users: res.rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        role: r.role as UserRole,
        isActive: Boolean(r.is_active),
        lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      maxUsers: MAX_USERS_LIMIT,
      storage: "postgresql",
    };
  }
  if (isVercelReadOnly()) {
    const cfg = getBootstrapAdminConfig();
    return {
      users: cfg
        ? [
            {
              id: "env_admin",
              username: cfg.username,
              displayName: cfg.displayName,
              role: "ADMIN",
              isActive: true,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            },
          ]
        : [],
      maxUsers: MAX_USERS_LIMIT,
      storage: "browser_local",
    };
  }
  const store = await readLocalStore();
  return {
    users: store.users.map(toPublicUser),
    maxUsers: MAX_USERS_LIMIT,
    storage: hasBlobStore() ? "vercel_blob" : "local_file",
  };
}

export async function createUserAccount(input: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
}): Promise<PublicUser> {
  const username = input.username.trim().toLowerCase();
  const displayName = input.displayName.trim();
  const password = input.password;
  const role: UserRole = input.role === "ADMIN" ? "ADMIN" : "OFFICER";

  if (!/^[a-z0-9._-]{2,32}$/.test(username)) {
    throw new Error("ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์เล็ก ตัวเลข หรือ . _ - ความยาว 2–32 ตัว");
  }
  if (!displayName) throw new Error("กรุณาระบุชื่อ-นามสกุลหรือชื่อเรียกของนิติกร");
  if (!password || password.length < 3) {
    throw new Error("รหัสผ่านต้องมีความยาวอย่างน้อย 3 ตัวอักษร");
  }

  const id = `usr_${crypto.randomBytes(6).toString("hex")}`;
  const hash = hashPassword(password);
  const now = new Date().toISOString();

  const pool = await ensurePgReady();
  if (pool) {
    const cnt = await pool.query<{ c: string }>("SELECT COUNT(*)::text AS c FROM drafter_users");
    if (Number(cnt.rows[0]?.c || 0) >= MAX_USERS_LIMIT) {
      throw new UserSeatLimitError(MAX_USERS_LIMIT);
    }
    try {
      await pool.query(
        `INSERT INTO drafter_users (id, username, display_name, role, password_hash, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
        [id, username, displayName, role, hash, now],
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "23505") throw new Error("ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว");
      throw err;
    }
    return { id, username, displayName, role, isActive: true, lastLoginAt: null, createdAt: now };
  }

  if (isVercelReadOnly()) throw new CloudDbOfflineError();

  const store = await readLocalStore();
  if (store.users.length >= MAX_USERS_LIMIT) {
    throw new UserSeatLimitError(MAX_USERS_LIMIT);
  }
  if (store.users.some((u) => u.username === username)) {
    throw new Error("ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว");
  }
  const rec: UserRecord = {
    id,
    username,
    displayName,
    role,
    passwordHash: hash,
    isActive: true,
    lastLoginAt: null,
    createdAt: now,
  };
  store.users.push(rec);
  await writeLocalStore(store);
  return toPublicUser(rec);
}

export async function updateUserAccount(
  id: string,
  patch: { displayName?: string; role?: UserRole; isActive?: boolean; password?: string },
): Promise<PublicUser | null> {
  const pool = await ensurePgReady();
  if (pool) {
    const existing = await getUserById(id);
    if (!existing) return null;
    const displayName = patch.displayName?.trim() || existing.displayName;
    const role: UserRole = patch.role === "ADMIN" || patch.role === "OFFICER" ? patch.role : existing.role;
    const isActive = patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive;
    if (patch.password && patch.password.length >= 3) {
      await pool.query(
        "UPDATE drafter_users SET display_name = $1, role = $2, is_active = $3, password_hash = $4 WHERE id = $5",
        [displayName, role, isActive, hashPassword(patch.password), id],
      );
    } else {
      await pool.query(
        "UPDATE drafter_users SET display_name = $1, role = $2, is_active = $3 WHERE id = $4",
        [displayName, role, isActive, id],
      );
    }
    return getUserById(id);
  }

  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const store = await readLocalStore();
  const found = store.users.find((u) => u.id === id);
  if (!found) return null;
  if (patch.displayName?.trim()) found.displayName = patch.displayName.trim();
  if (patch.role === "ADMIN" || patch.role === "OFFICER") found.role = patch.role;
  if (patch.isActive !== undefined) found.isActive = Boolean(patch.isActive);
  if (patch.password && patch.password.length >= 3) found.passwordHash = hashPassword(patch.password);
  await writeLocalStore(store);
  return toPublicUser(found);
}

export async function deleteUserAccount(id: string): Promise<boolean> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query("DELETE FROM drafter_users WHERE id = $1", [id]);
    return (res.rowCount || 0) > 0;
  }
  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const store = await readLocalStore();
  const before = store.users.length;
  store.users = store.users.filter((u) => u.id !== id);
  if (store.users.length === before) return false;
  await writeLocalStore(store);
  return true;
}

// ---------- Audit Logs ----------

export async function recordAudit(entry: {
  username: string;
  displayName: string;
  action: string;
  targetId?: string;
  detail?: string;
}): Promise<void> {
  const id = `aud_${crypto.randomBytes(6).toString("hex")}`;
  const now = new Date().toISOString();
  const pool = await ensurePgReady();
  if (pool) {
    try {
      await pool.query(
        `INSERT INTO drafter_audit_logs (id, username, display_name, action, target_id, detail, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, entry.username, entry.displayName, entry.action, entry.targetId || "", entry.detail || "", now],
      );
    } catch {
      // non-fatal
    }
    return;
  }
  if (isVercelReadOnly()) return;
  try {
    const store = await readLocalStore();
    store.audits.unshift({
      id,
      username: entry.username,
      displayName: entry.displayName,
      action: entry.action,
      targetId: entry.targetId || "",
      detail: entry.detail || "",
      createdAt: now,
    });
    store.audits = store.audits.slice(0, 200);
    await writeLocalStore(store);
  } catch {
    // non-fatal
  }
}

export async function listAuditLogs(limit = 50): Promise<AuditLogEntry[]> {
  const safeLimit = Math.max(1, Math.min(200, limit));
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query(
      "SELECT id, username, display_name, action, target_id, detail, created_at FROM drafter_audit_logs ORDER BY created_at DESC LIMIT $1",
      [safeLimit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      action: r.action,
      targetId: r.target_id,
      detail: r.detail,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }
  if (isVercelReadOnly()) return [];
  const store = await readLocalStore();
  return store.audits.slice(0, safeLimit);
}

// ---------- Cases Storage (with Optimistic Version Locking & Compact 80+ Page Payloads) ----------

export function compactCaseForStorage(c: IntakeCase): IntakeCase {
  return {
    ...c,
    documents: (c.documents || []).map((d) => ({
      ...d,
      pages: (d.pages || []).map((p) => ({
        pageNo: p.pageNo,
        extractionMode: p.extractionMode,
        avgConfidence: p.avgConfidence,
        text: (d.pages?.length || 0) <= 20 ? p.text : "",
        lines: [],
      })),
    })),
  };
}

export function summarizeCase(c: IntakeCase): IntakeCaseSummary {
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
    syncedByOfficer: c.syncedByOfficer || undefined,
    syncedAt: c.syncedAt || undefined,
    syncSource: c.syncSource || undefined,
    updatedAt: c.updatedAt,
  };
}

export async function listCases(query = ""): Promise<{
  cases: IntakeCaseSummary[];
  storage: StorageBackend;
}> {
  const q = query.trim().toLowerCase();
  const pool = await ensurePgReady();
  let all: IntakeCase[] = [];
  let storage: StorageBackend = hasBlobStore()
    ? "vercel_blob"
    : isVercelReadOnly()
      ? "browser_local"
      : "local_file";

  if (pool) {
    const res = await pool.query<{ payload: IntakeCase | string }>(
      "SELECT payload FROM drafter_cases ORDER BY updated_at DESC",
    );
    all = res.rows.map((r) => (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload));
    storage = "postgresql";
  } else if (!isVercelReadOnly()) {
    const store = await readLocalStore();
    all = Object.values(store.cases);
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

  return { cases: filtered.map(summarizeCase), storage };
}

export async function getCaseById(id: string): Promise<IntakeCase | null> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query<{ payload: IntakeCase | string }>(
      "SELECT payload FROM drafter_cases WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!res.rows.length) return null;
    const p = res.rows[0].payload;
    return typeof p === "string" ? JSON.parse(p) : p;
  }
  if (isVercelReadOnly()) return null;
  const store = await readLocalStore();
  return store.cases[id] || null;
}

export async function saveCase(
  caseData: IntakeCase,
  expectedVersion?: number,
): Promise<IntakeCase> {
  const now = new Date().toISOString();
  const nextVersion = (caseData.version || 0) + 1;
  const compact = compactCaseForStorage({ ...caseData, version: nextVersion, updatedAt: now });

  const pool = await ensurePgReady();
  if (pool) {
    if (expectedVersion !== undefined) {
      const upd = await pool.query(
        `UPDATE drafter_cases
         SET version = $1, updated_by = $2, payload = $3::jsonb, updated_at = NOW()
         WHERE id = $4 AND version = $5`,
        [nextVersion, compact.updatedBy, JSON.stringify(compact), compact.id, expectedVersion],
      );
      if ((upd.rowCount || 0) === 0) {
        const exists = await pool.query("SELECT 1 FROM drafter_cases WHERE id = $1", [compact.id]);
        if (exists.rowCount) throw new VersionConflictError();
      } else {
        return compact;
      }
    }
    await pool.query(
      `INSERT INTO drafter_cases (id, version, owner_username, updated_by, payload, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE
         SET version = EXCLUDED.version, updated_by = EXCLUDED.updated_by,
             payload = EXCLUDED.payload, updated_at = NOW()`,
      [compact.id, nextVersion, compact.createdBy, compact.updatedBy, JSON.stringify(compact)],
    );
    return compact;
  }

  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const store = await readLocalStore();
  const existing = store.cases[compact.id];
  if (existing && expectedVersion !== undefined && existing.version !== expectedVersion) {
    throw new VersionConflictError();
  }
  store.cases[compact.id] = compact;
  await writeLocalStore(store);
  return compact;
}

export async function deleteCaseById(id: string): Promise<boolean> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query("DELETE FROM drafter_cases WHERE id = $1", [id]);
    return (res.rowCount || 0) > 0;
  }
  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const store = await readLocalStore();
  if (!store.cases[id]) return false;
  delete store.cases[id];
  await writeLocalStore(store);
  return true;
}
