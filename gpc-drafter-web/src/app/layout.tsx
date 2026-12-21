import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (สำหรับนิติกร)",
  description:
    "ระบบสนับสนุนนิติกร ก.พ.ค.ตร. อัปโหลดไฟล์ PDF ตามลำดับเวลา อ่าน OCR ตรวจคำผิด-ตัวเลขห้ามผิด และส่งออก Word ๑๘ pt · พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร. ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className="min-h-screen bg-[#f4f6f9] text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
