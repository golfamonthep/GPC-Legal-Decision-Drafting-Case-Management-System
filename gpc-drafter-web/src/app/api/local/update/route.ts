import { execFile, spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import pkg from "../../../../../package.json";
import { isLocalOfficerMode, readLocalOfficerConfig } from "@/lib/localMode";

export const dynamic = "force-dynamic";

function readLocalGitCommit(): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["rev-parse", "--short=7", "HEAD"],
      { cwd: process.cwd(), timeout: 2500 },
      (err, stdout) => {
        if (err) resolve("");
        else resolve(String(stdout || "").trim().slice(0, 7));
      },
    );
  });
}

export async function GET() {
  if (!isLocalOfficerMode()) {
    return NextResponse.json({ error: "ใช้ได้เฉพาะในโหมดโปรแกรมนิติกรบนเครื่อง" }, { status: 403 });
  }
  const [cfg, localCommit] = await Promise.all([readLocalOfficerConfig(), readLocalGitCommit()]);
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
    const updateAvailable = Boolean(
      (remoteVersion && remoteVersion !== localVersion) ||
        (localCommit && remoteCommit && localCommit !== remoteCommit),
    );
    return NextResponse.json({
      online: res.ok,
      portalUrl: cfg.portalUrl,
      localVersion,
      localCommit,
      remoteVersion,
      remoteCommit,
      updateAvailable,
    });
  } catch {
    return NextResponse.json({
      online: false,
      portalUrl: cfg.portalUrl,
      localVersion,
      localCommit,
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
  const updaterBat = path.join(process.cwd(), "desktop-kit", "update-app.bat");
  try {
    await fs.access(updaterBat);
  } catch {
    return NextResponse.json(
      { error: "ไม่พบไฟล์อัปเดต desktop-kit/update-app.bat กรุณาดึงไฟล์ล่าสุดจากโฟลเดอร์ติดตั้ง" },
      { status: 404 },
    );
  }

  // Launch updater in a detached Windows console so it can safely stop, backup, git pull, rebuild, and relaunch.
  const child = spawn("cmd.exe", ["/c", "start", "อัปเดตโปรแกรมร่างคำวินิจฉัย ก.พ.ค.ตร.", updaterBat], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  return NextResponse.json({
    ok: true,
    message: "เริ่มหน้าต่างอัปเดตโปรแกรมแล้ว (ระบบจะสำรองข้อมูล อัปเดต และเปิดโปรแกรมใหม่ให้อัตโนมัติ)",
  });
}
