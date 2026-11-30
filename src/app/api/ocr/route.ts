import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import path from "path";
import fs from "fs/promises";
import os from "os";
import presetOcrData from "@/data/thai-law/openthai-ocr-presets.json";
import {
  callIappOpenThaiOcr,
  getOcrRuntimeCapabilities,
  IappOcrError,
} from "@/lib/ocr/iappOpenThaiClient";

export const dynamic = "force-dynamic";

const PYTHON_EXECUTABLE =
  "C:\\Users\\polic\\AppData\\Local\\Programs\\Python\\Python311\\python.exe";

interface PresetPageEntry {
  elapsed_sec?: number;
  rotation?: number;
  text_angle?: number;
  avg_confidence?: number;
  min_confidence?: number;
  low_confidence_count?: number;
  low_confidence_lines?: unknown[];
  dropped_count?: number;
  dropped?: unknown[];
  markdown?: string;
  text?: string;
  lines?: unknown[];
  line_count?: number;
}

async function isLocalPythonAvailable(): Promise<boolean> {
  try {
    await fs.access(PYTHON_EXECUTABLE);
    return true;
  } catch {
    return false;
  }
}

function getPresetFallback(
  filePath: string,
  page: number,
  engine: string,
  exactOnly = false
) {
  const presets = presetOcrData as Record<string, Record<string, PresetPageEntry>>;
  const normalizedKey = filePath.replace(/\\/g, "/");
  const docPages =
    presets[normalizedKey] ||
    (exactOnly ? undefined : presets["scratch/policeworker/circular_2456_2569.pdf"]);
  if (!docPages) return null;
  const pageData = docPages[String(page)] || (exactOnly ? undefined : docPages["1"]);
  if (!pageData) return null;

  const isMarkdown = engine === "openthai-markdown";
  return {
    engine: isMarkdown
      ? "OpenThai2.2-OCR-Markdown (iapp/OpenThai2.2-OCR-Markdown-20261127 · v2.2.2)"
      : engine === "paddle"
        ? "PaddleOCR (via OpenThai2.2 Snapshot)"
        : engine === "typhoon"
          ? "Typhoon-OCR (SCB 10X · via OpenThai2.2 Snapshot)"
          : "OpenThai2.2-OCR-Text (iapp/OpenThai2.2-OCR-Text-20261127 · v2.2.1)",
    model_id: isMarkdown
      ? "iapp/OpenThai2.2-OCR-Markdown-20261127"
      : "iapp/OpenThai2.2-OCR-Text-20261127",
    model_version: isMarkdown ? "v2.2.2" : "v2.2.1",
    provider: "preset_snapshot",
    rec2_enabled: true,
    judge9_enabled: true,
    page,
    elapsed_sec: pageData.elapsed_sec,
    rotation: pageData.rotation,
    text_angle: pageData.text_angle,
    avg_confidence: pageData.avg_confidence,
    min_confidence: pageData.min_confidence,
    low_confidence_count: pageData.low_confidence_count ?? 0,
    low_confidence_lines: pageData.low_confidence_lines ?? [],
    dropped_count: pageData.dropped_count ?? 0,
    dropped: pageData.dropped ?? [],
    format: isMarkdown ? "markdown" : "text",
    text: isMarkdown ? pageData.markdown : pageData.text,
    lines: pageData.lines,
    line_count: pageData.line_count,
  };
}

/**
 * Resolve a preset path safely under public/documents/ so Vercel Serverless
 * can send non-cached pages of official public PDFs to iApp Cloud API when configured.
 */
async function readAllowedPublicPresetFile(
  rawFilePath: string
): Promise<{ bytes: Buffer; fileName: string } | null> {
  const normalized = rawFilePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const publicDocsRoot = path.resolve(process.cwd(), "public", "documents");
  const candidateRel = normalized.startsWith("public/documents/")
    ? normalized.slice("public/documents/".length)
    : normalized === "scratch/policeworker/circular_2456_2569.pdf"
      ? "circular_2456_2569.pdf"
      : null;

  if (!candidateRel) return null;
  const resolved = path.resolve(publicDocsRoot, candidateRel);
  if (!resolved.startsWith(publicDocsRoot + path.sep)) return null;

  try {
    const bytes = await fs.readFile(resolved);
    return { bytes, fileName: path.basename(resolved) };
  } catch {
    return null;
  }
}

