import { execFile, spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import pkg from "../../../../../package.json";
import { parseStrictJsonResponse } from "@/lib/autoSync";
import { compareSemver, isLocalOfficerMode, readLocalOfficerConfig } from "@/lib/localMode";
import { validateOtaManifest, type OtaReleaseManifest } from "@/lib/otaRelease";

export const dynamic = "force-dynamic";

function runGit(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd: process.cwd(), timeout: 3000 }, (err, stdout) => {
      if (err) resolve("");
      else resolve(String(stdout || "").trim());
    });
  });
}

async function readLocalGitInfo(): Promise<{ commit: string; tracked: boolean; gitAvailable: boolean }> {
  const commit = (await runGit(["rev-parse", "--short=7", "HEAD"])).slice(0, 7);
  if (!commit) return { commit: "", tracked: false, gitAvailable: false };
  const trackedPkg = await runGit(["ls-files", "--error-unmatch", "package.json"]);
  return { commit, tracked: Boolean(trackedPkg), gitAvailable: true };
}

async function findStandaloneOtaScript(): Promise<string | null> {
  const override = (process.env.GPC_OTA_SCRIPT_PATH || "").trim();
  const candidates = [
    override,
    path.resolve(process.cwd(), "..", "apply-ota-update.ps1"),
    path.resolve(process.cwd(), "installer", "runtime-files", "apply-ota-update.ps1"),
  ].filter(Boolean);

  for (const cand of candidates) {
    try {
      await fs.access(cand);
      return cand;
    } catch {
      // Try next
    }
  }
  return null;
}

function getOtaJobPath(): string {
  const storeOverride = (process.env.GPC_DRAFTER_STORE_PATH || "").trim();
  const dataDir = storeOverride
    ? path.dirname(path.resolve(storeOverride))
    : path.join(process.cwd(), "data");
  return path.join(dataDir, "ota-pending-job.json");
}

