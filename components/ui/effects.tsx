"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { ReactNode, CSSProperties } from "react";

/* No blurry ambient orbs in Neo-Brutalism */
export function AmbientBackground() {
  return null;
}

export function PageTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const pathname = usePathname();
  return (
    <div key={pathname} className={cn("page-enter", className)}>
      {children}
    </div>
  );
}

export function FadeIn({
  children,
  className,
  delay = 0,
  direction = "up",
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  direction?: "up" | "none" | "scale";
}) {
  const anim =
    direction === "scale"
      ? "animate-scale-in"
      : direction === "none"
        ? "animate-fade-in"
        : "animate-fade-up";

  return (
    <div
      className={cn(anim, className)}
      style={
        { animationDelay: `${delay}ms`, animationFillMode: "both" } as CSSProperties
      }
    >
      {children}
    </div>
  );
}

export function Stagger({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("stagger-children", className)}>{children}</div>;
}

export function GradientOrb() {
  return null;
}

export function IconBadge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
  glow?: boolean;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center justify-center rounded-xl p-2.5 border-2 border-black",
        "bg-[#b7c6c2] text-black shadow-[3px_3px_0px_0px_#000]",
        className
      )}
    >
      {children}
    </div>
  );
}
