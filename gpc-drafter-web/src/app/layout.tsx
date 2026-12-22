import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.",
  icons: { icon: "/kpkt-logo.png" },
  description:
    "ระบบสนับสนุนฝ่ายนิติกร ก.พ.ค.ตร. · พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร. ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('gpc-drafter-theme');if(t!=='dark'&&t!=='light')t='light';document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t;}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[#f8fafc] text-[#09090b] antialiased">
        {children}
      </body>
    </html>
  );
}
