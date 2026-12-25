import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  get as blobGet,
  head as blobHead,
  put as blobPut,
} from "@vercel/blob";
import { Pool } from "pg";
import { hashPassword, resolveMaxUsersLimit, verifyPassword } from "./auth";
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
    super("ยังไม่ได้เชื่อมต่อฐานข้อมูลบน Vercel — กรุณาเพิ่ม Vercel Blob หรือ PostgreSQL");
    this.name = "CloudDbOfflineError";
  }
}

export class PrimaryDatabaseError extends Error {
  constructor(detail = "") {
    super(
      `ไม่สามารถเชื่อมต่อฐานข้อมูลหลัก PostgreSQL ได้${detail ? ` (${detail})` : ""} — หยุดการเขียนชั่วคราวเพื่อป้องกันข้อมูลแยกชุด`,
    );
    this.name = "PrimaryDatabaseError";
  }
}

export class StoreCorruptError extends Error {
  constructor(detail: string) {
    super(
      `ไฟล์ฐานข้อมูลเสียหายหรือไม่สามารถอ่านได้ (${detail}) — ระบบหยุดการเขียนทับอัตโนมัติเพื่อรักษาข้อมูลเดิม กรุณาตรวจสอบไฟล์ต้นฉบับหรือกู้จากไฟล์สำรอง .bak`,
    );
    this.name = "StoreCorruptError";
  }
}

export class VersionConflictError extends Error {
  constructor(message?: string) {
    super(
      message ||
        "มีข้อมูลรุ่นใหม่กว่าถูกบันทึกไปแล้ว กรุณากดรีเฟรชเพื่อโหลดข้อมูลล่าสุดก่อนบันทึก",
    );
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

const BLOB_STORE_PATH = "gpc-drafter/store-v1.json";
const MAX_BLOB_RETRIES = 6;
const PG_USER_LOCK_KEY = 70256901;

let pgPool: Pool | null = null;
let pgPoolUrl = "";
let pgSchemaReady = false;

// In-process serialization queues keyed by store identifier (eliminates same-process race conditions)
const storeQueues = new Map<string, Promise<unknown>>();

function getLocalStorePath(): string {
  const override = (process.env.GPC_DRAFTER_STORE_PATH || "").trim();
  if (override) return path.resolve(override);
  return path.join(process.cwd(), "data", "drafter-store.json");
}

function isCloudDisabledForTest(): boolean {
  return (process.env.GPC_DRAFTER_DISABLE_CLOUD || "").trim() === "1";
}

function hasBlobStore(): boolean {
  if (isCloudDisabledForTest()) return false;
  return Boolean((process.env.BLOB_READ_WRITE_TOKEN || "").trim());
}

function isVercelReadOnly(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV) && !hasBlobStore();
}

function getDatabaseUrl(): string {
  if (isCloudDisabledForTest()) return "";
  // On the unified Master web portal, Drafter shares the Private Vercel Blob store
  // with legacy officer desktop `.exe` sync unless DRAFTER_DATABASE_URL is explicitly opted in.
  const url = (process.env.DRAFTER_DATABASE_URL || "").trim();
  if (!url || url.includes("offline:offline@127.0.0.1")) return "";
  return url;
}

function getPool(): Pool | null {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!pgPool || pgPoolUrl !== url) {
    pgPool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 6_000,
    });
    pgPoolUrl = url;
    pgSchemaReady = false;
  }
  return pgPool;
}

