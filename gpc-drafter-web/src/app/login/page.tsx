"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { KeyRound, Loader2, ShieldCheck, User } from "lucide-react";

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
    <div className="portal-entry flex min-h-screen items-center justify-center px-4 py-8">
      <div className="portal-card w-full max-w-[490px] overflow-hidden bg-white">
        {/* Main Login Form */}
        <div className="px-6 pb-8 pt-8 sm:px-10">
          <div className="text-center">
            <img
              src="/kpkt-logo.png"
              alt="ตรา ก.พ.ค.ตร."
              className="mx-auto mb-4 h-20 w-20 object-contain"
            />
            <h1 className="portal-title">
              ระบบจัดทำฉบับร่างคำวินิจฉัย<br />ก.พ.ค.ตร.
            </h1>
            <p className="mt-1 text-xs text-stone-500">
              สำหรับผู้มีบัญชีเข้าใช้งาน · รองรับ {maxUsers} บัญชี
            </p>
          </div>

          {authConfigured === false ? (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="font-bold">ยังไม่ได้ตั้งค่า Environment Variables</p>
              <p className="mt-1">กรุณาตั้งค่า SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD บน Vercel</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="portal-form space-y-4">
              <h2 className="text-lg font-bold text-stone-900">เข้าสู่ระบบ</h2>
              {error && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="username" className="mb-1.5 block text-xs font-bold text-stone-700">
                  ชื่อผู้ใช้
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="กรอกชื่อผู้ใช้"
                    className="w-full rounded-xl border border-stone-300 bg-white py-2.5 pl-10 pr-3 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none focus:ring-2 focus:ring-[#7b1120]/15"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-xs font-bold text-stone-700">
                  รหัสผ่าน
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่าน"
                    className="w-full rounded-xl border border-stone-300 bg-white py-2.5 pl-10 pr-3 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none focus:ring-2 focus:ring-[#7b1120]/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#7b1120] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#5e0c17] disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                เข้าสู่ระบบ
              </button>
            </form>
          )}
        </div>

        {/* Deep Police Crimson Bottom Patron Block (Single Spot) */}
        <div className="flex items-end justify-center gap-3.5 bg-[#660c18] px-6 pt-3 text-white">
          <img
            src="/wichian-portrait.png"
            alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
            className="h-16 w-auto shrink-0 object-contain object-bottom"
          />
          <div className="pb-3 text-left leading-snug">
            <div className="text-xs font-bold text-white">
              พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
            </div>
            <div className="text-[11px] text-white/90">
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
        <div className="flex min-h-screen items-center justify-center bg-[var(--ivory)] text-stone-600">
          กำลังโหลด...
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
