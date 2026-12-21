"use client";

import { usePathname } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { PageTransition } from "@/components/ui/effects";

const AUTH_PAGES = ["/login"];

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuth = AUTH_PAGES.some((p) => pathname.startsWith(p));

  if (isAuth) {
    return <>{children}</>;
  }

  return (
    <main
      id="main-content"
      className="relative z-[2] min-h-dvh flex flex-col bg-[var(--color-surface)] pt-safe"
    >
      <Navbar />
      <div className="flex-1 p-4 sm:p-5 md:p-6 max-w-7xl mx-auto w-full">
        <PageTransition>{children}</PageTransition>
      </div>
    </main>
  );
}