async function fetchRemoteOtaManifest(
  portalUrl: string,
  syncToken: string,
  presign = false,
): Promise<{
  ok: boolean;
  status: number;
  manifest: OtaReleaseManifest | null;
  downloadUrl?: string;
  error?: string;
  code?: string;
}> {
  if (!syncToken) {
    return { ok: false, status: 400, manifest: null, error: "ยังไม่ได้ตั้งค่ารหัสเชื่อมต่อซิงค์" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `${portalUrl}/api/sync/release${presign ? "?presign=1" : ""}`,
      {
        method: "GET",
        headers: { "x-sync-token": syncToken },
        cache: "no-store",
        signal: controller.signal,
      },
    );
    const data = await parseStrictJsonResponse(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        manifest: null,
        error: String(data?.error || `ตรวจชุดอัปเดตไม่สำเร็จ (HTTP ${res.status})`),
        code: typeof data?.code === "string" ? data.code : undefined,
      };
    }
    const manifest = validateOtaManifest(data?.manifest);
    const downloadUrl =
      typeof data?.downloadUrl === "string" && data.downloadUrl.startsWith("https://")
        ? data.downloadUrl
        : undefined;
    return { ok: true, status: 200, manifest, downloadUrl };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      manifest: null,
      error: err instanceof Error ? err.message : "เชื่อมต่อเว็บไม่สำเร็จ",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  const [cfg, gitInfo, otaScript] = await Promise.all([
    readLocalOfficerConfig(),
    readLocalGitInfo(),
    findStandaloneOtaScript(),
  ]);
  const localVersion = pkg.version;
  const installMode: "standalone" | "git" | "unknown" = otaScript
    ? "standalone"
    : gitInfo.tracked
      ? "git"
      : "unknown";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const [healthRes, otaRes] = await Promise.all([
      fetch(`${cfg.portalUrl}/api/health`, { cache: "no-store", signal: controller.signal }),
      cfg.syncToken
        ? fetchRemoteOtaManifest(cfg.portalUrl, cfg.syncToken, false)
        : Promise.resolve({ ok: false, status: 400, manifest: null }),
    ]);

    const remote = (await healthRes.json().catch(() => ({}))) as {
      appVersion?: string;
      commitSha?: string;
    };
    const remoteVersion = String(remote.appVersion || "");
    const remoteCommit = String(remote.commitSha || "").slice(0, 7);

    const otaManifest = otaRes.ok ? otaRes.manifest : null;
    const otaNewer = Boolean(otaManifest && compareSemver(otaManifest.version, localVersion) > 0);
    const healthNewer = Boolean(remoteVersion && compareSemver(remoteVersion, localVersion) > 0);
    const gitCommitChanged = Boolean(
      installMode === "git" &&
        remoteVersion &&
        compareSemver(remoteVersion, localVersion) === 0 &&
        gitInfo.commit &&
        remoteCommit &&
        gitInfo.commit !== remoteCommit,
    );

    const updateAvailable = Boolean(
      otaNewer || (installMode === "git" && (healthNewer || gitCommitChanged)) || healthNewer,
    );
    const canAutoUpdate = Boolean(
      (installMode === "standalone" && otaNewer) ||
        (installMode === "git" && (healthNewer || gitCommitChanged)),
    );

    return NextResponse.json(
      {
        online: healthRes.ok,
        portalUrl: cfg.portalUrl,
        localVersion,
        localCommit: gitInfo.tracked ? gitInfo.commit : "",
        gitTracked: gitInfo.tracked,
        installMode,
        remoteVersion: otaManifest?.version || remoteVersion,
        remoteCommit: otaManifest?.commitSha || remoteCommit,
        otaAvailable: Boolean(otaManifest),
        otaVersion: otaManifest?.version || "",
        otaSizeBytes: otaManifest?.sizeBytes || 0,
        otaNotes: otaManifest?.notes || "",
        otaPublishedAt: otaManifest?.publishedAt || "",
        updateAvailable,
        canAutoUpdate,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        online: false,
        portalUrl: cfg.portalUrl,
        localVersion,
        localCommit: gitInfo.tracked ? gitInfo.commit : "",
        gitTracked: gitInfo.tracked,
        installMode,
        remoteVersion: "",
        remoteCommit: "",
        otaAvailable: false,
        otaVersion: "",
        otaSizeBytes: 0,
        otaNotes: "",
        otaPublishedAt: "",
        updateAvailable: false,
        canAutoUpdate: false,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function POST() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }

  const [cfg, otaScript, gitInfo] = await Promise.all([
    readLocalOfficerConfig(),
    findStandaloneOtaScript(),
    readLocalGitInfo(),
  ]);

  // 1. Primary path for .exe standalone installations: 1-Click Cryptographically Verified OTA Update!
  if (otaScript) {
    if (!cfg.syncToken) {
      return NextResponse.json(
        { error: "ยังไม่ได้ลงทะเบียนรหัสสิทธิ์ประจำเครื่อง (Access Key) จึงยังไม่สามารถดาวน์โหลดอัปเดตได้" },
        { status: 400 },
      );
    }

    const release = await fetchRemoteOtaManifest(cfg.portalUrl, cfg.syncToken, true);
    if (!release.ok) {
      return NextResponse.json(
        {
          error: release.error || "ไม่สามารถดึงข้อมูลชุดอัปเดตจากเซิร์ฟเวอร์ได้",
          code: release.code,
        },
        { status: release.status >= 400 ? release.status : 502 },
      );
    }
    if (!release.manifest || !release.downloadUrl) {
      return NextResponse.json(
        { error: "ยังไม่มีชุดอัปเดต OTA รุ่นใหม่บนเซิร์ฟเวอร์ในขณะนี้" },
        { status: 404 },
      );
    }

    const jobPath = getOtaJobPath();
    await fs.mkdir(path.dirname(jobPath), { recursive: true });
    const jobPayload = {
      version: release.manifest.version,
      commitSha: release.manifest.commitSha,
      sha256: release.manifest.sha256,
      sizeBytes: release.manifest.sizeBytes,
      downloadUrl: release.downloadUrl,
      notes: release.manifest.notes,
      requestedAt: new Date().toISOString(),
    };
    const tmpJob = `${jobPath}.${process.pid}.tmp`;
    await fs.writeFile(tmpJob, JSON.stringify(jobPayload, null, 2), "utf8");
    await fs.rename(tmpJob, jobPath);

    // In test mode, skip spawning real PowerShell so unit tests can inspect the written job safely
    if (process.env.NODE_ENV !== "test" && process.env.GPC_OTA_SKIP_SPAWN !== "1") {
      const child = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-WindowStyle",
          "Hidden",
          "-File",
          otaScript,
          "-JobFile",
          jobPath,
        ],
        {
          cwd: path.dirname(otaScript),
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        },
      );
      child.unref();
    }

    const sizeMb = (release.manifest.sizeBytes / (1024 * 1024)).toFixed(1);
    return NextResponse.json(
      {
        ok: true,
        mode: "ota",
        targetVersion: release.manifest.version,
        sizeBytes: release.manifest.sizeBytes,
        message: `กำลังดาวน์โหลดและติดตั้งอัปเดต v${release.manifest.version} (${sizeMb} MB) อัตโนมัติ — ข้อมูลสำนวนและรหัสสิทธิ์อยู่ครบ โปรแกรมจะเปิดรุ่นใหม่ให้ใน ~10 วินาที`,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // 2. Fallback path for Git developer installations
  if (!gitInfo.gitAvailable || !gitInfo.tracked) {
    return NextResponse.json(
      {
        error:
          "โฟลเดอร์โปรแกรมนี้ยังไม่มีสคริปต์อัปเดต OTA (apply-ota-update.ps1) กรุณาติดตั้งรุ่น v2.1.0 ขึ้นไปเพื่อเปิดใช้งานอัปเดตผ่านเน็ต 1 คลิก",
        code: "NON_GIT_INSTALL",
      },
      { status: 400 },
    );
  }

  const updaterBat = path.join(process.cwd(), "desktop-kit", "update-app.bat");
  try {
    await fs.access(updaterBat);
  } catch {
    return NextResponse.json(
      { error: "ไม่พบไฟล์อัปเดต desktop-kit/update-app.bat กรุณาดึงไฟล์ล่าสุดจากโฟลเดอร์ติดตั้ง" },
      { status: 404 },
    );
  }

  const child = spawn("cmd.exe", ["/c", "start", "Update GPC Drafter", updaterBat], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  return NextResponse.json({
    ok: true,
    mode: "git",
    message: "เริ่มหน้าต่างอัปเดตโปรแกรมแล้ว (ระบบจะหยุดบริการ สำรองข้อมูล ตรวจสอบผลทุกขั้น และเปิดรุ่นใหม่ให้)",
  });
}
