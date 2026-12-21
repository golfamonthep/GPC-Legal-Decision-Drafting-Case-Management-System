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
    <div className="flex min-h-screen items-center justify-center bg-[#f9f7f7] px-4 py-8">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-[#7b1120]/15 bg-white shadow-xl md:grid-cols-[1.05fr_1fr]">
        {/* Left: Royal Thai Police Crimson Brand Showcase with Transparent Logo & Portrait */}
        <div className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#7b1120] via-[#6b0e1b] to-[#4f0913] px-7 pt-7 text-white">
          <div className="flex items-center gap-3.5">
            <img
              src="/kpkt-logo.png"
              alt="ตรา ก.พ.ค.ตร."
              className="h-16 w-16 shrink-0 object-contain drop-shadow-md"
            />
            <div>
              <div className="text-[11px] font-semibold tracking-wide text-amber-200">
                สำนักงาน ก.พ.ค.ตร.
              </div>
              <div className="text-base font-bold leading-snug">
                คณะกรรมการพิทักษ์ระบบคุณธรรม
                <br />
                ข้าราชการตำรวจ
              </div>
            </div>
          </div>

          <div className="relative mt-4 flex flex-col items-center">
            <img
              src="/wichian-portrait.png"
              alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
              className="h-64 w-auto object-contain object-bottom drop-shadow-[0_12px_24px_rgba(0,0,0,0.35)] sm:h-72"
            />
            <div className="w-full border-t border-white/15 bg-[#460811]/85 px-4 py-3 text-center backdrop-blur-xs -mx-7">
              <div className="text-sm font-bold text-white">
                พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
              </div>
              <div className="text-xs text-amber-200">
                กรรมการ ก.พ.ค.ตร. · ผู้สนับสนุนและที่ปรึกษาการพัฒนาเว็บไซต์
              </div>
            </div>
          </div>
        </div>

        {/* Right: Crisp White Sign-In Form */}
        <div className="flex flex-col justify-center bg-white p-8 sm:p-10">
          <div className="border-l-4 border-[#7b1120] pl-3.5">
            <h1 className="text-xl font-bold text-[#7b1120]">
              ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
            </h1>
            <p className="mt-1 text-xs text-stone-500">
              เฉพาะฝ่ายนิติกร · จำกัด {maxUsers} บัญชี
            </p>
          </div>

          {authConfigured === false ? (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="font-bold">ยังไม่ได้ตั้งค่า Environment Variables</p>
              <p className="mt-1">กรุณาตั้งค่า SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD บน Vercel</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-bold text-stone-700">
                  ชื่อผู้ใช้
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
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
                <label className="mb-1.5 block text-xs font-bold text-stone-700">
                  รหัสผ่าน
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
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

          <p className="mt-8 text-center text-[11px] text-stone-400">
            บันทึกประวัติการเข้าใช้งานอัตโนมัติ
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
        <div className="flex min-h-screen items-center justify-center bg-[#f9f7f7] text-stone-600">
          กำลังโหลด...
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
