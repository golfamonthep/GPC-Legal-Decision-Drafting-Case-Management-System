import { NextRequest, NextResponse } from "next/server";
import { getLivePoliceWorkerCatalog } from "@/lib/thai-law/policeworkerLive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const result = await getLivePoliceWorkerCatalog({ forceRefresh });

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": forceRefresh
          ? "no-store"
          : "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sync PoliceWorker.one";
    return NextResponse.json(
      { error: "ไม่สามารถดึงข้อมูลล่าสุดจาก PoliceWorker.one ได้ชั่วคราว", detail: message },
      { status: 500 }
    );
  }
}
