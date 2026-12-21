import { NextRequest, NextResponse } from "next/server";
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
    const useCloud = String(fd.get("useCloudApi") || "") === "true";

    const caps = await getOcrCapabilities();

    if (apiKey && (useCloud || !caps.localPythonAvailable)) {
      const data = await runCloudIappOcr({ bytes, fileName, mimeType, apiKey });
      return NextResponse.json({ success: true, data });
    }

    if (caps.localPythonAvailable) {
      const data = await runLocalOpenThaiOcr({ bytes, fileName, dewarp });
      return NextResponse.json({ success: true, data });
    }

    return NextResponse.json(
      {
        error:
          "สำหรับไฟล์ PDF สแกนบน Vercel ต้องตั้งค่า IAPP_API_KEY (iApp OpenThai 2.2 Cloud API) ใน Vercel Environment Variables หรือกรอกคีย์ชั่วคราวที่ปุ่มด้านบน",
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