/**
 * GPC-20: Fail-closed when DATABASE_URL is configured.
 * Never silently fall back to Blob or Local JSON when the primary PostgreSQL fails.
 */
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
  } catch (err) {
    throw new PrimaryDatabaseError(err instanceof Error ? err.message : "connection failed");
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
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [PG_USER_LOCK_KEY]);
    const cntRes = await client.query<{ c: string }>("SELECT COUNT(*)::text AS c FROM drafter_users");
    if (Number(cntRes.rows[0]?.c || 0) === 0) {
      const cfg = getBootstrapAdminConfig();
      if (cfg) {
        await client.query(
          `INSERT INTO drafter_users (id, username, display_name, role, password_hash, is_active)
           VALUES ($1, $2, $3, 'ADMIN', $4, TRUE)
           ON CONFLICT (username) DO NOTHING`,
          [`usr_${crypto.randomBytes(6).toString("hex")}`, cfg.username, cfg.displayName, hashPassword(cfg.password)],
        );
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function parseValidatedStoreJson(raw: string, sourceLabel: string): LocalStoreFile {
  const cleaned = raw.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    throw new StoreCorruptError(`${sourceLabel}: ไฟล์ว่างเปล่า`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new StoreCorruptError(
      `${sourceLabel}: JSON ไม่สมบูรณ์ (${err instanceof Error ? err.message : "parse error"})`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StoreCorruptError(`${sourceLabel}: โครงสร้างข้อมูลหลักไม่ใช่ออบเจ็กต์`);
  }
  const obj = parsed as Partial<LocalStoreFile>;
  if (
    !Array.isArray(obj.users) ||
    !obj.cases ||
    typeof obj.cases !== "object" ||
    Array.isArray(obj.cases) ||
    !Array.isArray(obj.audits)
  ) {
    throw new StoreCorruptError(`${sourceLabel}: โครงสร้าง users/cases/audits ไม่ครบถ้วน`);
  }
  return {
    users: obj.users,
    cases: obj.cases,
    audits: obj.audits,
  };
}

function isEnoent(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "ENOENT");
}

async function readStoreRaw(includeAuthoritativeEtag = false): Promise<{
  store: LocalStoreFile;
  exists: boolean;
  etag: string | null;
}> {
  if (hasBlobStore()) {
    try {
      // Authoritative ETag for conditional `ifMatch` writes MUST come from `head()`,
      // because HTTP `get()` responses may carry a weak/compressed edge ETag (`W/"..."`).
      let authoritativeEtag: string | null = null;
      if (includeAuthoritativeEtag) {
        try {
          const meta = await blobHead(BLOB_STORE_PATH);
          authoritativeEtag = meta.etag || null;
        } catch (headErr) {
          if (
            headErr instanceof BlobNotFoundError ||
            (headErr instanceof Error &&
              (headErr.name === "BlobNotFoundError" || /not\s*found|404/i.test(headErr.message)))
          ) {
            return { store: { users: [], cases: {}, audits: [] }, exists: false, etag: null };
          }
          throw headErr;
        }
      }

      const res = await blobGet(BLOB_STORE_PATH, { access: "private", useCache: false });
      if (!res) {
        return { store: { users: [], cases: {}, audits: [] }, exists: false, etag: null };
      }
      if (res.statusCode !== 200 || !res.stream) {
        throw new StoreCorruptError(`Vercel Blob HTTP ${res.statusCode}`);
      }
      const rawText = await new Response(res.stream).text();
      return {
        store: parseValidatedStoreJson(rawText, "Vercel Blob"),
        exists: true,
        etag: authoritativeEtag || res.blob?.etag || null,
      };
    } catch (err) {
      if (err instanceof StoreCorruptError) throw err;
      if (
        err instanceof BlobNotFoundError ||
        (err instanceof Error && (err.name === "BlobNotFoundError" || /not\s*found|404/i.test(err.message)))
      ) {
        return { store: { users: [], cases: {}, audits: [] }, exists: false, etag: null };
      }
      throw new StoreCorruptError(
        `อ่านข้อมูลจาก Vercel Blob ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const storePath = getLocalStorePath();
  try {
    const raw = await fs.readFile(storePath, "utf8");
    return {
      store: parseValidatedStoreJson(raw, path.basename(storePath)),
      exists: true,
      etag: null,
    };
  } catch (err) {
    if (err instanceof StoreCorruptError) throw err;
    if (isEnoent(err)) {
      return { store: { users: [], cases: {}, audits: [] }, exists: false, etag: null };
    }
    throw new StoreCorruptError(
      `อ่านไฟล์ ${path.basename(storePath)} ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireFileLock(storePath: string): Promise<() => Promise<void>> {
  const lockPath = `${storePath}.lock`;
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  const deadline = Date.now() + 12_000;

  while (true) {
    try {
      const fh = await fs.open(lockPath, "wx");
      await fh.writeFile(`${process.pid}:${Date.now()}`, "utf8");
      await fh.close();
      return async () => {
        await fs.unlink(lockPath).catch(() => {});
      };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== "EEXIST") throw err;
      // Clean stale lock older than 20s (crashed process recovery)
      try {
        const st = await fs.stat(lockPath);
        if (Date.now() - st.mtimeMs > 20_000) {
          await fs.unlink(lockPath).catch(() => {});
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error("ฐานข้อมูลกำลังถูกใช้งานพร้อมกันหลายรายการ กรุณาลองใหม่อีกครั้ง");
      }
      await sleep(25 + Math.floor(Math.random() * 25));
    }
  }
}

async function writeLocalFileAtomic(storePath: string, body: string, existedBefore: boolean): Promise<void> {
  const dir = path.dirname(storePath);
  await fs.mkdir(dir, { recursive: true });

  // Keep a last-known-good .bak snapshot whenever replacing an already-validated file
  if (existedBefore) {
    await fs.copyFile(storePath, `${storePath}.bak`).catch(() => {});
  }

  const tmpPath = path.join(
    dir,
    `.${path.basename(storePath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`,
  );
  const fh = await fs.open(tmpPath, "w");
  try {
    await fh.writeFile(body, "utf8");
    await fh.sync();
  } finally {
    await fh.close();
  }

  // Atomic rename with brief retry for Windows antivirus/AV rename contention
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rename(tmpPath, storePath);
      return;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < 4) {
        await sleep(30 * (attempt + 1));
        continue;
      }
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }
}

function enqueueStoreOp<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = storeQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  storeQueues.set(key, settled);
  settled.finally(() => {
    if (storeQueues.get(key) === settled) storeQueues.delete(key);
  });
  return next;
}

function ensureBootstrapAdminInMemory(store: LocalStoreFile): boolean {
  if (store.users.length > 0) return false;
  const cfg = getBootstrapAdminConfig();
  if (!cfg) return false;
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
  return true;
}

/**
 * Serialized, atomic read-modify-write transaction for local_file and vercel_blob.
 * - local_file: in-process queue + cross-process lockfile + temp-file fsync + atomic rename
 * - vercel_blob: in-process queue + conditional ifMatch ETag writes with bounded retry
 * - NEVER overwrites a corrupt or unreadable store (throws StoreCorruptError)
 */
async function mutateLocalStore<T>(
  mutator: (store: LocalStoreFile) => Promise<{ result: T; dirty?: boolean }> | { result: T; dirty?: boolean },
): Promise<T> {
  if (isVercelReadOnly()) throw new CloudDbOfflineError();
  const queueKey = hasBlobStore() ? `blob:${BLOB_STORE_PATH}` : `file:${getLocalStorePath()}`;

  return enqueueStoreOp(queueKey, async () => {
    if (hasBlobStore()) {
      for (let attempt = 0; attempt < MAX_BLOB_RETRIES; attempt += 1) {
        const { store, exists, etag } = await readStoreRaw(true);
        const bootstrapped = !exists && ensureBootstrapAdminInMemory(store);
        const { result, dirty = true } = await mutator(store);
        if (!dirty && !bootstrapped) return result;

        const body = JSON.stringify(store);
        try {
          if (etag) {
            await blobPut(BLOB_STORE_PATH, body, {
              access: "private",
              addRandomSuffix: false,
              allowOverwrite: true,
              ifMatch: etag,
              contentType: "application/json",
            });
          } else {
            await blobPut(BLOB_STORE_PATH, body, {
              access: "private",
              addRandomSuffix: false,
              allowOverwrite: false,
              contentType: "application/json",
            });
          }
          return result;
        } catch (err) {
          const isConflict =
            err instanceof BlobPreconditionFailedError ||
            (err instanceof Error &&
              (err.name === "BlobPreconditionFailedError" || /precondition|already exists|412/i.test(err.message)));
          if (isConflict) {
            if (attempt < MAX_BLOB_RETRIES - 1) {
              await sleep(40 * (attempt + 1) + Math.floor(Math.random() * 40));
              continue;
            }
            throw new VersionConflictError("มีการบันทึกพร้อมกันจำนวนมากบนคลาวด์ กรุณาลองใหม่อีกครั้ง");
          }
          throw err;
        }
      }
      throw new VersionConflictError("มีการบันทึกพร้อมกันจำนวนมากบนคลาวด์ กรุณาลองใหม่อีกครั้ง");
    }

    const storePath = getLocalStorePath();
    const release = await acquireFileLock(storePath);
    try {
      const { store, exists } = await readStoreRaw();
      const bootstrapped = !exists && ensureBootstrapAdminInMemory(store);
      const { result, dirty = true } = await mutator(store);
      if (dirty || bootstrapped) {
        await writeLocalFileAtomic(storePath, JSON.stringify(store, null, 2), exists);
      }
      return result;
    } finally {
      await release();
    }
  });
}

async function readLocalStoreReadOnly(): Promise<LocalStoreFile> {
  if (isVercelReadOnly()) return { users: [], cases: {}, audits: [] };
  const { store, exists } = await readStoreRaw();
  // Pure read NEVER writes to disk on a failed/corrupt read. Only bootstrap in-memory on genuine first run.
  if (!exists && store.users.length === 0) {
    const bootstrapped = ensureBootstrapAdminInMemory(store);
    if (bootstrapped) {
      // Persist bootstrap cleanly under lock only when store genuinely did not exist
      try {
        await mutateLocalStore((s) => ({ result: s, dirty: false }));
      } catch {
        // non-fatal on pure read
      }
    }
  }
  return store;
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

// ---------- User Management (Hard Cap <= 10 Accounts, GPC-25) ----------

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

  return mutateLocalStore((store) => {
    const found = store.users.find((u) => u.username === cleanUser);
    if (!found || !found.isActive || !verifyPassword(password, found.passwordHash)) {
      return { result: null, dirty: false };
    }
    found.lastLoginAt = new Date().toISOString();
    return { result: toPublicUser(found), dirty: true };
  });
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
  const store = await readLocalStoreReadOnly();
  const found = store.users.find((u) => u.id === uid);
  return found ? toPublicUser(found) : null;
}

export async function listUsers(): Promise<{ users: PublicUser[]; maxUsers: number; storage: StorageBackend }> {
  const maxUsers = resolveMaxUsersLimit(process.env.MAX_USERS);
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
      maxUsers,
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
      maxUsers,
      storage: "browser_local",
    };
  }
  const store = await readLocalStoreReadOnly();
  return {
    users: store.users.map(toPublicUser),
    maxUsers,
    storage: hasBlobStore() ? "vercel_blob" : "local_file",
  };
}

export async function createUserAccount(input: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
}): Promise<PublicUser> {
  const maxUsers = resolveMaxUsersLimit(process.env.MAX_USERS);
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
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [PG_USER_LOCK_KEY]);
      const cnt = await client.query<{ c: string }>("SELECT COUNT(*)::text AS c FROM drafter_users");
      if (Number(cnt.rows[0]?.c || 0) >= maxUsers) {
        throw new UserSeatLimitError(maxUsers);
      }
      await client.query(
        `INSERT INTO drafter_users (id, username, display_name, role, password_hash, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
        [id, username, displayName, role, hash, now],
      );
      await client.query("COMMIT");
      return { id, username, displayName, role, isActive: true, lastLoginAt: null, createdAt: now };
    } catch (err: unknown) {
      await client.query("ROLLBACK").catch(() => {});
      const code = (err as { code?: string })?.code;
      if (code === "23505") throw new Error("ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว");
      throw err;
    } finally {
      client.release();
    }
  }

  return mutateLocalStore((store) => {
    if (store.users.length >= maxUsers) {
      throw new UserSeatLimitError(maxUsers);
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
    return { result: toPublicUser(rec), dirty: true };
  });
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

  return mutateLocalStore((store) => {
    const found = store.users.find((u) => u.id === id);
    if (!found) return { result: null, dirty: false };
    if (patch.displayName?.trim()) found.displayName = patch.displayName.trim();
    if (patch.role === "ADMIN" || patch.role === "OFFICER") found.role = patch.role;
    if (patch.isActive !== undefined) found.isActive = Boolean(patch.isActive);
    if (patch.password && patch.password.length >= 3) found.passwordHash = hashPassword(patch.password);
    return { result: toPublicUser(found), dirty: true };
  });
}

export async function deleteUserAccount(id: string): Promise<boolean> {
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query("DELETE FROM drafter_users WHERE id = $1", [id]);
    return (res.rowCount || 0) > 0;
  }
  return mutateLocalStore((store) => {
    const before = store.users.length;
    store.users = store.users.filter((u) => u.id !== id);
    const changed = store.users.length !== before;
    return { result: changed, dirty: changed };
  });
}

// ---------- Audit Logs (Serialized under the same store lock — GPC-02) ----------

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
    await mutateLocalStore((store) => {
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
      return { result: undefined, dirty: true };
    });
  } catch {
    // non-fatal for audit logging, never corrupts main store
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
  const store = await readLocalStoreReadOnly();
  return store.audits.slice(0, safeLimit);
}

// ---------- Cases Storage (Atomic + Optimistic Version Locking + Non-Lossy Local Pages) ----------

/**
 * Compact case payload for storage or cloud transfer.
 * - mode="storage": preserves per-page text (needed for GPC-10 page/confidence tracking even >20 pages!)
 *   and drops heavy raw line-box arrays beyond 40 pages to keep JSON lean.
 * - mode="sync": further trims redundant cleanedText/page texts if needed to fit <=4 MB HTTPS transfer.
 */
export function compactCaseForStorage(
  c: IntakeCase,
  mode: "storage" | "sync" = "storage",
): IntakeCase {
  const isSync = mode === "sync";
  return {
    ...c,
    documents: (c.documents || []).map((d) => ({
      ...d,
      // On cloud sync, deduplicate rawText/cleanedText when editedText already carries the reviewed text
      rawText: isSync && d.editedText === d.rawText ? "" : d.rawText,
      cleanedText: isSync && d.editedText === d.cleanedText ? "" : d.cleanedText,
      pages: (d.pages || []).map((p) => ({
        pageNo: p.pageNo,
        extractionMode: p.extractionMode,
        avgConfidence: p.avgConfidence,
        ...(p.confidenceUnknown ? { confidenceUnknown: true } : {}),
        ...(p.droppedCount ? { droppedCount: p.droppedCount } : {}),
        ...(p.blankPage ? { blankPage: true } : {}),
        text: isSync ? "" : p.text,
        lines: isSync || (d.pages?.length || 0) > 40 ? [] : (p.lines || []),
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
    syncedByKeyId: c.syncedByKeyId || undefined,
    syncedAt: c.syncedAt || undefined,
    syncedLocalVersion: c.syncedLocalVersion,
    syncSource: c.syncSource || undefined,
    masterCaseId: c.masterCaseId || undefined,
    analysisJobId: c.analysisJobId || undefined,
    verdictDirection: c.verdictDirection || undefined,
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
    const store = await readLocalStoreReadOnly();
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

const FORBIDDEN_CASE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeStoreKey(id: string): boolean {
  return Boolean(id && !FORBIDDEN_CASE_KEYS.has(id));
}

export async function getCaseById(id: string): Promise<IntakeCase | null> {
  if (!isSafeStoreKey(id)) return null;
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
  const store = await readLocalStoreReadOnly();
  return Object.prototype.hasOwnProperty.call(store.cases, id) ? store.cases[id] : null;
}

/**
 * Atomic read-modify-write for an existing case (GPC-06).
 * Reads the latest persisted version inside the storage lock/transaction before applying `updater`,
 * so slow operations (sync, Word export) never revert concurrent edits!
 */
export async function mutateCase(
  id: string,
  updater: (latest: IntakeCase) => IntakeCase,
  opts?: { expectedVersion?: number; bumpVersion?: boolean },
): Promise<IntakeCase | null> {
  const bumpVersion = opts?.bumpVersion !== false;
  const expectedVersion = opts?.expectedVersion;
  const now = new Date().toISOString();

  const pool = await ensurePgReady();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query<{ version: number; payload: IntakeCase | string }>(
        "SELECT version, payload FROM drafter_cases WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (!res.rows.length) {
        await client.query("ROLLBACK");
        return null;
      }
      const row = res.rows[0];
      const current: IntakeCase =
        typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
      const curVersion = Number(row.version || current.version || 1);
      if (expectedVersion !== undefined && curVersion !== expectedVersion) {
        throw new VersionConflictError();
      }
      const nextVersion = bumpVersion ? curVersion + 1 : curVersion;
      const updated = compactCaseForStorage(
        {
          ...updater({ ...current, version: curVersion }),
          id,
          version: nextVersion,
          updatedAt: bumpVersion ? now : current.updatedAt,
        },
        "storage",
      );
      await client.query(
        `UPDATE drafter_cases
         SET version = $1, updated_by = $2, payload = $3::jsonb, updated_at = CASE WHEN $5 THEN NOW() ELSE updated_at END
         WHERE id = $4`,
        [nextVersion, updated.updatedBy, JSON.stringify(updated), id, bumpVersion],
      );
      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  return mutateLocalStore((store) => {
    const existing = store.cases[id];
    if (!existing) return { result: null, dirty: false };
    const curVersion = Number(existing.version || 1);
    if (expectedVersion !== undefined && curVersion !== expectedVersion) {
      throw new VersionConflictError();
    }
    const nextVersion = bumpVersion ? curVersion + 1 : curVersion;
    const updated = compactCaseForStorage(
      {
        ...updater({ ...existing, version: curVersion }),
        id,
        version: nextVersion,
        updatedAt: bumpVersion ? now : existing.updatedAt,
      },
      "storage",
    );
    store.cases[id] = updated;
    return { result: updated, dirty: true };
  });
}

export async function saveCase(
  caseData: IntakeCase,
  expectedVersion?: number,
): Promise<IntakeCase> {
  const now = new Date().toISOString();

  const pool = await ensurePgReady();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingRes = await client.query<{ version: number }>(
        "SELECT version FROM drafter_cases WHERE id = $1 FOR UPDATE",
        [caseData.id],
      );
      const curVersion = existingRes.rows.length ? Number(existingRes.rows[0].version || 1) : 0;
      if (existingRes.rows.length && expectedVersion !== undefined && curVersion !== expectedVersion) {
        throw new VersionConflictError();
      }
      const nextVersion = curVersion + 1;
      const compact = compactCaseForStorage(
        { ...caseData, version: nextVersion, updatedAt: now },
        "storage",
      );
      await client.query(
        `INSERT INTO drafter_cases (id, version, owner_username, updated_by, payload, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
           SET version = EXCLUDED.version, updated_by = EXCLUDED.updated_by,
               payload = EXCLUDED.payload, updated_at = NOW()`,
        [compact.id, nextVersion, compact.createdBy, compact.updatedBy, JSON.stringify(compact)],
      );
      await client.query("COMMIT");
      return compact;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  return mutateLocalStore((store) => {
    if (!isSafeStoreKey(caseData.id)) {
      throw new Error("รหัสสำนวนไม่ปลอดภัย");
    }
    const existing = Object.prototype.hasOwnProperty.call(store.cases, caseData.id)
      ? store.cases[caseData.id]
      : undefined;
    const curVersion = existing ? Number(existing.version || 1) : 0;
    if (existing && expectedVersion !== undefined && curVersion !== expectedVersion) {
      throw new VersionConflictError();
    }
    const nextVersion = curVersion + 1;
    const compact = compactCaseForStorage(
      { ...caseData, version: nextVersion, updatedAt: now },
      "storage",
    );
    store.cases[compact.id] = compact;
    return { result: compact, dirty: true };
  });
}

export async function deleteCaseById(id: string): Promise<boolean> {
  if (!isSafeStoreKey(id)) return false;
  const pool = await ensurePgReady();
  if (pool) {
    const res = await pool.query("DELETE FROM drafter_cases WHERE id = $1", [id]);
    return (res.rowCount || 0) > 0;
  }
  return mutateLocalStore((store) => {
    if (!Object.prototype.hasOwnProperty.call(store.cases, id)) return { result: false, dirty: false };
    delete store.cases[id];
    return { result: true, dirty: true };
  });
}
