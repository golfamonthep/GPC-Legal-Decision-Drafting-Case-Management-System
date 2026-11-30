export const IAPP_MARKDOWN_ENDPOINT =
  "https://api.iapp.co.th/v3/store/ocr/document/markdown";

export const IAPP_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per iApp v3 API spec

export interface IappOcrRequest {
  bytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  apiKey: string;
  engine: "openthai-text" | "openthai-markdown";
  page?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface IappOcrResult {
  engine: string;
  model_id: string;
  model_version: string;
  provider: "iapp_cloud_api";
  format: "markdown" | "text";
  page: number;
  total_pages: number;
  elapsed_sec: number;
  text: string;
  markdown: string;
  lines: Array<{ text: string; confidence: number; row: number }>;
  line_count: number;
}

export class IappOcrError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "IappOcrError";
    this.status = status;
  }
}

/**
 * Normalize split Thai sara-am (U+0E4D + U+0E32 -> U+0E33) per OpenThai 2.2 standard_output=True.
 */
export function normalizeThaiSaraAm(text: string): string {
  return String(text || "").replace(/\u0e4d\u0e32/g, "\u0e33");
}

/**
 * Convert OpenThai 2.2 Markdown + HTML tables into clean readable plain text
 * when the caller requested the plain-text mode via iApp Cloud API.
 */
export function markdownToPlainText(markdown: string): string {
  return normalizeThaiSaraAm(markdown)
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/t[hd]>\s*<t[hd][^>]*>/gi, " | ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:table|thead|tbody|tfoot|tr|th|td|p|div|span)[^>]*>/gi, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function resolveMimeType(fileName: string, provided?: string): string {
  if (provided && provided !== "application/octet-stream") return provided;
  const ext = fileName.toLowerCase().split(".").pop() || "";
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "tif":
    case "tiff":
      return "image/tiff";
    case "bmp":
      return "image/bmp";
    default:
      return "application/octet-stream";
  }
}

interface IappPagePayload {
  page?: number;
  markdown?: string;
  text?: string;
}

interface IappRawResponse {
  markdown?: string;
  text?: string;
  result?: string;
  pages?: IappPagePayload[];
  message?: string;
  error?: string;
}

export function extractIappPageMarkdown(
  raw: IappRawResponse,
  requestedPage: number
): { markdown: string; totalPages: number; resolvedPage: number } {
  const pages = Array.isArray(raw?.pages) ? raw.pages : [];
  if (pages.length > 0) {
    const exact =
      pages.find((p) => Number(p.page) === requestedPage) ||
      pages[requestedPage - 1] ||
      pages[0];
    const pageMd = normalizeThaiSaraAm(exact?.markdown || exact?.text || "");
    if (pageMd) {
      return {
        markdown: pageMd,
        totalPages: pages.length,
        resolvedPage: Number(exact?.page) || requestedPage || 1,
      };
    }
  }

  const fullMd = normalizeThaiSaraAm(
    raw?.markdown || raw?.text || raw?.result || ""
  );
  return {
    markdown: fullMd,
    totalPages: Math.max(1, pages.length),
    resolvedPage: requestedPage || 1,
  };
}

