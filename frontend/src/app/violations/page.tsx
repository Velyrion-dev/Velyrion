"use client";
import { useEffect, useMemo, useState, useCallback } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { api, type Violation, type Agent } from "@/lib/api";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { DataTable } from "@/components/ui/data-table";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function formatTime(ts: string) {
  return new Date(ts).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ViolationsPage() {
  const [violations, setViolations] = useState<Violation[]>([]);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const reload = useCallback(async () => {
    try {
      const [list, agents] = await Promise.all([
        api.getViolations(),
        api.getAgents().catch(() => [] as Agent[]),
      ]);
      setViolations(list);
      if (agents.length > 0) {
        const map: Record<string, string> = {};
        agents.forEach((a) => {
          map[a.agent_id] = a.agent_name;
        });
        setAgentNames(map);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    if (!autoRefresh) return;
    const interval = setInterval(reload, 15000);
    return () => clearInterval(interval);
  }, [reload, autoRefresh]);

  const filtered = useMemo(
    () =>
      violations.filter((v) => {
        const matchSeverity = !severityFilter || v.severity === severityFilter;
        const matchStatus = !statusFilter || (statusFilter === "open" ? !v.resolved : v.resolved);
        return matchSeverity && matchStatus;
      }),
    [violations, severityFilter, statusFilter]
  );

  const critical = violations.filter((v) => v.severity === "CRITICAL").length;
  const high = violations.filter((v) => v.severity === "HIGH").length;
  const unresolved = violations.filter((v) => !v.resolved).length;

  const columns = useMemo<ColumnDef<Violation>[]>(
    () => [
      {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => (
          <span className="timestamp whitespace-nowrap">{formatTime(row.original.timestamp)}</span>
        ),
      },
      {
        accessorKey: "agent_id",
        header: "Agent",
        cell: ({ row }) => (
          <code className="whitespace-nowrap text-[11px] text-cyan-400" title={row.original.agent_id}>
            {agentNames[row.original.agent_id] || row.original.agent_id}
          </code>
        ),
      },
      {
        accessorKey: "violation_type",
        header: "Type",
        cell: ({ row }) => (
          <span className="text-xs font-medium text-[var(--text-primary)]">
            {row.original.violation_type.replace(/_/g, " ")}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
        cell: ({ row }) => (
          <span className="block max-w-[300px] text-xs">{row.original.description}</span>
        ),
      },
      {
        accessorKey: "severity",
        header: "Severity",
        cell: ({ row }) => (
          <Badge variant={statusBadgeVariant(row.original.severity)}>{row.original.severity}</Badge>
        ),
      },
      {
        accessorKey: "action_taken",
        header: "Action",
        cell: ({ row }) => (
          <span
            className={cn(
              "text-[11px] font-semibold",
              row.original.action_taken === "BLOCKED" ? "text-red-400" : "text-amber-400"
            )}
          >
            {row.original.action_taken}
          </span>
        ),
      },
      {
        accessorKey: "resolved",
        header: "Status",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                row.original.resolved ? "bg-emerald-500" : "bg-red-500 animate-pulse"
              )}
            />
            {row.original.resolved ? "Resolved" : "Open"}
          </span>
        ),
      },
    ],
    [agentNames]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Violation Alert Panel"
        description="Policy violations detected across all AI agent activity"
        actions={
          <Button
            variant={autoRefresh ? "success" : "outline"}
            size="sm"
            onClick={() => setAutoRefresh(!autoRefresh)}
          >
            {autoRefresh ? "Pause" : "Resume"}
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard accent="red" label="Total Violations" value={violations.length} />
        <StatCard accent="red" label="Critical" value={critical} />
        <StatCard accent="yellow" label="High Severity" value={high} />
        <StatCard accent="purple" label="Unresolved" value={unresolved} />
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          searchPlaceholder="Search by type, description, agent..."
          emptyMessage="No violations match your filters."
          toolbarExtra={
            <>
              <Select
                className="w-40"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                aria-label="Filter by severity"
              >
                <option value="">All Severities</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </Select>
              <Select
                className="w-36"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All Status</option>
                <option value="open">Open</option>
                <option value="resolved">Resolved</option>
              </Select>
              <span className="timestamp">{filtered.length} violations</span>
            </>
          }
        />
      )}
    </div>
  );
}
