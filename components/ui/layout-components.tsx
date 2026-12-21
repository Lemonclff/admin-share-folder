import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface PageContainerProps {
  children: ReactNode;
  className?: string;
}

export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div className={cn("space-y-5 sm:space-y-6", className)}>{children}</div>
  );
}

interface PageHeaderProps {
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  className?: string;
  badge?: ReactNode;
}

export function PageHeader({
  title,
  description,
  actions,
  className,
  badge,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "rounded-2xl border-2 border-black neo-dots-yellow text-black p-4 sm:p-6 shadow-[6px_6px_0px_0px_#000]",
        "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4",
        className
      )}
    >
      <div className="min-w-0 space-y-1.5">
        {badge && <div className="mb-1.5">{badge}</div>}
        <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tighter text-black leading-tight">
          {title}
        </h1>
        {description && (
          <p className="text-xs sm:text-sm font-medium text-black/80 max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {actions}
        </div>
      )}
    </div>
  );
}

interface TableWrapperProps {
  children: ReactNode;
  className?: string;
}

export function TableWrapper({ children, className }: TableWrapperProps) {
  return (
    <div
      className={cn(
        "rounded-2xl border-2 border-black overflow-hidden bg-[var(--color-surface-secondary)] shadow-[4px_4px_0px_0px_#000]",
        className
      )}
    >
      <div
        className="overflow-x-auto scrollbar-none"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        <table className="w-full text-sm">{children}</table>
      </div>
    </div>
  );
}

export function Th({
  children,
  className,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "px-3 sm:px-4 py-3 text-left text-xs font-extrabold text-black uppercase tracking-wider bg-[#b7c6c2] border-b-2 border-black whitespace-nowrap",
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn(
        "px-3 sm:px-4 py-3 text-[var(--color-text-primary)] border-b border-[var(--color-border-light)] whitespace-nowrap",
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}

export function Tr({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        "transition-colors duration-100 hover:bg-[#ffe17c]/25",
        className
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

interface StatsGridProps {
  children: ReactNode;
  cols?: 2 | 3 | 4;
  className?: string;
}

export function StatsGrid({ children, cols = 4, className }: StatsGridProps) {
  const colClasses = {
    2: "grid-cols-1 sm:grid-cols-2",
    3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
    4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  };

  return (
    <div
      className={cn(
        "grid gap-4 stagger-children",
        colClasses[cols],
        className
      )}
    >
      {children}
    </div>
  );
}

interface ContentGridProps {
  children: ReactNode;
  sidebar?: ReactNode;
  className?: string;
}

export function ContentGrid({ children, sidebar, className }: ContentGridProps) {
  if (sidebar) {
    return (
      <div
        className={cn(
          "grid grid-cols-1 lg:grid-cols-3 gap-4",
          className
        )}
      >
        <div className="lg:col-span-2 space-y-4">{children}</div>
        <div className="space-y-4">{sidebar}</div>
      </div>
    );
  }
  return (
    <div className={cn("grid grid-cols-1 lg:grid-cols-2 gap-4", className)}>
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl border-2 border-dashed border-black bg-[#f4f4f5] text-black",
        className
      )}
    >
      {icon && (
        <div className="mb-4 p-4 rounded-xl bg-[#ffe17c] border-2 border-black shadow-[4px_4px_0px_0px_#000] text-black">
          {icon}
        </div>
      )}
      <h3 className="font-display text-lg font-extrabold text-black">
        {title}
      </h3>
      {description && (
        <p className="mt-1.5 text-sm text-black/75 max-w-sm">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
