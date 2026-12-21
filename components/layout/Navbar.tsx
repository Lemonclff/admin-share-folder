"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LogOut,
  Sun,
  Moon,
  UserCircle,
  Crown,
  HardDrive,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import { useEffect, useState } from "react";

export function Navbar() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [user, setUser] = useState<{
    username: string;
    isAdmin: boolean;
    isSuperAdmin?: boolean;
    userId: number;
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.username) setUser(d);
      })
      .catch(() => {});
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <header
      className={cn(
        "sticky top-safe z-30 flex items-center justify-between h-16 sm:h-20 px-3 sm:px-5 md:px-6 gap-2",
        "bg-[#ffe17c] text-black border-b-2 border-black"
      )}
    >
      {/* Left: Brand */}
      <Link
        href="/share"
        className="flex items-center gap-2.5 min-w-0"
        aria-label="共享資料夾"
      >
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-black border-2 border-black shadow-[3px_3px_0px_0px_#000] shrink-0">
          <HardDrive size={19} className="text-[#ffe17c]" />
        </div>
        <div className="min-w-0 leading-tight">
          <div className="font-display text-base sm:text-lg font-extrabold tracking-tight text-black truncate">
            共享資料夾
          </div>
          <div className="hidden sm:block text-[10px] font-mono font-bold text-black/70 uppercase tracking-wider">
            ADMIN SHARE FOLDER
          </div>
        </div>
      </Link>

      {/* Right: Actions */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] hover:translate-x-[3px] hover:translate-y-[3px] hover:shadow-none transition-all"
          aria-label={
            theme === "dark" ? "切換至 Lumina 亮黃模式" : "切換至 Charcoal 炭黑模式"
          }
          title={theme === "dark" ? "Lumina 亮黃模式" : "Charcoal 炭黑模式"}
        >
          {theme === "dark" ? (
            <Sun size={18} strokeWidth={2.25} />
          ) : (
            <Moon size={18} strokeWidth={2.25} />
          )}
        </button>

        {/* Logout */}
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] hover:bg-[#171e19] hover:text-[#ffe17c] hover:translate-x-[3px] hover:translate-y-[3px] hover:shadow-none transition-all"
          title="登出"
          aria-label="Logout"
        >
          <LogOut size={17} strokeWidth={2.25} />
        </button>

        {/* User Badge */}
        {user ? (
          <div className="hidden sm:flex items-center gap-2 pl-2 border-l-2 border-black">
            <div className="w-9 h-9 rounded-lg bg-[#171e19] text-[#ffe17c] border-2 border-black flex items-center justify-center font-display text-sm font-extrabold">
              {user.isAdmin || user.isSuperAdmin ? (
                <Crown size={15} />
              ) : (
                user.username.charAt(0).toUpperCase()
              )}
            </div>
            <div className="hidden md:block text-left leading-tight">
              <div className="text-xs font-extrabold text-black">
                {user.username}
              </div>
              {(user.isAdmin || user.isSuperAdmin) && (
                <div className="text-[10px] font-mono font-bold text-black/75">
                  {user.isSuperAdmin ? "SUPER ADMIN" : "ADMIN"}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="hidden sm:flex items-center pl-2 border-l-2 border-black">
            <div className="w-9 h-9 rounded-lg bg-white border-2 border-black flex items-center justify-center">
              <UserCircle size={18} className="text-black" />
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
