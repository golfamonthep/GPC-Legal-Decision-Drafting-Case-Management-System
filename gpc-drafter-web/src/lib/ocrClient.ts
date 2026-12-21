import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { normalizeThaiText } from "./proofreader";

export const IAPP_OCR_URL = "https://api.iapp.co.th/v3/store/ocr/document/markdown";

const LOCAL_PYTHON_CANDIDATES = [
  process.env.LOCAL_PYTHON_EXE || "",
  "C:\\Users\\polic\\AppData\\Local\\Programs\\Python\\Python311\\python.exe",
].filter(Boolean);

const LOCAL_OCR_SCRIPT_CANDIDATES = [
  path.resolve(process.cwd(), "..", "scripts", "ocr_processor.py"),
  "C:\\Users\\polic\\.codex\\skills\\openthai-ocr\\scripts\\ocr_read.py",
];

export interface OcrCapabilities {
  localPythonAvailable: boolean;
  iappApiConfigured: boolean;
}

async function resolveLocalOcrTools(): Promise<{ pythonExe: string; scriptPath: string } | null> {
  if (process.env.VERCEL) return null;
  let py = "";
  for (const cand of LOCAL_PYTHON_CANDIDATES) {
    try {
      await fs.access(cand);
      py = cand;
      break;
    } catch {
      // continue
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
  const local = await resolveLocalOcrTools();
  return {
    localPythonAvailable: Boolean(local),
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

export async function runCloudIappOcr(params: {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  apiKey: string;
}): Promise<{
  text: string;
  lines: Array<{ text: string; confidence: number; row: number }>;
  avg_confidence: number;
  engine: string;
  provider: "iapp_cloud_api";
}> {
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
    const lines = text
      .split("\n")
      .filter((l) => l.trim())
      .map((l, i) => ({ text: l, confidence: 0.96, row: i }));
    return {
      text,
      lines,
      avg_confidence: 0.96,
      engine: "iApp OpenThai 2.2 Cloud API",
      provider: "iapp_cloud_api",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runLocalOpenThaiOcr(params: {
  bytes: Buffer;
  fileName: string;
  dewarp?: boolean;
}): Promise<{
  text: string;
  lines: Array<{ text: string; confidence: number; row: number }>;
  avg_confidence: number;
  engine: string;
  provider: "local_onnx";
}> {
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
    const parsed = JSON.parse(jsonStart >= 0 ? stdout.slice(jsonStart) : stdout);
    const text = normalizeThaiText(String(parsed.text || ""));
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.map((ln: Record<string, unknown>, idx: number) => ({
          text: String(ln.text || ""),
          confidence: Number(ln.confidence ?? parsed.avg_confidence ?? 0.95),
          row: Number(ln.row ?? idx),
        }))
      : [];
    return {
      text,
      lines,
      avg_confidence: Number(parsed.avg_confidence ?? 0.95),
      engine: "OpenThai 2.2.1 OCR (Offline CPU · judge9)",
      provider: "local_onnx",
    };
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}
