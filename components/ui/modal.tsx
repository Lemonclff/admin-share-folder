"use client";

import { useEffect, useCallback, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  className?: string;
  showClose?: boolean;
  sheetOnMobile?: boolean;
}

const sizeClasses = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  full: "max-w-[calc(100vw-32px)] max-h-[calc(100vh-64px)]",
};

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
  className,
  showClose = true,
  sheetOnMobile = true,
}: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose]
  );

  useEffect(() => {
    if (open) {
      document.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, handleKeyDown]);

  if (!open) return null;

  return (
    <div
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center p-4",
        sheetOnMobile && "modal-sheet"
      )}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? "modal-title" : undefined}
      aria-describedby={description ? "modal-desc" : undefined}
    >
      <div
        className="absolute inset-0 bg-black/70 animate-[fadeIn_150ms_ease]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={contentRef}
        className={cn(
          "relative w-full rounded-2xl border-2 border-black",
          "bg-[var(--color-surface-secondary)] shadow-[8px_8px_0px_0px_#000]",
          "animate-[scale-in_200ms_var(--ease-out-expo)] overflow-y-auto overscroll-contain",
          "max-h-[min(90dvh,900px)]",
          sizeClasses[size],
          sheetOnMobile && "modal-sheet-content",
          className
        )}
      >
        {(title || showClose) && (
          <div className="flex items-start justify-between px-5 py-4 bg-[#ffe17c] text-black border-b-2 border-black">
            <div className="min-w-0 pr-2">
              {title && (
                <h2
                  id="modal-title"
                  className="font-display text-lg font-extrabold text-black tracking-tight"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p id="modal-desc" className="mt-0.5 text-xs font-medium text-black/80">
                  {description}
                </p>
              )}
            </div>
            {showClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg bg-white text-black border-2 border-black shadow-[2px_2px_0px_0px_#000] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none transition-all shrink-0"
                aria-label="Close"
              >
                <X size={16} strokeWidth={2.5} />
              </button>
            )}
          </div>
        )}

        <div className="px-5 sm:px-6 py-5 sm:py-6">{children}</div>
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  loading = false,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <p className="text-sm text-[var(--color-text-secondary)] mb-6">
        {message}
      </p>
      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="px-4 py-2.5 text-sm font-bold rounded-xl border-2 border-black bg-white text-black shadow-[3px_3px_0px_0px_#000] hover:translate-x-[3px] hover:translate-y-[3px] hover:shadow-none transition-all disabled:opacity-50 min-h-[44px]"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={cn(
            "px-4 py-2.5 text-sm font-bold rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[4px] hover:translate-y-[4px] hover:shadow-none transition-all disabled:opacity-50 min-h-[44px]",
            variant === "danger"
              ? "bg-[#ff5f57] text-black"
              : "bg-black text-[#ffe17c]"
          )}
        >
          {loading ? "Loading..." : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