export async function callIappOpenThaiOcr(
  req: IappOcrRequest
): Promise<IappOcrResult> {
  const apiKey = String(req.apiKey || "").trim();
  if (!apiKey) {
    throw new IappOcrError(
      "ยังไม่ได้ตั้งค่า IAPP_API_KEY สำหรับเรียกใช้ iApp OpenThai 2.2 Cloud API",
      400
    );
  }
  if (!req.bytes || req.bytes.byteLength === 0) {
    throw new IappOcrError("ไฟล์ที่อัปโหลดว่างเปล่า", 400);
  }
  if (req.bytes.byteLength > IAPP_MAX_FILE_BYTES) {
    throw new IappOcrError("ไฟล์มีขนาดเกิน 50 MB (เกินขีดจำกัดของ iApp API)", 413);
  }

  const fetchImpl = req.fetchImpl ?? fetch;
  const page = Math.max(1, Math.floor(req.page || 1));
  const fileName = req.fileName || "document.pdf";
  const mimeType = resolveMimeType(fileName, req.mimeType);

  const form = new FormData();
  const copy = new Uint8Array(req.bytes.byteLength);
  copy.set(req.bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  form.append("file", blob, fileName);

  const controller = new AbortController();
  const timeoutMs = req.timeoutMs ?? 90_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const t0 = Date.now();
  let resp: Response;
  try {
    resp = await fetchImpl(IAPP_MARKDOWN_ENDPOINT, {
      method: "POST",
      headers: {
        apikey: apiKey,
      },
      body: form,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new IappOcrError(
        "การเชื่อมต่อ iApp OpenThai 2.2 Cloud API เกินเวลาที่กำหนด (Timeout)",
        504
      );
    }
    throw new IappOcrError(
      "ไม่สามารถเชื่อมต่อ iApp OpenThai 2.2 Cloud API ได้ กรุณาลองใหม่อีกครั้ง",
      502
    );
  }
  clearTimeout(timer);

  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new IappOcrError(
        "iApp API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน OCR Markdown API",
        401
      );
    }
    if (resp.status === 402 || resp.status === 429) {
      throw new IappOcrError(
        "โควตา iCredit (IC) ของบัญชี iApp หมดหรือเกินอัตราเรียกใช้งาน (0.15 IC/หน้า)",
        resp.status
      );
    }
    if (resp.status === 413) {
      throw new IappOcrError("ไฟล์มีขนาดใหญ่เกินกว่าที่ iApp API รองรับ (สูงสุด 50 MB)", 413);
    }
    throw new IappOcrError(
      `iApp OpenThai 2.2 Cloud API ส่งรหัสข้อผิดพลาด (${resp.status})`,
      502
    );
  }

  let body: IappRawResponse;
  try {
    body = (await resp.json()) as IappRawResponse;
  } catch {
    throw new IappOcrError("รูปแบบผลลัพธ์จาก iApp OpenThai 2.2 API ไม่ใช่ JSON ที่ถูกต้อง", 502);
  }

  const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(3));
  const { markdown, totalPages, resolvedPage } = extractIappPageMarkdown(body, page);
  const isMarkdown = req.engine === "openthai-markdown";
  const outputText = isMarkdown ? markdown : markdownToPlainText(markdown);

  if (!outputText.trim()) {
    throw new IappOcrError("iApp OpenThai 2.2 API ไม่พบข้อความในหน้าที่ระบุ", 422);
  }

  const lines = outputText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      text,
      confidence: 0.96,
      row: idx + 1,
    }));

  return {
    engine: isMarkdown
      ? "OpenThai2.2-OCR-Markdown (iApp Cloud API · DFlash2 · v2.2.2)"
      : "OpenThai2.2-OCR-Text (via iApp OpenThai 2.2 Cloud API · DFlash2)",
    model_id: "iapp/OpenThai2.2-OCR-Markdown-20261127",
    model_version: "v2.2.2",
    provider: "iapp_cloud_api",
    format: isMarkdown ? "markdown" : "text",
    page: resolvedPage,
    total_pages: totalPages,
    elapsed_sec: elapsedSec,
    text: outputText,
    markdown,
    lines,
    line_count: lines.length,
  };
}

export function getOcrRuntimeCapabilities(
  pythonAvailable: boolean,
  env: NodeJS.ProcessEnv = process.env
) {
  return {
    localPythonAvailable: pythonAvailable,
    iappApiConfigured: Boolean(env.IAPP_API_KEY && env.IAPP_API_KEY.trim().length > 0),
    remoteVllmConfigured: Boolean(
      env.OPENTHAI_MARKDOWN_API_URL && env.OPENTHAI_MARKDOWN_API_URL.trim().length > 0
    ),
    iappEndpoint: IAPP_MARKDOWN_ENDPOINT,
  };
}
