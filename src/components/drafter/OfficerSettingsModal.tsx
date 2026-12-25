"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  CloudUpload,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

export interface LocalOfficerConfigView {
  officerName: string;
  portalUrl: string;
  syncConfigured: boolean;
  tokenHint: string;
  autoSyncOnDraft: boolean;
  accessKeyId?: string;
  activatedAt?: string;
}

export interface UpdateCheckResult {
  online: boolean;
  portalUrl: string;
  localVersion: string;
  localCommit: string;
  remoteVersion: string;
  remoteCommit: string;
  installMode?: "standalone" | "git" | "unknown";
  otaAvailable?: boolean;
  otaVersion?: string;
  otaSizeBytes?: number;
  otaNotes?: string;
  otaPublishedAt?: string;
  updateAvailable: boolean;
  canAutoUpdate?: boolean;
}

interface OfficerSettingsModalProps {
  initialConfig: LocalOfficerConfigView | null;
  appVersion: string;
  initialUpdateInfo: UpdateCheckResult | null;
  onSaved: (next: LocalOfficerConfigView) => void;
  onUpdateInfo: (next: UpdateCheckResult) => void;
  onOtaStarted?: (targetVersion: string) => void;
  onClose: () => void;
  onNotify: (msg: string, kind?: "info" | "success" | "error") => void;
}

