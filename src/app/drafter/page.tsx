import DrafterWorkspace, { type DrafterPrefill } from "@/components/drafter/DrafterWorkspace";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import prisma from "@/lib/db";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "จัดทำร่างคำวินิจฉัย (PDF → Word) — พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.",
  description:
    "ระบบเตรียมสำนวน อ่านเอกสาร PDF/OCR ตรวจคำผิด-ตัวเลข สรุปความ พรีวิวกระดาษ A4 และส่งออกคำวินิจฉัย Word (.docx) ภายในเว็บมาสเตอร์ ก.พ.ค.ตร.",
};

export default async function DrafterPage({
  searchParams,
}: {
  searchParams: Promise<{ fromCase?: string; openCase?: string; view?: string }>;
}) {
  const params = await searchParams;
  const fromCaseId = String(params?.fromCase || "").trim();
  const openCaseId = String(params?.openCase || "").trim();
  const initialView =
    params?.view === "registry" || params?.view === "guide" ? params.view : "dashboard";

  let initialPrefill: DrafterPrefill | null = null;
  if (fromCaseId) {
    // Security: only hydrate private Master Case details when the visitor holds an authenticated session.
    try {
      const user = await getCurrentUser();
      if (user && hasPermission(user.role, "VIEW_CASES")) {
        const found = await prisma.case.findUnique({
          where: { id: fromCaseId },
          select: {
            id: true,
            blackNumber: true,
            redNumber: true,
            petitionerName: true,
            respondentName: true,
            subject: true,
          },
        });
        if (found) {
          const respondents = (found.respondentName || "")
            .split(/\r?\n|,\s*(?=(?:ผู้บัญชาการ|ผบ\.|สำนักงาน|ก\.ตร\.|นายกรัฐมนตรี))/)
            .map((s: string) => s.trim())
            .filter(Boolean);
          initialPrefill = {
            masterCaseId: found.id,
            petitionerName: found.petitionerName || "",
            blackNumber: found.blackNumber || "",
            redNumber: found.redNumber || "",
            subject: found.subject || "",
            respondents,
          };
        }
      }
    } catch {
      // Ignore lookup failures and fall back to normal workspace view
    }
  }

  return (
    <DrafterWorkspace
      initialPrefill={initialPrefill}
      initialOpenCaseId={openCaseId || null}
      initialView={initialView}
    />
  );
}
