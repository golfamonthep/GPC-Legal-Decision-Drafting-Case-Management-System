"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, History, KeyRound, Laptop, Plus, Shield, Trash2, UserCheck, UserX, Users, X } from "lucide-react";
import type { AuditLogEntry, PublicUser, UserRole } from "@/lib/types";
import { toThaiDigits } from "@/lib/proofreader";

interface AdminUsersModalProps {
  currentUserId: string;
  onClose: () => void;
  onNotify: (msg: string, kind?: "info" | "success" | "error") => void;
}

export default function AdminUsersModal({
  currentUserId,
  onClose,
  onNotify,
}: AdminUsersModalProps) {
  const [tab, setTab] = useState<"users" | "sync" | "audit">("users");
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [maxUsers, setMaxUsers] = useState(10);
  const [storage, setStorage] = useState("postgresql");
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [syncInfo, setSyncInfo] = useState<{ configured: boolean; portalUrl: string; token: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [loading, setLoading] = useState(true);

  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("OFFICER");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, aRes, sRes] = await Promise.all([
        fetch("/api/users", { cache: "no-store" }),
        fetch("/api/audit?limit=80", { cache: "no-store" }),
        fetch("/api/sync/info", { cache: "no-store" }),
      ]);
      const uData = await uRes.json();
      if (uRes.ok) {
        setUsers(uData.users || []);
        setMaxUsers(Number(uData.maxUsers || 10));
        setStorage(String(uData.storage || "postgresql"));
      }
      const aData = await aRes.json();
      if (aRes.ok) setLogs(aData.logs || []);
      const sData = await sRes.json().catch(() => null);
      if (sRes.ok && sData) setSyncInfo(sData);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName,
          password: newPassword,
          role: newRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เพิ่มผู้ใช้ไม่สำเร็จ");
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setNewRole("OFFICER");
      onNotify(`เพิ่มบัญชีนิติกร ${data.user.username} เรียบร้อย`, "success");
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "เพิ่มผู้ใช้ไม่สำเร็จ", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(u: PublicUser) {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify(data.error || "ปรับสถานะไม่สำเร็จ", "error");
      return;
    }
    onNotify(u.isActive ? `ระงับสิทธิ์ ${u.username} แล้ว` : `เปิดใช้งาน ${u.username} แล้ว`, "success");
    await loadData();
  }

  async function handleResetPassword(u: PublicUser) {
    const nextPass = prompt(`ตั้งรหัสผ่านใหม่สำหรับ ${u.displayName} (${u.username}) (อย่างน้อย ๓ ตัวอักษร):`);
    if (!nextPass || nextPass.trim().length < 3) return;
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: nextPass.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify(data.error || "เปลี่ยนรหัสผ่านไม่สำเร็จ", "error");
      return;
    }
    onNotify(`เปลี่ยนรหัสผ่านของ ${u.username} เรียบร้อยแล้ว`, "success");
    await loadData();
  }

  async function handleDeleteUser(u: PublicUser) {
    if (!confirm(`ยืนยันลบบัญชีผู้ใช้ ${u.displayName} (${u.username})?`)) return;
    const res = await fetch(`/api/users/${u.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      onNotify(data.error || "ลบบัญชีไม่สำเร็จ", "error");
      return;
    }
    onNotify(`ลบบัญชี ${u.username} แล้ว`);
    await loadData();
  }

  const seatsFull = users.length >= maxUsers;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-users-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#7b1120] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-amber-200" />
            <div>
              <h3 id="admin-users-modal-title" className="text-base font-bold">
                จัดการบัญชีนิติกร ({toThaiDigits(String(users.length))}/{toThaiDigits(String(maxUsers))})
              </h3>
              <p className="text-xs text-rose-100/90">
                {storage === "postgresql" || storage === "vercel_blob"
                  ? "คลาวด์ส่วนกลาง"
                  : "เซิร์ฟเวอร์เครื่องนี้"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-rose-100 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Tabs */}
        <div className="flex border-b border-stone-200 bg-stone-50 px-5">
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold ${
              tab === "users" ? "border-[#7b1120] text-[#7b1120]" : "border-transparent text-stone-500"
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            รายชื่อนิติกร ({toThaiDigits(String(users.length))}/{toThaiDigits(String(maxUsers))})
          </button>
          <button
            type="button"
            onClick={() => setTab("sync")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold ${
              tab === "sync" ? "border-[#7b1120] text-[#7b1120]" : "border-transparent text-stone-500"
            }`}
          >
            <Laptop className="h-3.5 w-3.5" />
            เชื่อมเครื่องนิติกร
          </button>
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold ${
              tab === "audit" ? "border-[#7b1120] text-[#7b1120]" : "border-transparent text-stone-500"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            ประวัติใช้งาน ({toThaiDigits(String(logs.length))})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {storage === "browser_local" && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <strong>หมายเหตุ:</strong> เว็บ Vercel นี้ยังไม่ได้เชื่อมต่อ PostgreSQL (กำลังใช้บัญชีผู้ดูแลจาก
              Environment Variable) — หากต้องการเพิ่มนิติกรสูงสุด ๑๐ คนและแชร์สำนวนร่วมกัน ให้เพิ่มฐานข้อมูล{" "}
              <strong>Neon / Supabase Postgres</strong> ใน Vercel Storage และตั้ง <code>DATABASE_URL</code> แล้ว Redeploy ครับ
            </div>
          )}

          {tab === "users" ? (
            <div className="space-y-5">
              {/* Add User Form */}
              <form
                onSubmit={handleAddUser}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#7b1120]">+ เพิ่มบัญชีนิติกร</span>
                  {seatsFull && (
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                      เต็มโควตา {toThaiDigits(String(maxUsers))} คนแล้ว
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor="newUsername" className="text-xs font-bold text-stone-700">ชื่อผู้ใช้</label>
                    <input
                      id="newUsername"
                      required
                      disabled={seatsFull || storage === "browser_local"}
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder="ชื่อผู้ใช้ (อังกฤษ เช่น nitikorn01)"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor="newDisplayName" className="text-xs font-bold text-stone-700">ชื่อและนามสกุล</label>
                    <input
                      id="newDisplayName"
                      required
                      disabled={seatsFull || storage === "browser_local"}
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      placeholder="ชื่อ-นามสกุลนิติกร (เช่น พ.ต.ท. สมชาย)"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor="newPassword" className="text-xs font-bold text-stone-700">รหัสผ่านเริ่มต้น</label>
                    <input
                      id="newPassword"
                      type="password"
                      required
                      disabled={seatsFull || storage === "browser_local"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="รหัสผ่านเริ่มต้น (อย่างน้อย ๓ ตัว)"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <label htmlFor="newRole" className="text-xs font-bold text-stone-700">สิทธิ์ผู้ใช้</label>
                      <select
                        id="newRole"
                        disabled={seatsFull || storage === "browser_local"}
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as UserRole)}
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      >
                        <option value="OFFICER">นิติกร (ใช้งานจัดทำร่าง)</option>
                        <option value="ADMIN">ผู้ดูแลระบบ (จัดการผู้ใช้ได้)</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting || seatsFull || storage === "browser_local"}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17] disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่ม
                    </button>
                  </div>
                </div>
              </form>

              {/* Users List */}
              <div className="space-y-2">
                {loading ? (
                  <div className="py-6 text-center text-xs text-slate-500">กำลังโหลดรายชื่อ...</div>
                ) : (
                  users.map((u, idx) => {
                    const isSelf = u.id === currentUserId;
                    return (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                            <span>
                              {toThaiDigits(String(idx + 1))}. {u.displayName}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                              {u.username}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                u.role === "ADMIN"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-blue-50 text-blue-800"
                              }`}
                            >
                              {u.role === "ADMIN" ? "ผู้ดูแลระบบ" : "นิติกร"}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                u.isActive
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-red-100 text-red-800"
                              }`}
                            >
                              {u.isActive ? "ใช้งานอยู่" : "ระงับสิทธิ์"}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            เข้าใช้งานล่าสุด:{" "}
                            {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace("T", " ") : "ยังไม่เคยเข้าสู่ระบบ"}
                          </div>
                        </div>

                        {storage !== "browser_local" && (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleResetPassword(u)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <KeyRound className="h-3.5 w-3.5" /> รีเซ็ตรหัส
                            </button>
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleActive(u)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  {u.isActive ? (
                                    <>
                                      <UserX className="h-3.5 w-3.5 text-amber-600" /> ระงับ
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" /> เปิดใช้
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteUser(u)}
                                  className="rounded-lg border border-red-200 bg-white px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                                  title="ลบบัญชี"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : tab === "sync" ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs text-stone-700">
                <div className="text-sm font-bold text-[#7b1120]">
                  เชื่อมต่อโปรแกรมติดตั้งบนคอมพิวเตอร์ของนิติกร
                </div>
                <p>
                  นิติกรแต่ละท่านใช้โปรแกรมบนเครื่องตัวเอง (ไม่ต้องมีรหัสผ่าน · รัน OpenThai 2.2 OCR ฟรีในเครื่อง)
                  แล้วกดปุ่ม <strong>ส่งขึ้นเว็บท่านกรรมการ</strong> เพื่ออัปโหลดงานล่าสุดเข้ามาที่เว็บนี้ทันที
                </p>
              </div>

              <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
                <div>
                  <div className="text-xs font-bold text-stone-600">ที่อยู่เว็บปลายทาง (Portal URL)</div>
                  <div className="mt-1 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-900">
                    {syncInfo?.portalUrl || "https://gpc-drafter-web.vercel.app"}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold text-stone-600">รหัสเชื่อมต่อส่งงาน (Sync Token)</div>
                  {syncInfo?.configured ? (
                    <div className="mt-1 flex items-center gap-2">
                      <code className="flex-1 overflow-x-auto rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-900">
                        {syncInfo.token}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(syncInfo.token);
                          setCopiedToken(true);
                          onNotify("คัดลอกรหัสเชื่อมต่อแล้ว", "success");
                          setTimeout(() => setCopiedToken(false), 2500);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#7b1120] px-3 py-2 text-xs font-bold text-white hover:bg-[#5e0c17]"
                      >
                        {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedToken ? "คัดลอกแล้ว" : "คัดลอก"}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      ยังไม่ได้ตั้งค่า <code>PORTAL_SYNC_TOKEN</code> บนเซิร์ฟเวอร์ Vercel
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {logs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">ยังไม่มีประวัติการใช้งาน</div>
              ) : (
                logs.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[#7b1120]">{l.displayName || l.username}</span>{" "}
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {l.action}
                      </span>{" "}
                      <span className="text-slate-700">{l.detail}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {l.createdAt.slice(0, 19).replace("T", " ")}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
