import * as React from "react";
import { cn } from "@/lib/utils";

const ACCENT_TOP: Record<string, string> = {
  blue: "before:bg-gradient-to-r before:from-blue-500 before:to-indigo-500",
  green: "before:bg-gradient-to-r before:from-emerald-500 before:to-teal-500",
  yellow: "before:bg-amber-500",
  red: "before:bg-gradient-to-r before:from-red-500 before:to-orange-500",
  purple: "before:bg-violet-500",
  cyan: "before:bg-cyan-500",
};

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  accent?: keyof typeof ACCENT_TOP;
  icon?: React.ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  subtitle,
  accent = "blue",
  icon,
  className,
}: StatCardProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 transition-all hover:border-blue-500/30 before:absolute before:inset-x-0 before:top-0 before:h-[3px]",
        ACCENT_TOP[accent] || ACCENT_TOP.blue,
        className
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </span>
        {icon && <span className="text-[var(--text-muted)]">{icon}</span>}
      </div>
      <div className="mb-1 text-3xl font-extrabold leading-none tabular-nums text-[var(--text-primary)]">
        {value}
      </div>
      {subtitle && <div className="text-xs text-[var(--text-secondary)]">{subtitle}</div>}
    </div>
  );
}
