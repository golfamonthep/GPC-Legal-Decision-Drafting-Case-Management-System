import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { normalizeThaiText } from "./proofreader";
import type { OcrLineEntry } from "./types";

export const IAPP_OCR_URL = "https://api.iapp.co.th/v3/store/ocr/document/markdown";
export const DEFAULT_LOCAL_OCR_WORKER_URL = "http://127.0.0.1:4325";

function getLocalWorkerUrl(): string {
  const raw = (process.env.LOCAL_OCR_WORKER_URL || DEFAULT_LOCAL_OCR_WORKER_URL).trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return parsed.origin;
    }
  } catch {
    // ignore invalid override
  }
  return DEFAULT_LOCAL_OCR_WORKER_URL;
}

function getLocalPythonCandidates(): string[] {
  const localAppData = process.env.LOCALAPPDATA || "";
  const list = [
    process.env.GPC_BUNDLED_PYTHON || "",
    process.env.LOCAL_PYTHON_EXE || "",
    path.resolve(process.cwd(), "..", "runtime", "python", "python.exe"),
    path.resolve(process.cwd(), "runtime", "python", "python.exe"),
    localAppData ? path.join(localAppData, "Programs", "Python", "Python311", "python.exe") : "",
    localAppData ? path.join(localAppData, "Programs", "Python", "Python312", "python.exe") : "",
    localAppData ? path.join(localAppData, "Programs", "Python", "Python313", "python.exe") : "",
    "C:\\Python311\\python.exe",
    "C:\\Python312\\python.exe",
    "C:\\Users\\polic\\AppData\\Local\\Programs\\Python\\Python311\\python.exe",
  ].filter(Boolean);
  return Array.from(new Set(list));
}

const LOCAL_OCR_SCRIPT_CANDIDATES = [
  path.resolve(process.cwd(), "..", "scripts", "ocr_processor.py"),
  path.resolve(process.cwd(), "scripts", "ocr_processor.py"),
  "C:\\Users\\polic\\.codex\\skills\\openthai-ocr\\scripts\\ocr_read.py",
];

export interface OcrCapabilities {
  localPythonAvailable: boolean;
  localWarmWorkerAvailable: boolean;
  dewarpModelAvailable: boolean;
  iappApiConfigured: boolean;
}

export interface OcrRunResult {
  text: string;
  lines: OcrLineEntry[];
  avg_confidence: number | null;
  confidence_unknown: boolean;
  dropped_count: number;
  low_confidence_count: number;
  blank_page: boolean;
  engine: string;
  provider: "local_onnx" | "iapp_cloud_api";
}

async function checkCommandExists(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(cmd, ["--version"], { timeout: 2500 }, (err) => {
      resolve(!err);
    });
  });
}

async function checkDewarpModelsExist(): Promise<boolean> {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
  const bases = [
    path.resolve(process.cwd(), "..", "tools", "openthai2-ocr-text", "dewarp"),
    "C:\\Users\\polic\\.codex\\skills\\openthai-ocr\\models\\openthai2-ocr-text\\dewarp",
  ];
  for (const dir of bases) {
    try {
      await fs.access(path.join(dir, "dewarp_mask.onnx"));
      try {
        await fs.access(path.join(dir, "inference.onnx"));
        return true;
      } catch {
        await fs.access(path.join(dir, "uvdoc.onnx"));
        return true;
      }
    } catch {
      // continue
    }
  }
  return false;
}

