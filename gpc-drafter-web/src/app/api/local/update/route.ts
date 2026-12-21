import { execFile, spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import pkg from "../../../../../package.json";
import { compareSemver, isLocalOfficerMode, readLocalOfficerConfig } from "@/lib/localMode";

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

export async function GET() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  const [cfg, gitInfo] = await Promise.all([readLocalOfficerConfig(), readLocalGitInfo()]);
  const localVersion = pkg.version;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${cfg.portalUrl}/api/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    const remote = (await res.json().catch(() => ({}))) as {
      appVersion?: string;
      commitSha?: string;
    };
    const remoteVersion = String(remote.appVersion || "");
    const remoteCommit = String(remote.commitSha || "").slice(0, 7);

    // GPC-18: Never treat an OLDER remote version or untracked local copy SHA mismatch as "update available"!
    const semverDiff = remoteVersion ? compareSemver(remoteVersion, localVersion) : 0;
    const updateAvailable = Boolean(
      semverDiff > 0 ||
        (semverDiff === 0 &&
          gitInfo.tracked &&
          gitInfo.commit &&
          remoteCommit &&
          gitInfo.commit !== remoteCommit),
    );

    return NextResponse.json({
      online: res.ok,
      portalUrl: cfg.portalUrl,
      localVersion,
      localCommit: gitInfo.tracked ? gitInfo.commit : "",
      gitTracked: gitInfo.tracked,
      remoteVersion,
      remoteCommit,
      updateAvailable,
    });
  } catch {
    return NextResponse.json({
      online: false,
      portalUrl: cfg.portalUrl,
      localVersion,
      localCommit: gitInfo.tracked ? gitInfo.commit : "",
      gitTracked: gitInfo.tracked,
      remoteVersion: "",
      remoteCommit: "",
      updateAvailable: false,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function POST() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  const gitInfo = await readLocalGitInfo();
  if (!gitInfo.gitAvailable || !gitInfo.tracked) {
    return NextResponse.json(
      {
        error:
          "โฟลเดอร์โปรแกรมนี้ไม่ได้ติดตั้งผ่าน Git (ไม่สามารถสั่ง git pull อัตโนมัติได้) กรุณาดาวน์โหลดชุดติดตั้งรุ่นใหม่จากผู้ดูแลระบบแล้ววางทับโดยคงโฟลเดอร์ data/ เดิมไว้",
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
    message: "เริ่มหน้าต่างอัปเดตโปรแกรมแล้ว (ระบบจะหยุดบริการ สำรองข้อมูล ตรวจสอบผลทุกขั้น และเปิดรุ่นใหม่ให้)",
  });
}
