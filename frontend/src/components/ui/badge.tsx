import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide whitespace-nowrap border border-transparent",
  {
    variants: {
      variant: {
        default: "bg-blue-500/15 text-blue-400 border-blue-500/25",
        secondary: "bg-slate-500/15 text-[var(--text-secondary)] border-[var(--border-subtle)]",
        success: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25",
        warning: "bg-amber-500/15 text-amber-400 border-amber-500/25",
        orange: "bg-orange-500/15 text-orange-400 border-orange-500/25",
        destructive: "bg-red-500/15 text-red-400 border-red-500/25",
        purple: "bg-violet-500/15 text-violet-400 border-violet-500/25",
        cyan: "bg-cyan-500/15 text-cyan-400 border-cyan-500/25",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function statusBadgeVariant(
  status?: string | null
): VariantProps<typeof badgeVariants>["variant"] {
  const s = (status || "").toUpperCase();
  if (["ACTIVE", "LOW", "APPROVED", "HEALTHY", "OK", "VERIFIED", "OPEN"].includes(s)) {
    return "success";
  }
  if (["MEDIUM", "PENDING", "PAUSED", "FAIR", "PAST_DUE", "WARN", "WARNING"].includes(s)) {
    return "warning";
  }
  if (["HIGH", "POOR"].includes(s)) return "orange";
  if (["LOCKED", "CRITICAL", "REJECTED", "SUSPENDED", "REVOKED", "KILLED", "BLOCKED", "CANCELED", "ERROR"].includes(s)) {
    return "destructive";
  }
  if (["SUPER_ADMIN", "HITL", "PRO"].includes(s)) return "purple";
  if (["ENTERPRISE", "VIEWER", "OPERATOR"].includes(s)) return "cyan";
  return "secondary";
}
