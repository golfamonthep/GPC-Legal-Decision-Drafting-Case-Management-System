"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "gpc-drafter-theme";
type ThemeMode = "light" | "dark";

function readInitialTheme(): ThemeMode {
  if (typeof document === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore storage failures
  }
  return "light";
}

function applyTheme(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", mode);
  document.documentElement.style.colorScheme = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage failures
  }
  window.dispatchEvent(new CustomEvent<ThemeMode>("gpc-theme-change", { detail: mode }));
}

export default function ThemeToggle({
  showLabel = false,
  className = "",
}: {
  showLabel?: boolean;
  className?: string;
}) {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(readInitialTheme());
    setMounted(true);

    const onCustom = (e: Event) => {
      const next = (e as CustomEvent<ThemeMode>).detail;
      if (next === "dark" || next === "light") setTheme(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === "dark" || e.newValue === "light")) {
        document.documentElement.setAttribute("data-theme", e.newValue);
        document.documentElement.style.colorScheme = e.newValue;
        setTheme(e.newValue);
      }
    };
    window.addEventListener("gpc-theme-change", onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("gpc-theme-change", onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const isDark = mounted && theme === "dark";

  const handleToggle = () => {
    const next: ThemeMode = isDark ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={isDark ? "สลับเป็นโหมดสว่าง" : "สลับเป็นโหมดมืด"}
      aria-pressed={isDark}
      title={isDark ? "สลับเป็นโหมดสว่าง" : "สลับเป็นโหมดมืด"}
      className={`exec-theme-toggle inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 ${className}`}
    >
      {isDark ? (
        <Moon className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
      ) : (
        <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
      )}
      {showLabel && <span>{isDark ? "โหมดมืด" : "โหมดสว่าง"}</span>}
    </button>
  );
}