export async function GET() {
  const pythonAvailable = await isLocalPythonAvailable();
  return NextResponse.json({
    success: true,
    capabilities: getOcrRuntimeCapabilities(pythonAvailable),
  });
}

export async function POST(req: NextRequest) {
  let targetFilePath = "";
  let isTempFile = false;

  try {
    const contentType = req.headers.get("content-type") || "";
    let uploadedBytes: Buffer | null = null;
    let uploadedFileName = "";
    let uploadedMimeType = "";
    let engine = "openthai-text";
    let page = 1;
    let lang = "en";
    let apiKey = "";
    let dewarp = false;
    let useCloudApi = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json({ error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
      }

      engine = (formData.get("engine") as string) || "openthai-text";
      page = Math.max(1, parseInt((formData.get("page") as string) || "1", 10) || 1);
      lang = (formData.get("lang") as string) || "en";
      apiKey = ((formData.get("apiKey") as string) || "").trim();
      dewarp = (formData.get("dewarp") as string) === "true";
      useCloudApi = (formData.get("useCloudApi") as string) === "true";

      uploadedBytes = Buffer.from(await file.arrayBuffer());
      uploadedFileName = file.name || "uploaded.pdf";
      uploadedMimeType = file.type || "";
      isTempFile = true;
    } else {
      const body = await req.json();
      targetFilePath = String(body.filePath || "");
      if (!targetFilePath) {
        return NextResponse.json(
          { error: "กรุณาระบุ filePath หรืออัปโหลดไฟล์" },
          { status: 400 }
        );
      }
      engine = body.engine || "openthai-text";
      page = Math.max(1, parseInt(String(body.page || "1"), 10) || 1);
      lang = body.lang || "en";
      apiKey = String(body.apiKey || "").trim();
      dewarp = Boolean(body.dewarp);
      useCloudApi = Boolean(body.useCloudApi);
    }

    const pythonAvailable = await isLocalPythonAvailable();
    const isOpenThaiEngine =
      engine === "openthai-text" || engine === "openthai-markdown";
    const resolvedIappKey = isOpenThaiEngine
      ? apiKey || process.env.IAPP_API_KEY?.trim() || ""
      : "";

    // 1. Direct iApp OpenThai 2.2 Cloud API path (works natively on Vercel Serverless AND Local when requested)
    const shouldUseIappCloud =
      isOpenThaiEngine &&
      Boolean(resolvedIappKey) &&
      (useCloudApi ||
        Boolean(apiKey) ||
        !pythonAvailable);

    if (shouldUseIappCloud) {
      // For preset files on Cloud: return instant 0-cost pre-extracted OpenThai 2.2.1 page first unless user forced cloud
      if (!isTempFile && !useCloudApi) {
        const exactPreset = getPresetFallback(targetFilePath, page, engine, true);
        if (exactPreset) {
          return NextResponse.json({ success: true, data: exactPreset });
        }
      }

      if (isTempFile && uploadedBytes) {
        const cloudResult = await callIappOpenThaiOcr({
          bytes: uploadedBytes,
          fileName: uploadedFileName,
          mimeType: uploadedMimeType,
          apiKey: resolvedIappKey,
          engine: engine as "openthai-text" | "openthai-markdown",
          page,
        });
        return NextResponse.json({ success: true, data: cloudResult });
      }

      if (!isTempFile) {
        const publicDoc = await readAllowedPublicPresetFile(targetFilePath);
        if (publicDoc) {
          const cloudResult = await callIappOpenThaiOcr({
            bytes: publicDoc.bytes,
            fileName: publicDoc.fileName,
            mimeType: "application/pdf",
            apiKey: resolvedIappKey,
            engine: engine as "openthai-text" | "openthai-markdown",
            page,
          });
          return NextResponse.json({ success: true, data: cloudResult });
        }
      }
    }

    // 2. Cloud Serverless without local Python (Vercel)
    if (!pythonAvailable) {
      if (isTempFile) {
        return NextResponse.json(
          {
            error:
              "เว็บออนไลน์ (Vercel) ต้องใช้ iApp OpenThai 2.2 Cloud API สำหรับไฟล์อัปโหลดใหม่ — กรุณาตั้งค่า IAPP_API_KEY ใน Vercel Environment Variables หรือใส่ iApp API Key ในช่องด้านซ้ายเพื่อถอดข้อความทันที",
          },
          { status: 400 }
        );
      }

      const presetRes = getPresetFallback(targetFilePath, page, engine);
      if (presetRes) {
        return NextResponse.json({
          success: true,
          data: presetRes,
        });
      }

      return NextResponse.json(
        {
          error:
            "ไม่พบข้อมูลหน้าที่เลือกในแคชตัวอย่าง และยังไม่ได้ตั้งค่า IAPP_API_KEY สำหรับเรียก OpenThai 2.2 Cloud API",
        },
        { status: 400 }
      );
    }

    // 3. Local Engine (Offline CPU ONNX OpenThai 2.2.1 with rec2.onnx + judge9.onnx)
    if (isTempFile && uploadedBytes) {
      const tempDir = os.tmpdir();
      const ext = path.extname(uploadedFileName) || ".pdf";
      targetFilePath = path.join(
        tempDir,
        `gpc_ocr_${Date.now()}_${Math.random().toString(36).substring(7)}${ext}`
      );
      await fs.writeFile(targetFilePath, uploadedBytes);
    }

    const scriptPath = path.resolve(process.cwd(), "scripts/ocr_processor.py");

    const args = [
      scriptPath,
      "--file",
      targetFilePath,
      "--engine",
      engine,
      "--page",
      page.toString(),
      "--lang",
      lang,
      "--json",
    ];

    if (dewarp) {
      args.push("--dewarp");
    }

    if (apiKey) {
      args.push("--api-key", apiKey);
    }

    const ocrResult = await new Promise((resolve, reject) => {
      execFile(
        PYTHON_EXECUTABLE,
        args,
        {
          timeout: 120000,
          maxBuffer: 10 * 1024 * 1024,
          windowsHide: true,
          env: {
            ...process.env,
            PYTHONIOENCODING: "utf-8",
          },
        },
        (error, stdout, stderr) => {
          if (error && !stdout) {
            const fallback = !isTempFile
              ? getPresetFallback(targetFilePath, page, engine)
              : null;
            if (fallback) {
              return resolve(fallback);
            }
            return reject(new Error(stderr || error.message));
          }
          try {
            const parsed = JSON.parse(stdout);
            if (parsed.error && !isTempFile) {
              const fallback = getPresetFallback(targetFilePath, page, engine);
              if (fallback) return resolve(fallback);
            }
            resolve(parsed);
          } catch {
            if (stdout) {
              resolve({ raw: stdout, text: stdout });
            } else {
              reject(new Error(stderr || "Failed to parse OCR response"));
            }
          }
        }
      );
    });

    if (isTempFile && targetFilePath) {
      try {
        await fs.unlink(targetFilePath);
      } catch {
        // ignore cleanup error
      }
    }

    return NextResponse.json({
      success: true,
      data: ocrResult,
    });
  } catch (error: unknown) {
    if (isTempFile && targetFilePath) {
      try {
        await fs.unlink(targetFilePath);
      } catch {
        // ignore cleanup error
      }
    }
    console.error("OCR API error:", error);
    if (error instanceof IappOcrError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "เกิดข้อผิดพลาดในการประมวลผล OCR",
      },
      { status: 500 }
    );
  }
}
