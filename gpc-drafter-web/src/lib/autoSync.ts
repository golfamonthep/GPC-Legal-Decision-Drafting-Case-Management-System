import fs from "fs/promises";
import path from "path";
import { compactCaseForStorage, getCaseById, listCases, mutateCase, recordAudit } from "./db";
import { isLocalOfficerMode, MAX_SYNC_PAYLOAD_BYTES, readLocalOfficerConfig } from "./localMode";

export interface PendingDeleteTombstone {
  caseId: string;
  petitionerName?: string;
  deletedAt: string;
}

function getPendingDeletesPath(): string {
  const override = (process.env.GPC_DRAFTER_STORE_PATH || "").trim();
  const baseDir = override ? path.dirname(path.resolve(override)) : path.join(process.cwd(), "data");
  return path.join(baseDir, "pending-deletes.json");
}

let deleteQueueLock: Promise<unknown> = Promise.resolve();

function withDeleteQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = deleteQueueLock.then(fn, fn);
  deleteQueueLock = next.catch(() => {});
  return next;
}

export async function readPendingDeletes(): Promise<PendingDeleteTombstone[]> {
  if (!isLocalOfficerMode()) return [];
  try {
    const raw = await fs.readFile(getPendingDeletesPath(), "utf8");
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingDeleteTombstone =>
        Boolean(item) && typeof item === "object" && typeof (item as PendingDeleteTombstone).caseId === "string",
    );
  } catch {
    return [];
  }
}

async function writePendingDeletes(items: PendingDeleteTombstone[]): Promise<void> {
  const p = getPendingDeletesPath();
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(items, null, 2), "utf8");
  await fs.rename(tmp, p);
}

export async function enqueueCaseDeleteSync(
  caseId: string,
  petitionerName?: string,
): Promise<void> {
  if (!isLocalOfficerMode()) return;
  const cleanId = String(caseId || "").trim();
  if (!cleanId) return;
  await withDeleteQueueLock(async () => {
    const current = await readPendingDeletes();
    const filtered = current.filter((d) => d.caseId !== cleanId);
    filtered.push({
      caseId: cleanId,
      petitionerName: petitionerName ? String(petitionerName).trim().slice(0, 160) : undefined,
      deletedAt: new Date().toISOString(),
    });
    await writePendingDeletes(filtered);
  });
  getState().blockedVersions.delete(cleanId);
}

export async function clearPendingCaseDelete(caseId: string): Promise<void> {
  if (!isLocalOfficerMode()) return;
  const cleanId = String(caseId || "").trim();
  if (!cleanId) return;
  await withDeleteQueueLock(async () => {
    const current = await readPendingDeletes();
    const next = current.filter((d) => d.caseId !== cleanId);
    if (next.length !== current.length) {
      await writePendingDeletes(next);
    }
  });
}

