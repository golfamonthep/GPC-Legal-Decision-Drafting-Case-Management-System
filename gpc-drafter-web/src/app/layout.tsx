import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.",
  icons: { icon: "/kpkt-logo.png" },
  description:
    "ระบบสนับสนุนฝ่ายนิติกร ก.พ.ค.ตร. · พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร. ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className="min-h-screen bg-[var(--ivory)] text-stone-900 antialiased">
        {children}
      </body>
    </html>
  );
}
