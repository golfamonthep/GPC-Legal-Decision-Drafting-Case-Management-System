"use client";

import React, { useState } from "react";
import {
  Award,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  FileCheck2,
  FileText,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
  Upload,
  WifiOff,
} from "lucide-react";

interface ProgramGuideViewProps {
  appVersion: string;
  onBackDashboard: () => void;
  onOpenNewCase: () => void;
}

type GuideSectionFilter = "all" | "origin" | "manual" | "team";

const OBJECTIVES = [
  {
    no: "๑",
    title: "อ่านเอกสาร PDF สแกนภาษาไทยออฟไลน์ด้วย OpenThai 2.2.1",
    detail:
      "แปลงเอกสารคำร้องทุกข์ คำแก้ คำชี้แจง และคำโต้แย้งเป็นข้อความโดยตรงภายในเครื่องนิติกร ไม่ต้องส่งสำนวนลับออกนอกหน่วยงาน เลือกเฉพาะหน้าที่ต้องการ และตัดหัว–ท้ายหนังสืออัตโนมัติ",
    icon: Upload,
  },
  {
    no: "๒",
    title: "ตรวจอักขรวิธีไทยและคุ้มครอง “ตัวเลขห้ามผิด”",
    detail:
      "วิเคราะห์คำสะกดผิด สระอำ วันที่ เลขคำสั่ง เลขหนังสือ เลขมาตรา และเทียบความสอดคล้องของตัวเลขข้ามเอกสารทั้ง ๖ กล่อง พร้อมเปิดภาพหน้า PDF ต้นฉบับเทียบเคียงข้างข้อความได้ทุกหน้า",
    icon: FileCheck2,
  },
  {
    no: "๓",
    title: "จัดทำฉบับร่างตรงแพทเทิร์นคำวินิจฉัย ก.พ.ค.ตร. ๑๐๐%",
    detail:
      "เรียงเนื้อหาตามลำดับเวลาโดยไม่เขียนทับส่วนที่นิติกรแก้ไขล็อกไว้ มีระบบสรุปความออฟไลน์ พรีวิวตัดแบ่งแผ่นกระดาษ A4 พร้อมเลขหน้าไทย และส่งออกไฟล์ Word (.docx) ๑๘ pt พร้อมตราครุฑและส่วนลงนามกรรมการ ๗ ท่าน",
    icon: FileText,
  },
  {
    no: "๔",
    title: "เชื่อมโยงการตรวจทานระหว่างนิติกรและท่านกรรมการอย่างปลอดภัย",
    detail:
      "ลงทะเบียนติดตั้งครั้งแรกด้วยรหัสสิทธิ์เฉพาะรายบุคคล (Access Key) ทำงานออฟไลน์ได้เต็มรูปแบบ และซิงค์ฉบับร่างล่าสุดขึ้นระบบกลางโดยอัตโนมัติเมื่อมีสัญญาณอินเทอร์เน็ตเพื่อให้ท่านกรรมการเปิดตรวจและโหลด Word ได้ทันที",
    icon: CloudUpload,
  },
] as const;

