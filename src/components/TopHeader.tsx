import { Search, Menu } from "lucide-react";
import { UserMenu } from "./UserMenu";
import { ThemeToggle } from "./ThemeToggle";
import type { SessionUser } from "@/lib/auth/currentUser";

export function TopHeader({
  user,
  onOpenMenu,
  menuOpen = false,
}: {
  user: SessionUser | null;
  onOpenMenu?: () => void;
  menuOpen?: boolean;
}) {
  return (
    <header className="sticky top-0 z-40 flex h-15 shrink-0 items-center gap-x-4 border-b border-white/[0.08] bg-[#0a0a0c]/95 px-4 backdrop-blur sm:gap-x-6 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="เปิดเมนูหลัก"
        aria-controls="mobile-navigation"
        aria-expanded={menuOpen}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#121215] text-white focus-visible:outline-2 focus-visible:outline-[#b91c1c] lg:hidden"
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-x-4 self-stretch lg:gap-x-6">
        <form className="relative flex min-w-0 flex-1 self-stretch" action="/cases" method="GET">
          <label htmlFor="search-field" className="sr-only">
            ค้นหาหมายเลขคดี...
          </label>
          <Search
            className="pointer-events-none absolute inset-y-0 left-0 h-full w-4.5 text-zinc-500"
            aria-hidden="true"
          />
          <input
            id="search-field"
            className="block h-full w-full border-0 bg-transparent py-0 pl-8 pr-0 text-white placeholder:text-zinc-500 focus:ring-0 sm:text-sm"
            placeholder="ค้นหาหมายเลขคดี, ชื่อผู้ร้อง, ชื่อคู่กรณี..."
            type="search"
            name="q"
          />
        </form>
        <div className="flex items-center gap-x-3">
          <UserMenu user={user} />
          <div className="h-5 w-px bg-white/[0.1] dark:bg-white/[0.08]" aria-hidden="true" />
          <ThemeToggle showLabel className="shrink-0" />
        </div>
      </div>
    </header>
  );
}
