"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { KeyRound, Loader2, ShieldCheck, User } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";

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
      setError("ไม่สามารถเชื่อมต่อระบบได้ กรุณาลองใหม่");
      setLoading(false);
    }
  }

  return (
    <div className="exec-login-bg relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="fixed right-4 top-4 z-20">
        <ThemeToggle showLabel />
      </div>
      <div className="exec-card w-full max-w-[460px] overflow-hidden">
        {/* Top Main Login Panel */}
        <div className="px-7 pb-7 pt-8 sm:px-9">
          <div className="text-center">
            <img
              src="/kpkt-logo.png"
              alt="ตรา ก.พ.ค.ตร."
              className="mx-auto mb-3.5 h-16 w-16 object-contain"
            />
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              คณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#09090b]">
              ระบบจัดทำฉบับร่างคำวินิจฉัย
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              สำหรับผู้มีบัญชีเข้าใช้งาน · รองรับ {maxUsers} บัญชี
            </p>
          </div>

          {authConfigured === false ? (
            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="font-bold">ยังไม่ได้ตั้งค่า Environment Variables</p>
              <p className="mt-1">
                กรุณาตั้งค่า SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD บน Vercel
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4 border-t border-slate-100 pt-6">
              {error && (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                >
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="username" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  ชื่อผู้ใช้
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="กรอกชื่อผู้ใช้"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3.5 text-sm text-[#09090b] transition focus:border-[#991b1b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#991b1b]/15"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  รหัสผ่าน
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่าน"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3.5 text-sm text-[#09090b] transition focus:border-[#991b1b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#991b1b]/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="exec-red-pill mt-2 flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                เข้าสู่ระบบ
              </button>
            </form>
          )}
        </div>

        {/* Executive Patron Identity Footer Strip */}
        <div className="flex items-center justify-center gap-3.5 border-t border-slate-100 bg-slate-50/90 px-6 py-4">
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white shadow-sm">
            <img
              src="/wichian-portrait.png"
              alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
              className="h-full w-full object-cover object-top"
            />
          </div>
          <div className="text-left leading-snug">
            <div className="text-xs font-bold text-[#09090b]">พล.ต.อ.วิเชียร พจน์โพธิ์ศรี</div>
            <div className="text-[11px] text-slate-500">
              กรรมการ ก.พ.ค.ตร. · ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] text-slate-500">
          กำลังโหลด...
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