const MANUAL_STEPS = [
  {
    step: "ขั้นตอนที่ ๑",
    title: "เปิดงานสำนวนใหม่",
    detail:
      "กดปุ่ม “+ เปิดงานใหม่” ระบุชื่อผู้ร้องทุกข์/ผู้อุทธรณ์ เลขเรื่องดำ เรื่อง และคู่กรณี (สามารถเพิ่มข้อมูลส่วนอื่นหรือครั้งที่ประชุมได้ภายหลังผ่านปุ่ม “แก้ไขหัวเรื่อง”)",
  },
  {
    step: "ขั้นตอนที่ ๒",
    title: "นำเข้าและจัดลำดับเอกสาร PDF ตามลำดับเวลา (๖ กล่อง)",
    detail:
      "เลือกกล่องเอกสารให้ตรงประเภท (๑. คำร้องทุกข์ → ๒. คำแก้ครั้งที่ ๑ → ๓. คำชี้แจง → ๔. คำโต้แย้ง → ๕. คำแก้เพิ่มเติม → ๖. คำโต้แย้งเพิ่มเติม) อัปโหลดไฟล์ PDF เลือกอ่านทุกหน้าหรือระบุช่วงหน้า ระบบจะอ่านด้วย OpenThai 2.2.1 อัตโนมัติ และสามารถลากย้ายลำดับกล่องเอกสารในรายการได้ตลอดเวลา โดยลำดับฉบับร่างและไฟล์ Word จะจัดเรียงตามให้อัตโนมัติ",
  },
  {
    step: "ขั้นตอนที่ ๓",
    title: "ตรวจคำผิด ตัวเลขห้ามผิด และสรุปความ",
    detail:
      "ในแท็บ “๒. ตรวจคำผิด-ตัวเลข” เทียบภาพ PDF ต้นฉบับกับข้อความ OCR ตรวจสอบจุดแจ้งเตือนตัวเลขและคำสะกด สามารถกด “สรุปความอัตโนมัติ (ออฟไลน์)” เพื่อย่อเฉพาะสาระสำคัญโดยคงตัวเลขและข้อกฎหมายครบ แล้วกด “บันทึกและนำเข้าฉบับร่าง”",
  },
  {
    step: "ขั้นตอนที่ ๔",
    title: "ตรวจพรีวิวแยกแผ่น A4 และส่งออก Word (.docx)",
    detail:
      "ในแท็บ “๓. ฉบับร่าง & Word” ปรับแก้ข้อความในกล่องแก้ไข (กดขยายเต็มจอได้) ตรวจพรีวิวหน้ากระดาษ A4 พร้อมพิมพ์จริงและเลขหน้าไทย แล้วกด “ดาวน์โหลด Word (.docx)” เครื่องนิติกรจะซิงค์ฉบับล่าสุดขึ้นเว็บท่านกรรมการให้อัตโนมัติเมื่อต่อเน็ต",
  },
] as const;