export default function OfficerSettingsModal({
  initialConfig,
  appVersion,
  initialUpdateInfo,
  onSaved,
  onUpdateInfo,
  onOtaStarted,
  onClose,
  onNotify,
}: OfficerSettingsModalProps) {
  const [officerName, setOfficerName] = useState(initialConfig?.officerName || "นิติกร ก.พ.ค.ตร.");
  const [portalUrl, setPortalUrl] = useState(
    initialConfig?.portalUrl || "https://gpc-drafter-web.vercel.app",
  );
  const [syncTokenInput, setSyncTokenInput] = useState("");
  const [tokenHint, setTokenHint] = useState(initialConfig?.tokenHint || "");
  const [syncConfigured, setSyncConfigured] = useState(Boolean(initialConfig?.syncConfigured));
  const [accessKeyId, setAccessKeyId] = useState(initialConfig?.accessKeyId || "");
  const [accessKeyInput, setAccessKeyInput] = useState("");
  const [activatingKey, setActivatingKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(initialUpdateInfo);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    fetch("/api/local/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: LocalOfficerConfigView | null) => {
        if (!d) return;
        setOfficerName(d.officerName || "นิติกร ก.พ.ค.ตร.");
        setPortalUrl(d.portalUrl || "https://gpc-drafter-web.vercel.app");
        setSyncConfigured(Boolean(d.syncConfigured));
        setTokenHint(d.tokenHint || "");
        setAccessKeyId(d.accessKeyId || "");
      })
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/local/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officerName: officerName.trim(),
          portalUrl: portalUrl.trim(),
          ...(syncTokenInput.trim() ? { syncToken: syncTokenInput.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "บันทึกการตั้งค่าไม่สำเร็จ");
      const next: LocalOfficerConfigView = {
        officerName: data.officerName,
        portalUrl: data.portalUrl,
        syncConfigured: Boolean(data.syncConfigured),
        tokenHint: data.tokenHint || "",
        autoSyncOnDraft: Boolean(data.autoSyncOnDraft),
        accessKeyId: data.accessKeyId || accessKeyId,
        activatedAt: data.activatedAt || initialConfig?.activatedAt,
      };
      setSyncConfigured(next.syncConfigured);
      setTokenHint(next.tokenHint);
      setAccessKeyId(next.accessKeyId || "");
      setSyncTokenInput("");
      onSaved(next);
      onNotify("บันทึกการตั้งค่าเครื่องนิติกรเรียบร้อย", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "บันทึกการตั้งค่าไม่สำเร็จ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleActivateAccessKey() {
    if (!accessKeyInput.trim()) return;
    setActivatingKey(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/local/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessKey: accessKeyInput.trim(),
          officerName: officerName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เปลี่ยนรหัส Access Key ไม่สำเร็จ");
      const cfg = data.officerConfig as LocalOfficerConfigView;
      setAccessKeyId(cfg.accessKeyId || data.accessKeyId || "");
      setSyncConfigured(Boolean(cfg.syncConfigured));
      setTokenHint(cfg.tokenHint || "");
      setAccessKeyInput("");
      onSaved(cfg);
      onNotify(`ลงทะเบียนรหัสสิทธิ์ ${cfg.accessKeyId || data.accessKeyId} เรียบร้อยแล้ว`, "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "เปลี่ยนรหัส Access Key ไม่สำเร็จ", "error");
    } finally {
      setActivatingKey(false);
    }
  }

  async function handleTestSync() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/local/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pingOnly: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestResult({ ok: false, text: data.error || "เชื่อมต่อเว็บท่านกรรมการไม่สำเร็จ" });
      } else {
        setTestResult({
          ok: true,
          text: `เชื่อมต่อ ${data.portalUrl} สำเร็จ (${data.keyId ? `รหัสสิทธิ์ ${data.keyId} · ` : ""}เวอร์ชันเว็บ ${data.appVersion || "-"})`,
        });
      }
    } catch {
      setTestResult({ ok: false, text: "ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ในขณะนี้" });
    } finally {
      setTesting(false);
    }
  }

  async function handleCheckUpdate() {
    setCheckingUpdate(true);
    try {
      const res = await fetch("/api/local/update", { cache: "no-store" });
      const data = (await res.json()) as UpdateCheckResult;
      if (res.ok) {
        setUpdateInfo(data);
        onUpdateInfo(data);
        if (!data.online) {
          onNotify("ไม่พบสัญญาณอินเทอร์เน็ต (ยังใช้งาน OCR และร่างคำวินิจฉัยในเครื่องได้ปกติ)", "info");
        } else if (data.updateAvailable) {
          onNotify("พบโปรแกรมเวอร์ชันใหม่ พร้อมอัปเดตได้ทันที", "success");
        } else {
          onNotify("โปรแกรมเป็นเวอร์ชันล่าสุดแล้ว", "success");
        }
      }
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleRunUpdate() {
    const targetVer = updateInfo?.otaVersion || updateInfo?.remoteVersion || "ล่าสุด";
    const sizeText =
      updateInfo?.otaSizeBytes && updateInfo.otaSizeBytes > 0
        ? ` (~${(updateInfo.otaSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
        : "";
    if (
      !confirm(
        `ยืนยันอัปเดตโปรแกรมเป็นรุ่น v${targetVer}${sizeText}?\nระบบจะสำรองฐานข้อมูลในเครื่องอัตโนมัติ ตรวจลายเซ็น SHA-256 และเปิดโปรแกรมรุ่นใหม่ให้ภายใน ~10 วินาที (ข้อมูลสำนวนและรหัสสิทธิ์อยู่ครบ)`,
      )
    ) {
      return;
    }
    setUpdatingApp(true);
    try {
      const res = await fetch("/api/local/update", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "เริ่มอัปเดตไม่สำเร็จ");
      if (data.mode === "ota" && onOtaStarted) {
        onOtaStarted(String(data.targetVersion || targetVer));
        onClose();
        return;
      }
      onNotify(data.message || "เริ่มอัปเดตโปรแกรมแล้ว", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "เริ่มอัปเดตไม่สำเร็จ", "error");
    } finally {
      setUpdatingApp(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="officer-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#7b1120] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-amber-200" />
            <div>
              <h3 id="officer-settings-title" className="text-base font-bold">ตั้งค่าเครื่องนิติกร &amp; เชื่อมเว็บท่านกรรมการ</h3>
              <p className="text-xs text-rose-100/90">
                โหมดติดตั้งในเครื่อง (ไม่ต้องกรอกรหัสผ่าน · OpenThai 2.2 ออฟไลน์)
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 1. Officer identity & Portal sync settings */}
          <form onSubmit={handleSave} className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#7b1120]">
                ๑. ข้อมูลนิติกรและช่องทางส่งงานขึ้นเว็บ พล.ต.อ.วิเชียร
              </div>
              {accessKeyId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                  <KeyRound className="h-3 w-3" />
                  รหัสสิทธิ์: {accessKeyId}
                </span>
              )}
            </div>

            <div>
              <label htmlFor="cfg-officer-name" className="mb-1 block text-xs font-bold text-stone-700">
                ชื่อนิติกรประจำเครื่องนี้ (จะแสดงบนเว็บท่านกรรมการเมื่อส่งงาน)
              </label>
              <input
                id="cfg-officer-name"
                required
                value={officerName}
                onChange={(e) => setOfficerName(e.target.value)}
                placeholder="เช่น พ.ต.ท. สมชาย ใจดี (นิติกร ก.พ.ค.ตร.)"
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-portal-url" className="mb-1 block text-xs font-bold text-stone-700">
                ที่อยู่เว็บส่วนตัวท่านกรรมการ (ปลายทางส่งงาน)
              </label>
              <input
                id="cfg-portal-url"
                required
                value={portalUrl}
                onChange={(e) => setPortalUrl(e.target.value)}
                placeholder="https://gpc-drafter-web.vercel.app"
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="cfg-sync-token" className="text-xs font-bold text-stone-700">
                  รหัสเชื่อมต่อส่งงาน (Sync Token)
                </label>
                {syncConfigured ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" />
                    ตั้งค่าแล้ว ({tokenHint || "••••"})
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                    ยังไม่ใส่รหัส
                  </span>
                )}
              </div>
              <input
                id="cfg-sync-token"
                type="password"
                value={syncTokenInput}
                onChange={(e) => setSyncTokenInput(e.target.value)}
                placeholder={
                  syncConfigured
                    ? "เว้นว่างไว้หากใช้รหัสเดิม หรือวางรหัสใหม่เพื่อเปลี่ยน..."
                    : "วางรหัสเชื่อมต่อที่ได้รับจากผู้ดูแลระบบ..."
                }
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs text-stone-900 focus:border-[#7b1120] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#7b1120] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0c17] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                บันทึกการตั้งค่า
              </button>
              <button
                type="button"
                disabled={testing || !syncConfigured}
                onClick={() => void handleTestSync()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800 hover:bg-stone-100 disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5 text-[#7b1120]" />
                )}
                ทดสอบเชื่อมต่อเว็บ
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                  testResult.ok
                    ? "border border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {testResult.text}
              </div>
            )}

            <div className="border-t border-stone-200 pt-3">
              <label htmlFor="cfg-access-key" className="mb-1 block text-xs font-bold text-stone-700">
                เปลี่ยนรหัส Access Key ประจำเครื่อง (ใช้เมื่อได้รับรหัสชุดใหม่จากสำนักงานฯ)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="cfg-access-key"
                  value={accessKeyInput}
                  onChange={(e) => setAccessKeyInput(e.target.value.toUpperCase())}
                  placeholder="เช่น GPC-01-XXXX-XXXX"
                  className="min-w-[200px] flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs uppercase text-stone-900 focus:border-[#7b1120] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={activatingKey || !accessKeyInput.trim()}
                  onClick={() => void handleActivateAccessKey()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800 hover:bg-stone-100 disabled:opacity-50"
                >
                  {activatingKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5 text-[#7b1120]" />
                  )}
                  ยืนยันรหัสสิทธิ์
                </button>
              </div>
            </div>
          </form>

          {/* 2. Software Auto-Update */}
          <div className="space-y-2.5 rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#7b1120]">
                ๒. ตรวจสอบและอัปเดตโปรแกรมผ่านอินเทอร์เน็ต
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-stone-700">
                v{appVersion}
                {updateInfo?.localCommit ? ` (${updateInfo.localCommit})` : ""}
              </span>
            </div>

            {updateInfo && (
              <div className="space-y-1.5 text-xs text-stone-600">
                <div className="flex items-center gap-2">
                  {updateInfo.online ? (
                    <>
                      <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                      {updateInfo.updateAvailable ? (
                        <span className="font-bold text-amber-800">
                          มีเวอร์ชันใหม่พร้อมติดตั้งทันที: v{updateInfo.otaVersion || updateInfo.remoteVersion || appVersion}
                          {updateInfo.otaSizeBytes
                            ? ` (${(updateInfo.otaSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                            : ""}
                        </span>
                      ) : (
                        <span className="text-emerald-800">โปรแกรมเป็นรุ่นล่าสุดแล้ว (รองรับอัปเดตผ่านเน็ต 1 คลิก)</span>
                      )}
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5 text-stone-400" />
                      <span>ออฟไลน์ (ทำงาน OCR และร่างคำวินิจฉัยในเครื่องได้ตามปกติ)</span>
                    </>
                  )}
                </div>
                {updateInfo.updateAvailable && updateInfo.otaNotes && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
                    รายละเอียดรุ่นใหม่: {updateInfo.otaNotes}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleCheckUpdate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800 hover:bg-stone-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
                ตรวจเช็คอัปเดต
              </button>
              <button
                type="button"
                disabled={updatingApp}
                onClick={() => void handleRunUpdate()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                  updateInfo?.updateAvailable
                    ? "bg-emerald-700 hover:bg-emerald-800"
                    : "bg-stone-700 hover:bg-stone-800"
                }`}
              >
                {updatingApp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                อัปเดตโปรแกรม (สำรองข้อมูลอัตโนมัติ)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
