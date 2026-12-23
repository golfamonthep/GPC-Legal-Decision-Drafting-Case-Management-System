/**
 * 1-Command OTA Release Publisher for GPC Legal Decision Drafter.
 * Builds the standalone Next.js app bundle, zips ONLY the app payload (excluding data/, .env*, access-vault.json),
 * computes exact SHA-256, uploads directly to Private Vercel Blob via presigned PUT URL (using master PORTAL_SYNC_TOKEN),
 * and publishes latest-manifest.json so all v2.1.0+ officer PCs update in 1 click!
 *
 * Usage: node installer/scripts/publish-ota-release.mjs [--notes "คำอธิบายการอัปเดต"] [--skip-build]
 */
import crypto from "crypto";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..", "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[k] = next;
        i += 1;
      } else {
        out[k] = "1";
      }
    }
  }
  return out;
}

function resolveMasterSyncToken() {
  if (process.env.PORTAL_SYNC_TOKEN && process.env.PORTAL_SYNC_TOKEN.trim()) {
    return process.env.PORTAL_SYNC_TOKEN.trim();
  }
  const candidates = [
    path.join(appRoot, ".env.local"),
    "C:\\APP\\gpc-drafter-web\\.env.local",
  ];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*PORTAL_SYNC_TOKEN\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  throw new Error("PORTAL_SYNC_TOKEN not found in env or .env.local");
}

function resolveGitCommitSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], {
      cwd: appRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function copyDirClean(src, dst, skipNames = new Set()) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skipNames.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(s, d, new Set());
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const portalUrl = (args["portal-url"] || process.env.PORTAL_SYNC_URL || "https://gpc-drafter-web.vercel.app").replace(/\/+$/, "");
  const notes = args.notes || "อัปเดตปรับปรุงความเสถียรและฟีเจอร์ล่าสุดของโปรแกรม";
  const skipBuild = args["skip-build"] === "1";

  const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8"));
  const version = String(pkg.version || "").trim();
  const commitSha = resolveGitCommitSha();
  const masterToken = resolveMasterSyncToken();

  console.log(`=== Publishing GPC-Drafter OTA Release v${version} (${commitSha || "no-git"}) ===`);

  // 1. Build standalone Next.js bundle unless --skip-build
  if (!skipBuild) {
    console.log("[1/4] Building Next.js standalone bundle...");
    execFileSync("cmd.exe", ["/c", "npm.cmd", "run", "build"], {
      cwd: appRoot,
      env: { ...process.env, GPC_STANDALONE_BUILD: "1" },
      stdio: "inherit",
    });
  }

  const standaloneDir = path.join(appRoot, ".next", "standalone");
  if (!fs.existsSync(path.join(standaloneDir, "server.js"))) {
    throw new Error(`Standalone server.js not found at ${standaloneDir}`);
  }

  // 2. Assemble clean OTA payload directory (ZERO data/, .env*, access-vault.json!)
  console.log("[2/4] Packaging clean app-only OTA zip...");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gpc-ota-pub-"));
  const stageDir = path.join(tmpDir, "app");
  const zipPath = path.join(tmpDir, `app-v${version}.zip`);

  try {
    copyDirClean(standaloneDir, stageDir, new Set(["data", ".env", ".env.local", "access-vault.json"]));
    copyDirClean(path.join(appRoot, ".next", "static"), path.join(stageDir, ".next", "static"));
    copyDirClean(path.join(appRoot, "public"), path.join(stageDir, "public"));
    fs.mkdirSync(path.join(stageDir, "desktop-kit"), { recursive: true });
    fs.copyFileSync(
      path.join(appRoot, "desktop-kit", "ocr_worker.py"),
      path.join(stageDir, "desktop-kit", "ocr_worker.py"),
    );

    // Create compressed ZIP using built-in .NET ZipFile (fast, universal on Windows)
    const psZip = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`;
    execFileSync("powershell.exe", ["-NoProfile", "-Command", psZip], { stdio: "inherit" });

    const zipBuf = fs.readFileSync(zipPath);
    const sizeBytes = zipBuf.length;
    const sha256 = crypto.createHash("sha256").update(zipBuf).digest("hex");
    console.log(`[OK] Packaged app-v${version}.zip (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB · sha256=${sha256.slice(0, 16)}...)`);

    // 3. Request short-lived presigned PUT URL from portal (master token only)
    console.log(`[3/4] Uploading OTA zip to ${portalUrl} (Private Vercel Blob)...`);
    const prepRes = await fetch(`${portalUrl}/api/sync/release`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sync-token": masterToken,
      },
      body: JSON.stringify({ action: "prepare_upload", version, sizeBytes }),
    });
    const prepData = await prepRes.json();
    if (!prepRes.ok || !prepData?.uploadUrl || !prepData?.pathname) {
      throw new Error(`prepare_upload failed (${prepRes.status}): ${prepData?.error || "unknown error"}`);
    }

    const putRes = await fetch(prepData.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "application/zip",
        "x-content-type": "application/zip",
        "Content-Length": String(sizeBytes),
      },
      body: zipBuf,
    });
    if (!putRes.ok) {
      const errTxt = await putRes.text().catch(() => "");
      throw new Error(`Blob PUT upload failed (${putRes.status}): ${errTxt.slice(0, 200)}`);
    }

    // 4. Publish verified manifest
    console.log("[4/4] Publishing latest-manifest.json...");
    const pubRes = await fetch(`${portalUrl}/api/sync/release`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sync-token": masterToken,
      },
      body: JSON.stringify({
        action: "publish_manifest",
        version,
        commitSha,
        sha256,
        sizeBytes,
        pathname: prepData.pathname,
        notes,
      }),
    });
    const pubData = await pubRes.json();
    if (!pubRes.ok || !pubData?.ok) {
      throw new Error(`publish_manifest failed (${pubRes.status}): ${pubData?.error || "unknown error"}`);
    }

    console.log(`\n[SUCCESS] Published OTA release v${version} (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
    console.log(`All v2.1.0+ officer PCs will now see 1-Click Update automatically!`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("OTA_PUBLISH_ERROR:", err instanceof Error ? err.message : err);
  process.exit(1);
});
