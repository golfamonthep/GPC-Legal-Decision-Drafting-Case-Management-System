"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "../lib/utils";
import {
  LayoutDashboard,
  Files,
  Library,
  Upload,
  Settings,
  Scale,
  UserSearch,
  Users,
  FileCheck2,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import { OWNER_PHOTO } from "@/lib/owner";
import { ThemeToggle } from "./ThemeToggle";

export const GPC_DRAFTER_PORTAL_URL = "https://gpc-drafter-web.vercel.app/";

interface NavSubItem {
  name: string;
  href: string;
}

interface NavItem {
  name: string;
  subtitle?: string;
  href: string;
  icon: LucideIcon;
  external?: boolean;
  permission?: Parameters<typeof hasPermission>[1];
  subItems?: NavSubItem[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const navigationGroups: NavGroup[] = [
  {
    label: "ภาพรวมและทะเบียนคุมสำนวน",
    items: [
      {
        name: "ภาพรวมแดชบอร์ด",
        subtitle: "สถิติและสถานะสำนวนทั้งหมด",
        href: "/dashboard",
        icon: LayoutDashboard,
      },
      {
        name: "ทะเบียนสำนวนคดีทั้งหมด",
        subtitle: "ค้นหาและดูรายละเอียดเรื่องร้องทุกข์–อุทธรณ์",
        href: "/cases",
        icon: Files,
      },
      {
        name: "ค้นหารายชื่อและประวัติคดี",
        subtitle: "ตรวจสอบชื่อบุคคลและข้อมูลเบื้องต้น",
        href: "/person-search",
        icon: UserSearch,
        permission: "USE_ANALYSIS",
      },
    ],
  },
  {
    label: "จัดทำร่างและวิเคราะห์คำวินิจฉัย",
    items: [
      {
        name: "ตรวจรับฉบับร่างนิติกร (PDF → Word)",
        subtitle: "เปิดเว็บแยก · รับร่างจากเครื่องนิติกร · โหลด Word",
        href: GPC_DRAFTER_PORTAL_URL,
        icon: FileCheck2,
        external: true,
      },
      {
        name: "วิเคราะห์สำนวนและร่างคำวินิจฉัย (AI)",
        subtitle: "ช่วยวิเคราะห์ข้อเท็จจริงและข้อกฎหมาย",
        href: "/analysis",
        icon: Scale,
        permission: "USE_ANALYSIS",
        subItems: [
          { name: "๑. ร้องทุกข์ — ระดับนายพล (ผบก. ขึ้นไป)", href: "/analysis?tier=general" },
          { name: "๒. ร้องทุกข์ — ระดับ รอง ผบก.–สว.", href: "/analysis?tier=sub_general" },
          { name: "๓. อุทธรณ์ — วินัย / ออกจากราชการ", href: "/analysis?tier=discipline_appeal" },
        ],
      },
    ],
  },
  {
    label: "คลังกฎหมายและนำเข้าข้อมูล",
    items: [
      {
        name: "คลังกฎหมายและระเบียบ ก.พ.ค.ตร.",
        subtitle: "พ.ร.บ.ตำรวจ กฎ ก.ตร. และฐานคิดวิเคราะห์เชิงลึก",
        href: "/library",
        icon: Library,
        subItems: [
          { name: "ฐานคิดวิเคราะห์เชิงลึก (Deep Learning)", href: "/library?tab=deep-reasoning" },
        ],
      },
      {
        name: "นำเข้าทะเบียนคดี (Excel)",
        subtitle: "อัปโหลดไฟล์ทะเบียนคุมเพื่ออัปเดตข้อมูล",
        href: "/registry/import",
        icon: Upload,
        permission: "IMPORT_REGISTRY",
      },
    ],
  },
  {
    label: "จัดการระบบ",
    items: [
      {
        name: "จัดการบัญชีผู้ใช้งาน",
        subtitle: "เพิ่ม–แก้ไขสิทธิ์ผู้เข้าใช้งานระบบ",
        href: "/admin/users",
        icon: Users,
        permission: "MANAGE_USERS",
      },
      {
        name: "ตั้งค่าและสถานะระบบ",
        subtitle: "ตรวจสอบการเชื่อมต่อและระบบหลังบ้าน",
        href: "/admin/system",
        icon: Settings,
        permission: "VIEW_ADMIN_CONSOLE",
      },
    ],
  },
];

export function Sidebar({ user, onNavigate }: { user: SessionUser | null; onNavigate?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <div className="flex grow flex-col gap-y-4 overflow-y-auto border-r border-white/[0.08] bg-[#0a0a0c] px-4 pb-4 pt-5 text-white">
      <Link
        href="/dashboard"
        prefetch={true}
        onMouseEnter={() => router.prefetch("/dashboard")}
        onClick={onNavigate}
        className="group relative flex shrink-0 items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215] p-3 transition-colors hover:border-white/20"
      >
        <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white/20">
          <Image src={OWNER_PHOTO} alt="" fill sizes="96px" className="rounded-full object-cover object-[50%_15%]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block whitespace-nowrap text-sm font-bold leading-5 text-white" style={{ whiteSpace: "nowrap" }}>
            พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
          </span>
          <span className="mt-0.5 block whitespace-nowrap text-xs font-medium text-zinc-400">
            กรรมการ ก.พ.ค.ตร.
          </span>
        </span>
      </Link>

      <nav aria-label="เมนูหลัก" className="mt-0.5 flex flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-y-5">
          {navigationGroups.map((group) => {
            const visibleItems = group.items.filter(
              (item) => !item.permission || (user && hasPermission(user.role, item.permission)),
            );
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.label}>
                <div className="mb-1.5 px-2.5 text-[11px] font-bold tracking-wide text-zinc-500">
                  {group.label}
                </div>
                <ul role="list" className="space-y-1">
                  {visibleItems.map((item) => {
                    const isActive =
                      !item.external && pathname
                        ? item.href === "/dashboard"
                          ? pathname === "/dashboard"
                          : pathname.startsWith(item.href)
                        : false;

                    if (item.external) {
                      return (
                        <li key={item.name}>
                          <a
                            href={item.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={onNavigate}
                            className="group flex items-start gap-x-2.5 rounded-2xl border border-white/[0.08] bg-[#121215] px-3 py-2.5 text-sm font-semibold text-white transition-all hover:border-[#c81e2b]/60 hover:bg-white/[0.04]"
                          >
                            <item.icon
                              className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#c81e2b]"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-1.5 leading-snug">
                                <span className="truncate">{item.name}</span>
                                <ExternalLink
                                  className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                                  aria-hidden="true"
                                />
                              </span>
                              {item.subtitle ? (
                                <span className="mt-0.5 block text-[11px] font-normal leading-tight text-zinc-400">
                                  {item.subtitle}
                                </span>
                              ) : null}
                            </span>
                          </a>
                        </li>
                      );
                    }

                    return (
                      <li key={item.name}>
                        <Link
                          href={item.href}
                          prefetch={true}
                          onMouseEnter={() => router.prefetch(item.href)}
                          onClick={onNavigate}
                          aria-current={isActive ? "page" : undefined}
                          className={cn(
                            isActive
                              ? "bg-gradient-to-b from-[#d62839] to-[#991b1b] text-white shadow-[0_4px_14px_rgba(185,28,28,0.4)]"
                              : "text-zinc-400 hover:bg-white/[0.04] hover:text-white",
                            "group flex items-start gap-x-2.5 rounded-2xl px-3 py-2 text-sm leading-5 font-medium transition-all",
                          )}
                        >
                          <item.icon
                            className={cn(
                              isActive ? "text-white text-on-accent" : "text-zinc-500 group-hover:text-zinc-200",
                              "mt-0.5 h-4.5 w-4.5 shrink-0",
                            )}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                "block leading-snug font-semibold",
                                isActive ? "text-white text-on-accent" : "",
                              )}
                            >
                              {item.name}
                            </span>
                            {item.subtitle ? (
                              <span
                                className={cn(
                                  "mt-0.5 block text-[11px] font-normal leading-tight",
                                  isActive ? "text-white/85 text-on-accent" : "text-zinc-400",
                                )}
                              >
                                {item.subtitle}
                              </span>
                            ) : null}
                          </span>
                        </Link>
                        {item.subItems && item.subItems.length > 0 ? (
                          <ul role="list" className="mt-1 ml-6 space-y-0.5 border-l border-white/[0.12] pl-2.5">
                            {item.subItems.map((sub) => (
                              <li key={sub.href}>
                                <Link
                                  href={sub.href}
                                  prefetch={true}
                                  onMouseEnter={() => router.prefetch(sub.href)}
                                  onClick={onNavigate}
                                  className="block rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                                >
                                  {sub.name}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>

      <div className="mt-auto border-t border-white/[0.08] pt-3.5 text-center text-xs leading-5 text-zinc-500">
        <div className="mb-2.5 flex items-center justify-center">
          <ThemeToggle showLabel className="w-full justify-center" />
        </div>
        <p className="font-semibold text-white">พล.ต.อ.วิเชียร พจน์โพธิ์ศรี กรรมการ ก.พ.ค.ตร.</p>
        <p className="text-zinc-400">ระบบบริหารสำนวนและวิเคราะห์คำวินิจฉัย</p>
      </div>
    </div>
  );
}
