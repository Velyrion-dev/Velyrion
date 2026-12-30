"use client";
import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api, type Agent } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AlertTriangle, Bot, Pause, Plus, PowerOff, Unlock } from "lucide-react";

const registerSchema = z.object({
  agent_name: z.string().min(2, "Agent name is required"),
  owner_email: z.string().email("Valid owner email required"),
  department: z.string().min(2, "Department is required"),
  allowed_tools: z.string().optional(),
  allowed_data_sources: z.string().optional(),
  compliance_frameworks: z.string().optional(),
  max_token_budget: z.number().int().min(1000).max(100_000_000),
  max_task_duration_seconds: z.number().int().min(5).max(86400),
});

type RegisterValues = z.infer<typeof registerSchema>;

export default function AgentsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { canKillAgents, canRegisterAgents, canManageAgents } = usePermissions();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const { data: agents = [], isLoading } = useQuery<Agent[]>({
    queryKey: ["agents"],
    queryFn: () => api.getAgents(),
  });

  const reload = () => queryClient.invalidateQueries({ queryKey: ["agents"] });

  const departments = useMemo(
    () => [...new Set(agents.map((a) => a.department).filter(Boolean))],
    [agents]
  );

  const filtered = useMemo(
    () =>
      agents.filter(
        (a) =>
          (!deptFilter || a.department === deptFilter) &&
          (!statusFilter || a.status === statusFilter)
      ),
    [agents, deptFilter, statusFilter]
  );

  const columns = useMemo<ColumnDef<Agent>[]>(
    () => [
      {
        accessorKey: "agent_name",
        header: "Agent",
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-[var(--text-primary)]">{row.original.agent_name}</div>
            <div className="text-[11px] text-[var(--text-muted)]">{row.original.owner_email}</div>
          </div>
        ),
      },
      { accessorKey: "department", header: "Department" },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant={statusBadgeVariant(row.original.status)}>{row.original.status}</Badge>
        ),
      },
      {
        accessorKey: "total_actions",
        header: "Actions",
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.total_actions.toLocaleString()}</span>
        ),
      },
      {
        accessorKey: "total_violations",
        header: "Violations",
        cell: ({ row }) => {
          const v = row.original.total_violations;
          return (
            <span
              className={cn(
                "font-bold tabular-nums",
                v > 5 ? "text-red-400" : v > 0 ? "text-amber-400" : "text-emerald-400"
              )}
            >
              {v}
            </span>
          );
        },
      },
      {
        id: "budget",
        header: "Budget Usage",
        accessorFn: (a) => (a.max_token_budget > 0 ? a.tokens_used / a.max_token_budget : 0),
        cell: ({ row }) => {
          const a = row.original;
          const pct = a.max_token_budget > 0 ? (a.tokens_used / a.max_token_budget) * 100 : 0;
          return (
            <div className="min-w-[140px]">
              <div className="text-[11.5px] tabular-nums">
                {a.tokens_used.toLocaleString()} / {a.max_token_budget.toLocaleString()}
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-500/20">
                <div
                  className={cn(
                    "h-full rounded-full",
                    pct > 100 ? "bg-red-500" : pct > 75 ? "bg-amber-500" : "bg-cyan-500"
                  )}
                  style={{ width: `${Math.min(pct, 100)}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "total_cost_usd",
        header: "Spend",
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">${row.original.total_cost_usd.toFixed(2)}</span>
        ),
      },
      {
        id: "controls",
        header: "Controls",
        enableSorting: false,
        cell: ({ row }) => {
          const a = row.original;
          if (!canManageAgents) {
            return <span className="text-[11px] italic text-[var(--text-muted)]">Read-only</span>;
          }
          if (a.status === "ACTIVE") {
            return (
              <div className="flex flex-wrap gap-1.5">
                {canKillAgents && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={async () => {
                      try {
                        await api.killAgent(a.agent_id, "Manual kill");
                        reload();
                        toast("Agent terminated by administrator");
                      } catch (err: unknown) {
                        toast(err instanceof Error ? err.message : "Failed to kill agent", "error");
                      }
                    }}
                  >
                    <PowerOff className="h-3 w-3" /> Kill
                  </Button>
                )}
                <Button
                  variant="warning"
                  size="sm"
                  onClick={async () => {
                    try {
                      await api.pauseAgent(a.agent_id, "Manual pause");
                      reload();
                      toast("Agent quarantined / paused");
                    } catch (err: unknown) {
                      toast(err instanceof Error ? err.message : "Failed to pause agent", "error");
                    }
                  }}
                >
                  <Pause className="h-3 w-3" /> Pause
                </Button>
              </div>
            );
          }
          return (
            <Button
              variant="success"
              size="sm"
              onClick={async () => {
                try {
                  await api.unlockAgent(a.agent_id, "Manual unlock");
                  reload();
                  toast("Agent boundary restored / unlocked");
                } catch (err: unknown) {
                  toast(err instanceof Error ? err.message : "Failed to unlock agent", "error");
                }
              }}
            >
              <Unlock className="h-3 w-3" /> Unlock
            </Button>
          );
        },
      },
    ],
    [canKillAgents, canManageAgents] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agent Fleet Registry"
        description="Autonomous agents operating under active Velyrion governance boundaries"
        actions={
          canRegisterAgents && (
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="h-4 w-4" /> Register Agent
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Register New Autonomous Agent</DialogTitle>
                  <DialogDescription>
                    Provision runtime tool allowlists, budgets, and compliance boundaries.
                  </DialogDescription>
                </DialogHeader>
                <RegisterAgentForm
                  onDone={() => {
                    setDialogOpen(false);
                    reload();
                    toast("Agent registered successfully");
                  }}
                  onCancel={() => setDialogOpen(false)}
                />
              </DialogContent>
            </Dialog>
          )
        }
      />

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          searchPlaceholder="Search agents, owner email, or department..."
          emptyMessage="No agents match the specified criteria."
          toolbarExtra={
            <>
              <Select
                className="w-44"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter by department"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              <Select
                className="w-44"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="LOCKED">Quarantined / Locked</option>
                <option value="DEACTIVATED">Deactivated</option>
              </Select>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">
                {filtered.length} of {agents.length}
              </span>
            </>
          }
        />
      )}
    </div>
  );
}

function RegisterAgentForm({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [serverError, setServerError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      agent_name: "",
      owner_email: "",
      department: "",
      allowed_tools: "",
      allowed_data_sources: "",
      compliance_frameworks: "",
      max_token_budget: 100000,
      max_task_duration_seconds: 300,
    },
  });

  const onSubmit = async (values: RegisterValues) => {
    setServerError("");
    const splitCsv = (v?: string) =>
      (v || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    try {
      await api.createAgent({
        agent_name: values.agent_name,
        owner_email: values.owner_email,
        department: values.department,
        allowed_tools: splitCsv(values.allowed_tools),
        allowed_data_sources: splitCsv(values.allowed_data_sources),
        compliance_frameworks: splitCsv(values.compliance_frameworks),
        max_token_budget: values.max_token_budget,
        max_task_duration_seconds: values.max_task_duration_seconds,
      });
      onDone();
    } catch (err: unknown) {
      setServerError(err instanceof Error ? err.message : "Failed to register agent");
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {serverError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {serverError}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="ag-name">Agent Name *</Label>
          <Input id="ag-name" placeholder="e.g. DataSync Pro" {...register("agent_name")} />
          {errors.agent_name && <p className="mt-1 text-[11px] text-red-400">{errors.agent_name.message}</p>}
        </div>
        <div>
          <Label htmlFor="ag-email">Owner Email *</Label>
          <Input id="ag-email" type="email" placeholder="eng-leads@company.com" {...register("owner_email")} />
          {errors.owner_email && <p className="mt-1 text-[11px] text-red-400">{errors.owner_email.message}</p>}
        </div>
        <div>
          <Label htmlFor="ag-dept">Department *</Label>
          <Input id="ag-dept" placeholder="e.g. Engineering" {...register("department")} />
          {errors.department && <p className="mt-1 text-[11px] text-red-400">{errors.department.message}</p>}
        </div>
        <div>
          <Label htmlFor="ag-tools">Allowed Tools (comma-separated)</Label>
          <Input id="ag-tools" placeholder="api_call, database_query" {...register("allowed_tools")} />
        </div>
        <div>
          <Label htmlFor="ag-sources">Allowed Data Sources</Label>
          <Input id="ag-sources" placeholder="postgres_main, s3_lake" {...register("allowed_data_sources")} />
        </div>
        <div>
          <Label htmlFor="ag-fw">Compliance Frameworks</Label>
          <Input id="ag-fw" placeholder="SOC2, GDPR, HIPAA" {...register("compliance_frameworks")} />
        </div>
        <div>
          <Label htmlFor="ag-budget">Max Token Budget</Label>
          <Input id="ag-budget" type="number" {...register("max_token_budget", { valueAsNumber: true })} />
        </div>
        <div>
          <Label htmlFor="ag-dur">Max Task Duration (sec)</Label>
          <Input
            id="ag-dur"
            type="number"
            {...register("max_task_duration_seconds", { valueAsNumber: true })}
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          <Bot className="h-3.5 w-3.5" />
          {isSubmitting ? "Registering..." : "Provision Boundary"}
        </Button>
      </DialogFooter>
    </form>
  );
}
