import { NextRequest, NextResponse } from "next/server";
import { isLocalOfficerMode } from "@/lib/localMode";
import { getOcrCapabilities, runCloudIappOcr, runLocalOpenThaiOcr } from "@/lib/ocrClient";
import { getActiveSession } from "@/lib/sessionServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const capabilities = await getOcrCapabilities();
  return NextResponse.json({ success: true, capabilities });
}

export async function POST(req: NextRequest) {
  const session = await getActiveSession(req);
  if (!session) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });

  try {
    const fd = await req.formData();
    const file = fd.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const fileName = file.name || "page.png";
    const mimeType = file.type || "image/png";
    const apiKey = String(fd.get("apiKey") || process.env.IAPP_API_KEY || "").trim();
    const dewarp = String(fd.get("dewarp") || "") === "true";
    const useCloudExplicit = String(fd.get("useCloudApi") || "") === "true";
    const localOnly =
      String(fd.get("localOnly") || "") === "true" ||
      (isLocalOfficerMode() && !useCloudExplicit);

    const caps = await getOcrCapabilities();

    // Auto-graceful Dewarp: enable UVDoc flattening automatically when inference.onnx is installed,
    // and cleanly fall back to standard OpenThai 2.2.1 OCR when optional UVDoc weights are absent.
    const requireDewarp = String(fd.get("requireDewarp") || "") === "true";
    if (dewarp && requireDewarp && !caps.dewarpModelAvailable && !useCloudExplicit) {
      return NextResponse.json(
        {
          error:
            "เครื่องนี้ยังไม่มีไฟล์โมเดลเสริมแก้ภาพโค้ง (dewarp/inference.onnx) กรุณาอ่านด้วยโหมดปกติ",
          code: "DEWARP_UNAVAILABLE",
        },
        { status: 400 },
      );
    }
    const effectiveDewarp = Boolean(dewarp && caps.dewarpModelAvailable);

    // GPC-19: Strict Local-Only guard — NEVER leak confidential scans to external Cloud API silently!
    if (localOnly) {
      if (!caps.localPythonAvailable) {
        return NextResponse.json(
          {
            error:
              "โหมด OCR ในเครื่องไม่พร้อมใช้งาน (ไม่พบ Python หรือ OpenThai 2.2 Worker) — ระบบหยุดไว้โดยไม่ส่งเอกสารออกภายนอก กรุณารันตัวติดตั้งใหม่",
            code: "LOCAL_OCR_UNAVAILABLE",
          },
          { status: 503 },
        );
      }
      const data = await runLocalOpenThaiOcr({ bytes, fileName, dewarp: effectiveDewarp });
      return NextResponse.json({ success: true, data });
    }

    if (useCloudExplicit) {
      if (!apiKey) {
        return NextResponse.json(
          { error: "กรุณาระบุ iApp API Key ก่อนใช้งานโหมด Cloud OCR" },
          { status: 400 },
        );
      }
      const data = await runCloudIappOcr({ bytes, fileName, mimeType, apiKey });
      return NextResponse.json({ success: true, data });
    }

    if (caps.localPythonAvailable) {
      const data = await runLocalOpenThaiOcr({ bytes, fileName, dewarp: effectiveDewarp });
      return NextResponse.json({ success: true, data });
    }

    if (apiKey) {
      const data = await runCloudIappOcr({ bytes, fileName, mimeType, apiKey });
      return NextResponse.json({ success: true, data });
    }

    return NextResponse.json(
      {
        error:
          "สำหรับไฟล์ PDF สแกนบน Vercel ต้องตั้งค่า IAPP_API_KEY (iApp OpenThai 2.2 Cloud API) หรือใช้โปรแกรมบนเครื่องนิติกรเพื่อรัน OpenThai 2.2.1 ออฟไลน์ฟรี",
      },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ประมวลผล OCR ไม่สำเร็จ" },
      { status: 500 },
    );
  }
}