async function checkWarmWorkerHealth(): Promise<boolean> {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 500);
  try {
    const res = await fetch(`${getLocalWorkerUrl()}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; warm?: boolean };
    return Boolean(data.ok && data.warm !== false);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLocalOcrTools(): Promise<{ pythonExe: string; scriptPath: string } | null> {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return null;
  let py = "";
  for (const cand of getLocalPythonCandidates()) {
    try {
      await fs.access(cand);
      py = cand;
      break;
    } catch {
      // continue
    }
  }
  if (!py) {
    for (const cmd of ["python", "python3"]) {
      if (await checkCommandExists(cmd)) {
        py = cmd;
        break;
      }
    }
  }
  if (!py) return null;
  for (const sc of LOCAL_OCR_SCRIPT_CANDIDATES) {
    try {
      await fs.access(sc);
      return { pythonExe: py, scriptPath: sc };
    } catch {
      // continue
    }
  }
  return null;
}

export async function getOcrCapabilities(): Promise<OcrCapabilities> {
  const [warm, local, dewarp] = await Promise.all([
    checkWarmWorkerHealth(),
    resolveLocalOcrTools(),
    checkDewarpModelsExist(),
  ]);
  return {
    localPythonAvailable: Boolean(local) || warm,
    localWarmWorkerAvailable: warm,
    dewarpModelAvailable: dewarp,
    iappApiConfigured: Boolean((process.env.IAPP_API_KEY || "").trim()),
  };
}

function markdownToPlainText(md: string): string {
  return normalizeThaiText(
    String(md || "")
      .replace(/<\/tr>/gi, "\n")
      .replace(/<\/t[hd]>\s*<t[hd][^>]*>/gi, " | ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(?:table|thead|tbody|tfoot|tr|th|td|p|div|span)[^>]*>/gi, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1"),
  );
}

/**
 * GPC-19: Never fabricate 0.96 confidence for Cloud API responses that do not report measured confidence!
 */
export async function runCloudIappOcr(params: {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  apiKey: string;
}): Promise<OcrRunResult> {
  const fd = new FormData();
  const blob = new Blob([new Uint8Array(params.bytes)], {
    type: params.mimeType || "image/png",
  });
  fd.append("file", blob, params.fileName || "page.png");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    const res = await fetch(IAPP_OCR_URL, {
      method: "POST",
      headers: { apikey: params.apiKey },
      body: fd,
      signal: controller.signal,
    });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? "iApp API Key ไม่ถูกต้องหรือหมดอายุ"
          : res.status === 402
            ? "เครดิต iApp OpenThai API หมด กรุณาเติมเครดิต"
            : `iApp Cloud OCR ตอบกลับสถานะ HTTP ${res.status}`,
      );
    }
    const pages = Array.isArray(raw.pages) ? raw.pages : [];
    const md = pages.length
      ? pages.map((p: Record<string, unknown>) => String(p.markdown || p.text || "")).join("\n\n")
      : String(raw.markdown || raw.text || "");
    const text = markdownToPlainText(md);
    const measuredAvg =
      typeof raw.avg_confidence === "number" && Number.isFinite(raw.avg_confidence)
        ? raw.avg_confidence
        : null;
    const lines: OcrLineEntry[] = text
      .split("\n")
      .filter((l) => l.trim())
      .map((l, i) => ({ text: l, confidence: measuredAvg, row: i }));
    return {
      text,
      lines,
      avg_confidence: measuredAvg,
      confidence_unknown: measuredAvg === null,
      dropped_count: 0,
      low_confidence_count: 0,
      blank_page: !text.trim(),
      engine: "iApp OpenThai 2.2 Cloud API",
      provider: "iapp_cloud_api",
    };
  } finally {
    clearTimeout(timer);
  }
}

function parseLocalOpenThaiPayload(parsed: Record<string, unknown>, engineLabel: string): OcrRunResult {
  const text = normalizeThaiText(String(parsed.text || ""));
  const measuredAvg =
    typeof parsed.avg_confidence === "number" && Number.isFinite(parsed.avg_confidence)
      ? parsed.avg_confidence
      : null;
  const lines: OcrLineEntry[] = Array.isArray(parsed.lines)
    ? parsed.lines.map((ln: Record<string, unknown>, idx: number) => ({
        text: String(ln.text || ""),
        confidence:
          typeof ln.confidence === "number" && Number.isFinite(ln.confidence)
            ? ln.confidence
            : measuredAvg,
        row: Number(ln.row ?? idx),
      }))
    : [];
  const droppedCount = Number(
    parsed.dropped_count ?? (Array.isArray(parsed.dropped) ? parsed.dropped.length : 0),
  );
  const lowConfCount = Number(
    parsed.low_confidence_count ??
      lines.filter((l) => typeof l.confidence === "number" && l.confidence < 0.9).length,
  );
  return {
    text,
    lines,
    avg_confidence: measuredAvg,
    confidence_unknown: measuredAvg === null,
    dropped_count: Number.isFinite(droppedCount) ? droppedCount : 0,
    low_confidence_count: Number.isFinite(lowConfCount) ? lowConfCount : 0,
    blank_page: !text.trim(),
    engine: engineLabel,
    provider: "local_onnx",
  };
}

async function tryWarmWorkerOcr(params: {
  bytes: Buffer;
  dewarp?: boolean;
}): Promise<OcrRunResult | null> {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const url = `${getLocalWorkerUrl()}/ocr?dewarp=${params.dewarp ? "1" : "0"}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(params.bytes),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as Record<string, unknown>;
    return parseLocalOpenThaiPayload(parsed, "OpenThai 2.2.1 OCR (Warm RAM · judge9)");
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function runLocalOpenThaiOcr(params: {
  bytes: Buffer;
  fileName: string;
  dewarp?: boolean;
}): Promise<OcrRunResult> {
  // Fast path: persistent in-RAM OpenThai 2.2.1 worker (~0.32s/page)
  const warmResult = await tryWarmWorkerOcr({ bytes: params.bytes, dewarp: params.dewarp });
  if (warmResult) return warmResult;

  // Fallback path: invoke Python CLI script
  const tools = await resolveLocalOcrTools();
  if (!tools) {
    throw new Error("ไม่พบเครื่องมือ OpenThai 2.2 OCR บนเครื่องนี้");
  }
  const ext = path.extname(params.fileName || ".png") || ".png";
  const tmpFile = path.join(os.tmpdir(), `gpc_drafter_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  await fs.writeFile(tmpFile, params.bytes);
  try {
    const isReadPy = tools.scriptPath.endsWith("ocr_read.py");
    const args = isReadPy
      ? [tools.scriptPath, tmpFile, "--paragraphs", "--json", ...(params.dewarp ? ["--dewarp"] : [])]
      : [
          tools.scriptPath,
          "--file",
          tmpFile,
          "--engine",
          "openthai-text",
          "--page",
          "1",
          "--json",
          ...(params.dewarp ? ["--dewarp"] : []),
        ];

    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        tools.pythonExe,
        args,
        { timeout: 90_000, maxBuffer: 15 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: "1" } },
        (err, out, errOut) => {
          if (err) reject(new Error(errOut || err.message));
          else resolve(out);
        },
      );
    });
    const jsonStart = stdout.indexOf("{");
    const parsed = JSON.parse(jsonStart >= 0 ? stdout.slice(jsonStart) : stdout) as Record<string, unknown>;
    return parseLocalOpenThaiPayload(parsed, "OpenThai 2.2.1 OCR (Offline CPU · judge9)");
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}