export async function pushCaseDeleteToPortal(
  caseId: string,
  options: { petitionerName?: string; timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: number; code?: string; error?: string; offline?: boolean }> {
  const cfg = await readLocalOfficerConfig();
  if (!cfg.syncToken) {
    return { ok: false, status: 400, code: "NO_SYNC_TOKEN", error: "ยังไม่ได้ตั้งค่ารหัสซิงค์" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  try {
    const res = await fetch(`${cfg.portalUrl}/api/sync/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sync-token": cfg.syncToken,
      },
      body: JSON.stringify({
        caseId,
        officerName: cfg.officerName,
        petitionerName: options.petitionerName,
      }),
      signal: controller.signal,
    });

    const data = await parseStrictJsonResponse(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof data?.code === "string" ? data.code : undefined,
        error: String(data?.error || `ลบสำนวนบนเว็บไม่สำเร็จ (HTTP ${res.status})`),
      };
    }

    if (!data || data.ok !== true || data.caseId !== caseId) {
      return {
        ok: false,
        status: 502,
        code: "UNVERIFIED_RECEIPT",
        error: "ไม่ได้รับใบยืนยันการลบสำนวนจากเว็บปลายทาง",
      };
    }

    await clearPendingCaseDelete(caseId);
    getState().blockedVersions.delete(`del:${caseId}`);
    return { ok: true, status: 200 };
  } catch (err) {
    const offline = isNetworkOfflineError(err);
    return {
      ok: false,
      status: offline ? 503 : 502,
      code: offline ? "OFFLINE" : "NETWORK_ERROR",
      offline,
      error: offline
        ? "ยังไม่ได้เชื่อมต่ออินเทอร์เน็ต — ระบบจะลบสำนวนออกจากเว็บอัตโนมัติเมื่อมีสัญญาณเน็ต"
        : err instanceof Error
          ? err.message
          : "เชื่อมต่อเว็บท่านกรรมการไม่สำเร็จ",
    };
  } finally {
    clearTimeout(timer);
  }
}

export type AutoSyncState = "idle" | "syncing" | "synced" | "offline" | "conflict" | "error";

export interface AutoSyncStatus {
  enabled: boolean;
  hasSyncToken: boolean;
  portalUrl: string;
  state: AutoSyncState;
  pendingCount: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastSyncedCount: number;
  lastError: string | null;
}

export interface SingleCasePushResult {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  offline?: boolean;
  portalUrl?: string;
  caseId?: string;
  syncedAt?: string;
  portalVersion?: number;
  syncedLocalVersion?: number;
  hasNewerLocalEdits?: boolean;
  portalVersionConflict?: unknown;
  portalUpdatedBy?: unknown;
  portalUpdatedAt?: unknown;
  byteLength?: number;
  maxBytes?: number;
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 18) return false;
  return !Number.isNaN(Date.parse(value));
}

export async function parseStrictJsonResponse(
  res: Response,
): Promise<Record<string, unknown> | null> {
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) return null;
  try {
    const parsed = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function isNetworkOfflineError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { name?: string; code?: string; message?: string; cause?: { code?: string } };
  if (e.name === "AbortError") return true;
  const code = String(e.code || e.cause?.code || "").toUpperCase();
  if (
    [
      "ENOTFOUND",
      "EAI_AGAIN",
      "ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "UND_ERR_CONNECT_TIMEOUT",
      "UND_ERR_SOCKET",
    ].includes(code)
  ) {
    return true;
  }
  const msg = String(e.message || "").toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("enotfound") ||
    msg.includes("econnrefused") ||
    msg.includes("timed out")
  );
}

/**
 * Shared hardened sync sender used by both manual POST /api/local/sync
 * and automatic background sync whenever internet is available.
 */
export async function pushSingleCaseToPortal(
  caseId: string,
  options: {
    forceOverwrite?: boolean;
    timeoutMs?: number;
    silentAuditLabel?: string;
  } = {},
): Promise<SingleCasePushResult> {
  const cfg = await readLocalOfficerConfig();
  if (!cfg.syncToken) {
    return {
      ok: false,
      status: 400,
      code: "NO_SYNC_TOKEN",
      error:
        "ยังไม่ได้ใส่รหัสเชื่อมต่อเว็บท่านกรรมการ (Sync Token) กรุณากดปุ่ม 'ตั้งค่าเครื่อง' ด้านบนเพื่อวางรหัสก่อนส่งงาน",
    };
  }

  const found = await getCaseById(caseId);
  if (!found) {
    return { ok: false, status: 404, code: "NOT_FOUND", error: "ไม่พบสำนวนนี้ในเครื่อง" };
  }

  const snapshotLocalVersion = found.version || 1;
  const payloadCase = compactCaseForStorage(
    {
      ...found,
      syncedByOfficer: cfg.officerName,
      syncSource: "officer_desktop",
    },
    "sync",
  );

  const serializedBody = JSON.stringify({
    officerName: cfg.officerName,
    expectedPortalVersion: found.syncedPortalVersion,
    forceOverwrite: Boolean(options.forceOverwrite),
    case: payloadCase,
  });

  // GPC-24: Measure actual UTF-8 byte length BEFORE sending over HTTPS
  const byteLength = Buffer.byteLength(serializedBody, "utf8");
  if (byteLength > MAX_SYNC_PAYLOAD_BYTES) {
    const mb = (byteLength / (1024 * 1024)).toFixed(2);
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      error: `สำนวนนี้มีขนาดข้อมูล ${mb} MB เกินเพดานส่งขึ้นเว็บ 4.00 MB — ข้อมูลในเครื่องยังอยู่ครบ สามารถส่งออกไฟล์ Word (.docx) จากเครื่องนี้ได้ทันที`,
      byteLength,
      maxBytes: MAX_SYNC_PAYLOAD_BYTES,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  try {
    const res = await fetch(`${cfg.portalUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sync-token": cfg.syncToken,
      },
      body: serializedBody,
      signal: controller.signal,
    });

    const data = await parseStrictJsonResponse(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof data?.code === "string" ? data.code : undefined,
        error: String(data?.error || `ส่งงานขึ้นเว็บท่านกรรมการไม่สำเร็จ (HTTP ${res.status})`),
        portalVersionConflict: data?.portalVersion,
        portalUpdatedBy: data?.portalUpdatedBy,
        portalUpdatedAt: data?.portalUpdatedAt,
      };
    }

    // GPC-07: Never claim sync succeeded unless remote returns a valid verified receipt!
    const validReceipt =
      Boolean(data) &&
      data?.ok === true &&
      data?.caseId === found.id &&
      typeof data?.version === "number" &&
      Number.isInteger(data.version) &&
      data.version >= 1 &&
      isIsoTimestamp(data?.syncedAt);

    if (!validReceipt || !data) {
      return {
        ok: false,
        status: 502,
        code: "UNVERIFIED_RECEIPT",
        error:
          "ส่งคำขอแล้วแต่ไม่ได้รับใบยืนยันการบันทึกที่สมบูรณ์จากเว็บปลายทาง (อาจติดหน้าคั่นเครือข่าย/พร็อกซี) จึงยังไม่เปลี่ยนสถานะเป็นส่งแล้ว",
      };
    }

    const syncedAt = String(data.syncedAt);
    const portalVersion = Number(data.version);

    // GPC-06: Update ONLY sync receipt fields on LATEST local record without bumping version
    const updatedLocal = await mutateCase(
      caseId,
      (latest) => ({
        ...latest,
        syncedByOfficer: cfg.officerName,
        syncedAt,
        syncedLocalVersion: snapshotLocalVersion,
        syncedPortalVersion: portalVersion,
        syncSource: "officer_desktop",
      }),
      { bumpVersion: false },
    );

    await recordAudit({
      username: "local",
      displayName: cfg.officerName,
      action: options.silentAuditLabel || "LOCAL_SYNC_SENT",
      targetId: found.id,
      detail: `ส่งขึ้น ${cfg.portalUrl} สำเร็จ (รุ่นเครื่อง ${snapshotLocalVersion} -> รุ่นเว็บ ${portalVersion})`,
    });

    const hasNewerLocalEdits = Boolean(updatedLocal && updatedLocal.version > snapshotLocalVersion);
    getState().blockedVersions.delete(caseId);
    return {
      ok: true,
      status: 200,
      portalUrl: cfg.portalUrl,
      caseId: found.id,
      syncedAt,
      portalVersion,
      syncedLocalVersion: snapshotLocalVersion,
      hasNewerLocalEdits,
    };
  } catch (err) {
    const offline = isNetworkOfflineError(err);
    return {
      ok: false,
      status: offline ? 503 : 502,
      code: offline ? "OFFLINE" : "NETWORK_ERROR",
      offline,
      error: offline
        ? "ยังไม่ได้เชื่อมต่ออินเทอร์เน็ต — ระบบจะซิงค์ให้อัตโนมัติทันทีที่มีสัญญาณเน็ต"
        : err instanceof Error
          ? err.message
          : "เชื่อมต่อเว็บท่านกรรมการไม่สำเร็จ",
    };
  } finally {
    clearTimeout(timer);
  }
}

interface AutoSyncGlobalState {
  timer?: ReturnType<typeof setInterval>;
  bootTimer?: ReturnType<typeof setTimeout>;
  debounceTimers: Map<string, ReturnType<typeof setTimeout>>;
  blockedVersions: Map<string, { version: number; code: string; error: string }>;
  inFlight: Promise<AutoSyncStatus> | null;
  status: AutoSyncStatus;
}

const g = globalThis as unknown as { __gpcAutoSync?: AutoSyncGlobalState };

function getState(): AutoSyncGlobalState {
  if (!g.__gpcAutoSync) {
    g.__gpcAutoSync = {
      debounceTimers: new Map(),
      blockedVersions: new Map(),
      inFlight: null,
      status: {
        enabled: false,
        hasSyncToken: false,
        portalUrl: "",
        state: "idle",
        pendingCount: 0,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastSyncedCount: 0,
        lastError: null,
      },
    };
  }
  if (!g.__gpcAutoSync.blockedVersions) {
    g.__gpcAutoSync.blockedVersions = new Map();
  }
  return g.__gpcAutoSync;
}

function isBackgroundAutoSyncAllowed(): boolean {
  if (!isLocalOfficerMode()) return false;
  if (process.env.GPC_DRAFTER_DISABLE_CLOUD === "1") return false;
  if (process.env.NODE_ENV === "test") return false;
  return true;
}

async function listPendingCases(): Promise<Array<{ id: string; version: number }>> {
  try {
    const { cases } = await listCases("");
    return cases
      .filter((c) => (c.version || 1) > (c.syncedLocalVersion || 0))
      .map((c) => ({ id: c.id, version: c.version || 1 }));
  } catch {
    return [];
  }
}

export async function getAutoSyncStatus(): Promise<AutoSyncStatus> {
  const st = getState();
  const cfg = await readLocalOfficerConfig();
  const [pending, pendingDeletes] = await Promise.all([listPendingCases(), readPendingDeletes()]);
  const totalPending = pending.length + pendingDeletes.length;
  const enabled = Boolean(isLocalOfficerMode() && cfg.autoSyncOnDraft && cfg.syncToken);
  st.status = {
    ...st.status,
    enabled,
    hasSyncToken: Boolean(cfg.syncToken),
    portalUrl: cfg.portalUrl,
    pendingCount: totalPending,
    state:
      st.inFlight
        ? "syncing"
        : !enabled
          ? "idle"
          : totalPending === 0 && st.status.state !== "offline"
            ? "synced"
            : st.status.state,
  };
  return { ...st.status };
}

/**
 * Scans all locally modified cases (version > syncedLocalVersion) AND queued deletions,
 * pushing them silently to the web portal whenever internet is available.
 * Safe to invoke repeatedly — deduplicated via in-memory mutex, skips permanent version-level
 * conflicts/oversized payloads until edited, and stops early when offline.
 */
export async function syncAllPendingCases(options: { timeoutMs?: number } = {}): Promise<AutoSyncStatus> {
  const st = getState();
  if (st.inFlight) return st.inFlight;

  const run = async (): Promise<AutoSyncStatus> => {
    const cfg = await readLocalOfficerConfig();
    const [pending, pendingDeletes] = await Promise.all([listPendingCases(), readPendingDeletes()]);
    const totalPending = pending.length + pendingDeletes.length;
    const enabled = Boolean(isLocalOfficerMode() && cfg.autoSyncOnDraft && cfg.syncToken);

    if (!enabled) {
      st.status = {
        ...st.status,
        enabled: false,
        hasSyncToken: Boolean(cfg.syncToken),
        portalUrl: cfg.portalUrl,
        pendingCount: totalPending,
        state: "idle",
      };
      return { ...st.status };
    }

    if (totalPending === 0) {
      st.blockedVersions.clear();
      st.status = {
        ...st.status,
        enabled: true,
        hasSyncToken: true,
        portalUrl: cfg.portalUrl,
        pendingCount: 0,
        state: "synced",
        lastError: null,
      };
      return { ...st.status };
    }

    st.status = {
      ...st.status,
      enabled: true,
      hasSyncToken: true,
      portalUrl: cfg.portalUrl,
      pendingCount: totalPending,
      state: "syncing",
      lastAttemptAt: new Date().toISOString(),
    };

    let syncedNow = 0;
    let offlineHit = false;
    let conflictHit = false;
    let lastError: string | null = null;

    // 1. Flush queued deletions first so deleted cases disappear from the web promptly
    for (const delItem of pendingDeletes) {
      const delKey = `del:${delItem.caseId}`;
      const blocked = st.blockedVersions.get(delKey);
      if (blocked) {
        lastError = blocked.error;
        continue;
      }

      const delRes = await pushCaseDeleteToPortal(delItem.caseId, {
        petitionerName: delItem.petitionerName,
        timeoutMs: options.timeoutMs ?? 12_000,
      });
      if (delRes.ok) {
        syncedNow += 1;
        continue;
      }
      if (delRes.offline) {
        offlineHit = true;
        lastError = delRes.error || "ออฟไลน์";
        break;
      }
      if (delRes.code === "ACCESS_KEY_REVOKED" || delRes.status === 401 || delRes.status === 403) {
        lastError = delRes.error || "ซิงค์การลบไม่สำเร็จ";
        st.blockedVersions.set(delKey, {
          version: 1,
          code: delRes.code || `HTTP_${delRes.status}`,
          error: lastError,
        });
        continue;
      }
      lastError = delRes.error || "ซิงค์การลบไม่สำเร็จ";
    }

    // 2. Push modified/new cases
    if (!offlineHit) {
      for (const item of pending) {
        // Do not hammer the portal every 45s for a permanent conflict/4MB error on the same unchanged version
        const blocked = st.blockedVersions.get(item.id);
        if (blocked && blocked.version === item.version) {
          if (blocked.code === "PORTAL_CONFLICT") conflictHit = true;
          lastError = blocked.error;
          continue;
        }

        const res = await pushSingleCaseToPortal(item.id, {
          forceOverwrite: false,
          timeoutMs: options.timeoutMs ?? 12_000,
          silentAuditLabel: "LOCAL_AUTO_SYNC",
        });
        if (res.ok) {
          syncedNow += 1;
          st.blockedVersions.delete(item.id);
          continue;
        }
        if (res.offline) {
          offlineHit = true;
          lastError = res.error || "ออฟไลน์";
          break; // Stop immediately on offline — wait for next online sweep
        }
        if (res.code === "PORTAL_CONFLICT") {
          conflictHit = true;
          lastError = res.error || "พบรุ่นใหม่กว่าบนเว็บ";
          st.blockedVersions.set(item.id, { version: item.version, code: "PORTAL_CONFLICT", error: lastError });
          continue;
        }
        if (
          res.code === "PAYLOAD_TOO_LARGE" ||
          res.code === "ACCESS_KEY_REVOKED" ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 413
        ) {
          lastError = res.error || "ซิงค์ไม่สำเร็จ";
          st.blockedVersions.set(item.id, {
            version: item.version,
            code: res.code || `HTTP_${res.status}`,
            error: lastError,
          });
          continue;
        }
        lastError = res.error || "ซิงค์ไม่สำเร็จ";
      }
    }

    const [remCases, remDeletes] = await Promise.all([listPendingCases(), readPendingDeletes()]);
    const remainingTotal = remCases.length + remDeletes.length;
    const now = new Date().toISOString();
    st.status = {
      enabled: true,
      hasSyncToken: true,
      portalUrl: cfg.portalUrl,
      pendingCount: remainingTotal,
      lastAttemptAt: now,
      lastSuccessAt: syncedNow > 0 ? now : st.status.lastSuccessAt,
      lastSyncedCount: syncedNow,
      lastError: remainingTotal === 0 ? null : lastError,
      state: offlineHit
        ? "offline"
        : conflictHit
          ? "conflict"
          : remainingTotal === 0
            ? "synced"
            : lastError
              ? "error"
              : "idle",
    };
    return { ...st.status };
  };

  st.inFlight = run().finally(() => {
    st.inFlight = null;
  });
  return st.inFlight;
}

/**
 * Debounced trigger called automatically after local case saves/edits/imports.
 */
export function scheduleCaseAutoSync(caseId: string, delayMs = 2500): void {
  if (!isBackgroundAutoSyncAllowed()) return;
  ensureAutoSyncDaemonStarted();
  const st = getState();
  const existing = st.debounceTimers.get(caseId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    st.debounceTimers.delete(caseId);
    void syncAllPendingCases();
  }, delayMs);
  if (typeof timer.unref === "function") timer.unref();
  st.debounceTimers.set(caseId, timer);
}

/**
 * Starts a single lightweight 45-second background sweep on Local Officer PCs
 * so offline work automatically uploads as soon as internet reconnects.
 */
export function ensureAutoSyncDaemonStarted(): void {
  if (!isBackgroundAutoSyncAllowed()) return;
  const st = getState();
  if (st.timer) return;

  st.bootTimer = setTimeout(() => {
    void syncAllPendingCases();
  }, 6_000);
  if (typeof st.bootTimer.unref === "function") st.bootTimer.unref();

  st.timer = setInterval(() => {
    void syncAllPendingCases();
  }, 45_000);
  if (typeof st.timer.unref === "function") st.timer.unref();
}
