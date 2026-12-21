"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { KeyRound, Loader2, Lock, ShieldCheck, User } from "lucide-react";

function LoginFormInner() {
  const searchParams = useSearchParams();
  const rawCallback = searchParams.get("callbackUrl") || "/";
  const safeCallback =
    rawCallback.startsWith("/") && !rawCallback.startsWith("//") && !rawCallback.startsWith("/login")
      ? rawCallback
      : "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const [maxUsers, setMaxUsers] = useState(10);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setAuthConfigured(Boolean(d?.authConfigured));
        if (d?.maxUsers) setMaxUsers(Number(d.maxUsers));
      })
      .catch(() => setAuthConfigured(true));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
        setLoading(false);
        return;
      }
      window.location.assign(safeCallback);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0f1c2e] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 shadow-2xl">
        <div className="text-center">
          <img
            src="/garuda.png"
            alt="ตราครุฑ"
            className="mx-auto mb-3 h-16 w-auto object-contain"
          />
          <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            <Lock className="h-3.5 w-3.5 text-[#a8741a]" />
            เว็บไซต์เฉพาะฝ่ายนิติกร ก.พ.ค.ตร. (จำกัดไม่เกิน {maxUsers} บัญชี)
          </div>
          <h1 className="mt-3 text-xl font-bold text-[#12233a]">
            ระบบจัดทำฉบับร่างคำวินิจฉัย
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            แยกอิสระจากระบบหลัก · ลงชื่อเข้าใช้ด้วยบัญชีนิติกรของท่าน
          </p>
        </div>

        {authConfigured === false ? (
          <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
            <p className="font-bold">ยังไม่ได้ตั้งค่า Environment Variables บน Vercel</p>
            <p className="mt-1">กรุณาตั้งค่าต่อไปนี้ใน Vercel Settings → Environment Variables แล้ว Redeploy:</p>
            <ul className="mt-2 list-disc space-y-0.5 pl-4 font-mono">
              <li>SESSION_SECRET = (คีย์สุ่ม 32+ ตัวอักษร)</li>
              <li>ADMIN_USERNAME = wpp</li>
              <li>ADMIN_PASSWORD = wpp</li>
              <li>DATABASE_URL = (Neon / Supabase Postgres)</li>
            </ul>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                ชื่อผู้ใช้ (User)
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="กรอกชื่อผู้ใช้..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 focus:border-[#12233a] focus:outline-none focus:ring-2 focus:ring-[#12233a]/15"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                รหัสผ่าน (Password)
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่าน..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 focus:border-[#12233a] focus:outline-none focus:ring-2 focus:ring-[#12233a]/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#12233a] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#1c3354] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              เข้าสู่ระบบ
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-[11px] text-slate-400">
          ระบบบันทึกประวัติการเข้าใช้งานและแก้ไขสำนวนทุกครั้ง (Audit Trail)
        </p>

        <div className="mt-4 border-t border-slate-200 pt-4 text-center">
          <p className="text-xs font-bold text-[#12233a]">
            พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-[#8f6114]">
            ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#0f1c2e] text-white">
          กำลังโหลดหน้าเข้าสู่ระบบ...
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
