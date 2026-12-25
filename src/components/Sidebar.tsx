"use client";

import { useState } from "react";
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
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth/currentUser";
import { hasPermission } from "@/lib/auth/permissions";
import { OWNER_PHOTO } from "@/lib/owner";

export const GPC_DRAFTER_PORTAL_URL = "/drafter";

interface NavSubItem {
  name: string;
  href: string;
}

interface NavItem {
  name: string;
  tooltip: string;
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
    label: "งานพิจารณาสำนวน",
    items: [
      {
        name: "แดชบอร์ด",
        tooltip: "สถิติและภาพรวมสถานะสำนวนทั้งหมด",
        href: "/dashboard",
        icon: LayoutDashboard,
      },
      {
        name: "ทะเบียนสำนวน",
        tooltip: "ค้นหาและดูรายละเอียดเรื่องร้องทุกข์–อุทธรณ์ทั้งหมด",
        href: "/cases",
        icon: Files,
      },
      {
        name: "ค้นหาบุคคล",
        tooltip: "ตรวจสอบชื่อบุคคลและประวัติคดีเบื้องต้น",
        href: "/person-search",
        icon: UserSearch,
        permission: "USE_ANALYSIS",
      },
      {
        name: "วิเคราะห์ AI",
        tooltip: "วิเคราะห์สำนวนและร่างคำวินิจฉัยด้วย AI",
        href: "/analysis",
        icon: Scale,
        permission: "USE_ANALYSIS",
        subItems: [
          { name: "ร้องทุกข์ · ระดับนายพล", href: "/analysis?tier=general" },
          { name: "ร้องทุกข์ · รอง ผบก.–สว.", href: "/analysis?tier=sub_general" },
          { name: "อุทธรณ์ · วินัย / ออกราชการ", href: "/analysis?tier=discipline_appeal" },
        ],
      },
      {
        name: "จัดทำร่างคำวินิจฉัย",
        tooltip: "เตรียมสำนวน PDF → OCR ตรวจคำผิด-ตัวเลข พรีวิว A4 และส่งออก Word (.docx) ในเว็บเดียว",
        href: "/drafter",
        icon: FileCheck2,
        subItems: [
          { name: "ทะเบียนงานร่าง", href: "/drafter?view=registry" },
          { name: "คู่มือและที่มา", href: "/drafter?view=guide" },
        ],
      },
    ],
  },
  {
    label: "ข้อมูลและระบบ",
    items: [
      {
        name: "คลังกฎหมาย",
        tooltip: "พ.ร.บ.ตำรวจ กฎ ก.ตร. และฐานคิดวิเคราะห์เชิงลึก",
        href: "/library",
        icon: Library,
        subItems: [
          { name: "ฐานคิดวิเคราะห์เชิงลึก", href: "/library?tab=deep-reasoning" },
        ],
      },
      {
        name: "นำเข้า Excel",
        tooltip: "อัปโหลดไฟล์ทะเบียนคุมคดีเพื่ออัปเดตข้อมูล",
        href: "/registry/import",
        icon: Upload,
        permission: "IMPORT_REGISTRY",
      },
      {
        name: "ผู้ใช้งาน",
        tooltip: "จัดการบัญชีและสิทธิ์ผู้เข้าใช้งานระบบ",
        href: "/admin/users",
        icon: Users,
        permission: "MANAGE_USERS",
      },
      {
        name: "ตั้งค่าระบบ",
        tooltip: "ตรวจสอบสถานะการเชื่อมต่อและระบบหลังบ้าน",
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
  const [openSubs, setOpenSubs] = useState<Record<string, boolean>>({});

  return (
    <div className="flex grow flex-col gap-y-5 overflow-y-auto border-r border-white/[0.08] bg-[#0a0a0c] px-3.5 pb-4 pt-5 text-white">
      <Link
        href="/dashboard"
        prefetch={true}
        onMouseEnter={() => router.prefetch("/dashboard")}
        onClick={onNavigate}
        className="group relative flex shrink-0 items-center gap-2.5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215] p-2.5 transition-colors hover:border-white/20"
      >
        <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#991b1b] ring-2 ring-white/20">
          <Image src={OWNER_PHOTO} alt="" fill sizes="80px" className="rounded-full object-cover object-[50%_15%]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block whitespace-nowrap text-[13px] font-bold leading-5 text-white">
            พล.ต.อ.วิเชียร พจน์โพธิ์ศรี
          </span>
          <span className="block whitespace-nowrap text-[11px] font-medium text-zinc-400">
            กรรมการ ก.พ.ค.ตร.
          </span>
        </span>
      </Link>

      <nav aria-label="เมนูหลัก" className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-y-5">
          {navigationGroups.map((group) => {
            const visibleItems = group.items.filter(
              (item) => !item.permission || (user && hasPermission(user.role, item.permission)),
            );
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.label}>
                <div className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-zinc-500">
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
                            title={item.tooltip}
                            onClick={onNavigate}
                            className="group flex h-10 items-center gap-x-2.5 rounded-xl px-3 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white"
                          >
                            <item.icon
                              className="h-4 w-4 shrink-0 text-[#c81e2b]"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate">{item.name}</span>
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-zinc-300"
                              aria-hidden="true"
                            />
                          </a>
                        </li>
                      );
                    }

                    const hasSubItems = Boolean(item.subItems && item.subItems.length > 0);
                    const isSubOpen = hasSubItems && (isActive || Boolean(openSubs[item.href]));

                    return (
                      <li key={item.name}>
                        <div className="flex items-center gap-1">
                          <Link
                            href={item.href}
                            prefetch={true}
                            title={item.tooltip}
                            onMouseEnter={() => router.prefetch(item.href)}
                            onClick={onNavigate}
                            aria-current={isActive ? "page" : undefined}
                            className={cn(
                              isActive
                                ? "bg-gradient-to-b from-[#d62839] to-[#991b1b] text-white shadow-[0_4px_14px_rgba(185,28,28,0.4)]"
                                : "text-zinc-400 hover:bg-white/[0.05] hover:text-white",
                              "group flex h-10 min-w-0 flex-1 items-center gap-x-2.5 rounded-xl px-3 text-sm font-medium transition-all",
                            )}
                          >
                            <item.icon
                              className={cn(
                                isActive ? "text-white text-on-accent" : "text-zinc-500 group-hover:text-zinc-200",
                                "h-4 w-4 shrink-0",
                              )}
                              aria-hidden="true"
                            />
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate",
                                isActive ? "font-semibold text-white text-on-accent" : "",
                              )}
                            >
                              {item.name}
                            </span>
                          </Link>
                          {hasSubItems ? (
                            <button
                              type="button"
                              aria-label={isSubOpen ? `ซ่อนหมวดย่อย${item.name}` : `แสดงหมวดย่อย${item.name}`}
                              aria-expanded={isSubOpen}
                              onClick={() =>
                                setOpenSubs((prev) => ({ ...prev, [item.href]: !isSubOpen }))
                              }
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-white"
                            >
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 transition-transform duration-150",
                                  isSubOpen ? "rotate-180" : "",
                                )}
                                aria-hidden="true"
                              />
                            </button>
                          ) : null}
                        </div>
                        {hasSubItems && isSubOpen ? (
                          <ul role="list" className="mt-1 ml-5 space-y-0.5 border-l border-white/[0.12] pl-2.5">
                            {item.subItems!.map((sub) => (
                              <li key={sub.href}>
                                <Link
                                  href={sub.href}
                                  prefetch={true}
                                  onMouseEnter={() => router.prefetch(sub.href)}
                                  onClick={onNavigate}
                                  className="block truncate rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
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

      <div className="mt-auto border-t border-white/[0.08] pt-3 text-center text-[11px] text-zinc-500">
        ระบบบริหารสำนวน ก.พ.ค.ตร.
      </div>
    </div>
  );
}