export default function ProgramGuideView({
  appVersion,
  onBackDashboard,
  onOpenNewCase,
}: ProgramGuideViewProps) {
  const [sectionFilter, setSectionFilter] = useState<GuideSectionFilter>("all");

  const showOrigin = sectionFilter === "all" || sectionFilter === "origin";
  const showManual = sectionFilter === "all" || sectionFilter === "manual";
  const showTeam = sectionFilter === "all" || sectionFilter === "team";

  return (
    <div className="space-y-6">
      {/* Executive Page Header + Capsule Section Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            PROGRAM GUIDE &amp; ORIGIN · คู่มือการใช้งาน วัตถุประสงค์ และที่มาของโปรแกรม
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#09090b] sm:text-3xl">
            คู่มือการใช้งานและที่มาของโปรแกรม
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (รุ่น v{appVersion}) · สนับสนุนภารกิจฝ่ายนิติกรและคณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div aria-label="เลือกหัวข้อคู่มือ" className="exec-capsule flex flex-wrap items-center gap-1">
            {(
              [
                { id: "all", label: "ดูทั้งหมด" },
                { id: "origin", label: "ที่มาและวัตถุประสงค์" },
                { id: "manual", label: "คู่มือใช้งาน" },
                { id: "team", label: "คณะผู้พัฒนา" },
              ] as const
            ).map((pill) => {
              const active = sectionFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSectionFilter(pill.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active ? "exec-red-pill" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onBackDashboard}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            กลับหน้าหลัก
          </button>
        </div>
      </div>

      {/* Section 1: Origin & Objectives by Pol. Gen. Wichean Potephosree */}
      {showOrigin && (
        <section className="exec-card overflow-hidden p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-red-50 text-[#991b1b]">
                <Sparkles className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-[#09090b]">
                  ที่มาและวัตถุประสงค์ของการพัฒนาโปรแกรม
                </h2>
                <p className="text-xs font-semibold text-[#991b1b]">
                  โดย พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-[11px] font-bold text-[#991b1b]">
              สำนักงาน ก.พ.ค.ตร.
            </span>
          </div>

          {/* Authoritative Origin Narrative */}
          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_310px] lg:items-start">
            <div className="space-y-3.5 text-sm leading-7 text-slate-700">
              <p>
                ในการพิจารณาวินิจฉัยเรื่องร้องทุกข์และเรื่องอุทธรณ์ของข้าราชการตำรวจต่อคณะกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ (ก.พ.ค.ตร.)
                แต่ละสำนวนประกอบด้วยเอกสารสำคัญหลายลำดับเวลา ทั้งคำร้องทุกข์ คำแก้คำร้องทุกข์ คำชี้แจง และคำโต้แย้งของคู่กรณีหลายรอบ
                ซึ่งมีรายละเอียดข้อเท็จจริง วันที่ เลขคำสั่ง เลขหนังสือ อาวุโส และบทบัญญัติแห่งกฎหมายจำนวนมาก
              </p>
              <p>
                <strong className="font-bold text-[#09090b]">
                  พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.
                </strong>{" "}
                เล็งเห็นความสำคัญของการลดภาระงานพิมพ์และคัดลอกเอกสารซ้ำซ้อนของฝ่ายนิติกร ควบคู่กับการป้องกันความคลาดเคลื่อนของตัวเลขและข้อความสำคัญในสำนวน
                จึงได้ริเริ่ม สนับสนุน และให้คำปรึกษาในการพัฒนาโปรแกรมนี้ขึ้น เพื่อเป็นเครื่องมือมาตรฐานสำหรับนำเข้าไฟล์ PDF อ่านข้อความภาษาไทยแบบออฟไลน์
                ตรวจสอบความถูกต้องของคำสะกดและตัวเลข และจัดเรียงเป็นฉบับร่างคำวินิจฉัยตามแบบแผนทางการของ ก.พ.ค.ตร. ได้อย่างรวดเร็วและเป็นระบบ
              </p>

              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
                <strong className="font-bold">ขอบเขตของโปรแกรม:</strong>{" "}
                โปรแกรมนี้พัฒนาขึ้นเพื่อสนับสนุนฝ่ายนิติกรในการนำเข้าเอกสาร ตรวจทานความถูกต้องของข้อความและตัวเลข และจัดรูปแบบฉบับร่างคำวินิจฉัยเบื้องต้นเท่านั้น
                มิได้ก้าวล่วงการวิเคราะห์ข้อกฎหมายหรือการใช้ดุลยพินิจของนิติกรและคณะกรรมการ ก.พ.ค.ตร. แต่อย่างใด
              </div>
            </div>

            {/* Executive Sponsor Highlight Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-center gap-3.5">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white shadow-sm">
                  <img
                    src="/wichian-portrait.png"
                    alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
                    className="h-full w-full object-cover object-top"
                  />
                </div>
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="text-sm font-bold text-[#09090b]">
                    พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-700">
                    กรรมการ ก.พ.ค.ตร.
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-[#991b1b]">
                    ผู้สนับสนุนและที่ปรึกษาการพัฒนาโปรแกรม
                  </div>
                </div>
              </div>
              <div className="mt-3.5 border-t border-slate-200/80 pt-3 text-xs leading-relaxed text-slate-600">
                “มุ่งเน้นความถูกต้องแม่นยำของข้อเท็จจริงและตัวเลขในสำนวน รักษาความลับของข้อมูลในเครื่องนิติกร และใช้งานได้ง่ายตรงตามรูปแบบคำวินิจฉัย ก.พ.ค.ตร.”
              </div>
            </div>
          </div>

          {/* 4 Key Objectives Grid */}
          <div className="mt-6">
            <h3 className="text-sm font-bold text-[#09090b]">วัตถุประสงค์หลัก ๔ ประการ</h3>
            <div className="mt-3 grid gap-3.5 md:grid-cols-2">
              {OBJECTIVES.map((obj) => {
                const Icon = obj.icon;
                return (
                  <div
                    key={obj.no}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-slate-300"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-50 text-xs font-bold text-[#991b1b]">
                        {obj.no}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-[#09090b]">
                          <Icon className="h-4 w-4 shrink-0 text-[#b91c1c]" />
                          <span>{obj.title}</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{obj.detail}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Quick Practical User Manual */}
      {showManual && (
        <section className="exec-card overflow-hidden p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-red-50 text-[#991b1b]">
                <BookOpen className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-[#09090b]">
                  คู่มือการใช้งานโปรแกรม (๔ ขั้นตอนหลัก)
                </h2>
                <p className="text-xs text-slate-500">
                  ขั้นตอนมาตรฐานสำหรับนิติกรตั้งแต่เปิดสำนวนจนถึงส่งออกไฟล์ Word พร้อมเสนอตรวจ
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenNewCase}
              className="exec-red-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
            >
              เริ่มเปิดงานสำนวนใหม่
            </button>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {MANUAL_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <span className="inline-flex rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-[#991b1b]">
                  {item.step}
                </span>
                <h3 className="mt-2 text-sm font-bold text-[#09090b]">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.detail}</p>
              </div>
            ))}
          </div>

          {/* Practical Desktop Tips Strip */}
          <div className="mt-5 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" />
              <div className="text-xs leading-relaxed text-slate-600">
                <strong className="block font-bold text-[#09090b]">รหัส Access Key ครั้งแรก</strong>
                กรอกรหัสสิทธิ์เฉพาะรายคนเพียงครั้งเดียวตอนติดตั้งโปรแกรม จากนั้นเปิดใช้งานได้ทันทีทุกวันโดยไม่ต้องล็อกอินซ้ำ
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" />
              <div className="text-xs leading-relaxed text-slate-600">
                <strong className="block font-bold text-[#09090b]">ออฟไลน์ ๑๐๐% + ซิงค์อัตโนมัติ</strong>
                อ่าน OCR ตรวจทาน และออกไฟล์ Word ได้โดยไม่ต้องต่อเน็ต เมื่อต่ออินเทอร์เน็ตระบบจะซิงค์ฉบับล่าสุดขึ้นเว็บท่านกรรมการให้อัตโนมัติ
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div className="text-xs leading-relaxed text-slate-600">
                <strong className="block font-bold text-[#09090b]">ถนอมสายตา &amp; คงต้นฉบับ A4</strong>
                สลับโหมดสว่าง / โหมดมืดได้ตลอดเวลาที่มุมขวาบน โดยแผ่นพรีวิวกระดาษ A4 จะคงสีขาวพร้อมพิมพ์จริงเสมอ
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Program Sponsor & Development Team Credits */}
      {showTeam && (
        <section className="exec-card overflow-hidden p-6 sm:p-7">
          <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-red-50 text-[#991b1b]">
              <Award className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[#09090b]">คณะผู้สนับสนุนและพัฒนาโปรแกรม</h2>
              <p className="text-xs text-slate-500">
                ความร่วมมือเพื่อพัฒนานวัตกรรมสนับสนุนงานพิจารณาเรื่องร้องทุกข์และอุทธรณ์ ก.พ.ค.ตร.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {/* Primary Card (Top · Prominent): Sponsor & Advisor — Pol. Gen. Wichean */}
            <div className="flex flex-col items-start gap-5 rounded-2xl border border-red-200/80 bg-slate-50/90 p-6 sm:flex-row sm:items-center">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-4 ring-white shadow-md">
                <img
                  src="/wichian-portrait.png"
                  alt="พล.ต.อ.วิเชียร พจน์โพธิ์ศรี"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-[#991b1b]">
                  ผู้สนับสนุนและที่ปรึกษาการพัฒนาโปรแกรม
                </span>
                <h3 className="mt-2.5 text-lg font-bold text-[#09090b] sm:text-xl">
                  พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
                </h3>
                <p className="mt-0.5 text-sm font-semibold text-slate-700">
                  กรรมการ ก.พ.ค.ตร.
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  ผู้ริเริ่มแนวคิด สนับสนุน และให้คำปรึกษาด้านนโยบาย หลักเกณฑ์ และมาตรฐานรูปแบบคำวินิจฉัย ก.พ.ค.ตร.
                </p>
              </div>
            </div>

            {/* Secondary Card (Lower · Smaller & Compact): Assistant Developer — Pol. Sub-Lt. Amonthep */}
            <div className="ml-0 flex max-w-xl items-center gap-3.5 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 sm:ml-6">
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 ring-2 ring-white shadow-xs">
                <img
                  src="/amonthep-portrait.jpg"
                  alt="ร.ต.ท.อมรเทพ วงศ์พรประดิษฐ์"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-700">
                  <ShieldCheck className="h-3 w-3 text-[#b91c1c]" />
                  ผู้ช่วยพัฒนาโปรแกรม
                </span>
                <h3 className="mt-1 text-sm font-bold text-[#09090b]">
                  ร.ต.ท.อมรเทพ วงศ์พรประดิษฐ์
                </h3>
                <p className="mt-0.5 text-xs font-medium leading-snug text-slate-600">
                  รอง สว.กลุ่มงานประสานงานรัฐสภา กองกฎหมาย สำนักงานกฎหมายและคดี
                </p>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
