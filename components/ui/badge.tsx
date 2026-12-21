import { cn } from "@/lib/utils";

interface BadgeProps {
  children: React.ReactNode;
  variant?: "default" | "success" | "warning" | "danger" | "info" | "accent";
  size?: "sm" | "md";
  className?: string;
}

const variants = {
  default: "bg-white text-black border-2 border-black shadow-[2px_2px_0px_0px_#000]",
  success: "bg-[#b7c6c2] text-black border-2 border-black shadow-[2px_2px_0px_0px_#000]",
  warning: "bg-[#ffe17c] text-black border-2 border-black shadow-[2px_2px_0px_0px_#000]",
  danger: "bg-[#ff5f57] text-black border-2 border-black shadow-[2px_2px_0px_0px_#000]",
  info: "bg-[#b7c6c2] text-black border-2 border-black shadow-[2px_2px_0px_0px_#000]",
  accent: "bg-[#171e19] text-[#ffe17c] border-2 border-black shadow-[2px_2px_0px_0px_#000]",
};

const sizes = {
  sm: "px-2.5 py-0.5 text-[11px]",
  md: "px-3 py-1 text-xs",
};

export function Badge({
  children,
  variant = "default",
  size = "md",
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-bold tracking-wide",
        variants[variant],
        sizes[size],
        className
      )}
    >
      {children}
    </span>
  );
}
