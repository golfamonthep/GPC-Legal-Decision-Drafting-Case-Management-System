import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = 40 * 1024 * 1024; // 40 MB safety cap
const VALID_GOOGLE_ID = /^[a-zA-Z0-9_-]{10,120}$/;

function buildGooglePdfUpstreamUrl(kind: string, id: string): string | null {
  if (!VALID_GOOGLE_ID.test(id)) return null;
  if (kind === "gdrive") {
    return `https://drive.google.com/uc?export=download&id=${id}`;
  }
  if (kind === "gdocs") {
    return `https://docs.google.com/document/d/${id}/export?format=pdf`;
  }
  if (kind === "gsheets") {
    return `https://docs.google.com/spreadsheets/d/${id}/export?format=pdf`;
  }
  return null;
}

export async function GET(req: NextRequest) {
  const kind = (req.nextUrl.searchParams.get("kind") || "").trim();
  const id = (req.nextUrl.searchParams.get("id") || "").trim();

  const upstreamUrl = buildGooglePdfUpstreamUrl(kind, id);
  if (!upstreamUrl) {
    return NextResponse.json(
      { code: "INVALID_PARAMS", error: "รหัสเอกสาร Google Drive ไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(upstreamUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; GPC-LegalLibrary/2.0)",
        Accept: "application/pdf,application/octet-stream,*/*",
      },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json(
        { code: "UPSTREAM_ERROR", error: `ไม่สามารถดึงไฟล์ต้นฉบับได้ (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const contentLength = Number(res.headers.get("content-length") || "0");
    if (contentLength > MAX_PDF_BYTES) {
      return NextResponse.json(
        { code: "NOT_DIRECT_PDF", error: "ไฟล์มีขนาดใหญ่เกินขีดจำกัดพรีวิว" },
        { status: 422 }
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_PDF_BYTES) {
      return NextResponse.json(
        { code: "NOT_DIRECT_PDF", error: "ไฟล์มีขนาดใหญ่เกินขีดจำกัดพรีวิว" },
        { status: 422 }
      );
    }

    const bytes = new Uint8Array(arrayBuffer);
    // Verify PDF magic header (%PDF-) to avoid passing Google Drive HTML warning/non-PDF pages to PDF.js
    const isPdf =
      bytes.length >= 5 &&
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 && // F
      bytes[4] === 0x2d; // -

    if (!isPdf) {
      return NextResponse.json(
        {
          code: "NOT_DIRECT_PDF",
          error: "ต้นฉบับไม่ใช่ไฟล์ PDF โดยตรง (อาจเป็นไฟล์ภาพ/เอกสารอื่นหรือไฟล์ขนาดใหญ่)",
        },
        { status: 422 }
      );
    }

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline",
        "Content-Length": String(bytes.byteLength),
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { code: "FETCH_FAILED", error: "เชื่อมต่อ Google Drive หมดเวลา กรุณาลองใหม่หรือเปิดแท็บใหม่" },
      { status: 504 }
    );
  }
}
