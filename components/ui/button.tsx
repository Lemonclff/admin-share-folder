"use client";

import { cn } from "@/lib/utils";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline" | "yellow";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}

export function Button({
  className,
  variant = "primary",
  size = "md",
  loading,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      "bg-black text-white border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none active:translate-x-[4px] active:translate-y-[4px] active:shadow-none",
    yellow:
      "bg-[#ffe17c] text-black border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none active:translate-x-[4px] active:translate-y-[4px] active:shadow-none",
    secondary:
      "bg-white text-black border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:bg-[#b7c6c2] hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none",
    ghost:
      "bg-transparent text-[var(--color-text-primary)] border-2 border-transparent hover:border-black hover:bg-[#ffe17c] hover:text-black",
    danger:
      "bg-[#ff5f57] text-black border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none",
    outline:
      "bg-[var(--color-surface-secondary)] text-[var(--color-text-primary)] border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:bg-[#ffe17c] hover:text-black hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none",
  };

  // Strictly geometric corners <= 12px (rounded-lg = 8px, rounded-xl = 12px)
  const sizes = {
    sm: "px-3 py-2 text-xs rounded-lg min-h-[40px] sm:min-h-[36px]",
    md: "px-4 py-2.5 text-sm rounded-xl min-h-[44px]",
    lg: "px-6 py-3 text-base rounded-xl min-h-[48px]",
    icon: "p-2.5 rounded-xl min-h-[44px] min-w-[44px]",
  };

  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 font-bold",
        "transition-all duration-150 ease-spring",
        "disabled:opacity-50 disabled:pointer-events-none",
        "select-none",
        variants[variant],
        sizes[size],
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <svg
          className="animate-spin h-4 w-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="opacity-30"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="3"
          />
          <path
            className="opacity-90"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      )}
      {children}
    </button>
  );
}
