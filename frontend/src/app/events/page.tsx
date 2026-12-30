"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { type ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { api, type AuditEvent } from "@/lib/api";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function formatTime(ts: string) {
  const d = new Date(ts);
  const mon = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  return `${mon} ${day}, ${h}:${m}:${s}`;
}

export default function EventsPage() {
  const [riskFilter, setRiskFilter] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const {
    data: events = [],
    isLoading,
    error,
    dataUpdatedAt,
    refetch,
  } = useQuery<AuditEvent[]>({
    queryKey: ["events", 200],
    queryFn: () => api.getEvents(200),
    refetchInterval: autoRefresh ? 10_000 : false,
  });

  const filtered = useMemo(
    () => (riskFilter ? events.filter((e) => e.risk_level === riskFilter) : events),
    [events, riskFilter]
  );

  const columns = useMemo<ColumnDef<AuditEvent>[]>(
    () => [
      {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => (
          <span className="timestamp whitespace-nowrap">{formatTime(row.original.timestamp)}</span>
        ),
      },
      {
        accessorKey: "agent_name",
        header: "Agent",
        cell: ({ row }) => (
          <span className="font-medium text-[var(--text-primary)]">{row.original.agent_name}</span>
        ),
      },
      {
        accessorKey: "task_description",
        header: "Task",
        cell: ({ row }) => (
          <span className="block max-w-[300px] truncate" title={row.original.task_description}>
            {row.original.task_description}
          </span>
        ),
      },
      {
        accessorKey: "tool_used",
        header: "Tool",
        cell: ({ row }) => (
          <code className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[11px] text-cyan-400">
            {row.original.tool_used}
          </code>
        ),
      },
      {
        accessorKey: "confidence_score",
        header: "Confidence",
        cell: ({ row }) => {
          const score = row.original.confidence_score;
          return (
            <span
              className={cn(
                "font-bold tabular-nums",
                score >= 0.8 ? "text-emerald-400" : score >= 0.6 ? "text-amber-400" : "text-red-400"
              )}
            >
              {(score * 100).toFixed(0)}%
            </span>
          );
        },
      },
      {
        accessorKey: "duration_ms",
        header: "Duration",
        cell: ({ row }) => <span className="text-xs tabular-nums">{row.original.duration_ms}ms</span>,
      },
      {
        accessorKey: "token_cost",
        header: "Tokens",
        cell: ({ row }) => (
          <span className="text-xs tabular-nums">{row.original.token_cost.toLocaleString()}</span>
        ),
      },
      {
        accessorKey: "risk_level",
        header: "Risk",
        cell: ({ row }) => (
          <Badge variant={statusBadgeVariant(row.original.risk_level)}>
            {row.original.risk_level}
          </Badge>
        ),
      },
      {
        accessorKey: "human_in_loop",
        header: "HITL",
        cell: ({ row }) =>
          row.original.human_in_loop ? <Badge variant="purple">HITL</Badge> : null,
      },
    ],
    []
  );

  const errorMessage = error instanceof Error ? error.message : error ? String(error) : null;
  const lastUpdatedText = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString([], { hour12: false })
    : "";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live Activity Feed"
        description="Real-time audit trail of all agent actions across your organization"
        actions={
          <>
            {autoRefresh && (
              <div className="live-indicator">
                <span className="live-dot" />
                Live
              </div>
            )}
            <Button
              variant={autoRefresh ? "success" : "outline"}
              size="sm"
              onClick={() => setAutoRefresh(!autoRefresh)}
            >
              {autoRefresh ? "Pause" : "Resume"}
            </Button>
          </>
        }
      />

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--text-primary)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <span>Unable to load events: {errorMessage}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
            {/auth|token|login/i.test(errorMessage) && (
              <Link href="/login">
                <Button size="sm">Sign in</Button>
              </Link>
            )}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(8)].map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          pageSize={25}
          searchPlaceholder="Search by agent, task, or tool..."
          emptyMessage={
            errorMessage
              ? "Events could not be loaded. Click Retry above or sign in again."
              : "No events match your filters."
          }
          toolbarExtra={
            <>
              <Select
                className="w-40"
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                aria-label="Filter by risk level"
              >
                <option value="">All Risk Levels</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </Select>
              <span className="timestamp" suppressHydrationWarning>
                {filtered.length} events{lastUpdatedText ? ` · Updated ${lastUpdatedText}` : ""}
              </span>
            </>
          }
        />
      )}
    </div>
  );
}
