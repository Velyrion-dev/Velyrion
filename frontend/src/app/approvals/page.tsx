"use client";
import { useEffect, useState, useCallback } from "react";
import { api, type ApprovalRequest, type Agent } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CheckCircle2 } from "lucide-react";

function formatTime(ts: string) {
  return new Date(ts).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const { toast } = useToast();
  const { canApprove } = usePermissions();

  const reload = useCallback(async () => {
    const [list, agents] = await Promise.all([
      api.getApprovals(),
      api.getAgents().catch(() => [] as Agent[]),
    ]);
    setApprovals(list);
    if (agents.length > 0) {
      const map: Record<string, string> = {};
      agents.forEach((a) => {
        map[a.agent_id] = a.agent_name;
      });
      setAgentNames(map);
    }
  }, []);

  useEffect(() => {
    reload().finally(() => setLoading(false));
    const interval = setInterval(reload, 10000);
    return () => clearInterval(interval);
  }, [reload]);

  const handle = async (id: string, action: "approve" | "reject") => {
    setProcessing(id);
    try {
      if (action === "approve") await api.approveRequest(id);
      else await api.rejectRequest(id);
      toast(`Request ${action}d successfully`, "success");
      await reload();
    } catch {
      toast(`Failed to ${action} request`, "error");
    } finally {
      setProcessing(null);
    }
  };

  const pending = approvals.filter((a) => a.status === "PENDING");
  const resolved = approvals.filter((a) => a.status !== "PENDING");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Human-in-the-Loop Approvals"
        description="Actions requiring human review before proceeding"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard accent="yellow" label="Pending" value={pending.length} />
        <StatCard
          accent="green"
          label="Approved"
          value={approvals.filter((a) => a.status === "APPROVED").length}
        />
        <StatCard
          accent="red"
          label="Rejected"
          value={approvals.filter((a) => a.status === "REJECTED").length}
        />
      </div>

      {pending.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Pending Approvals</h3>
          {pending.map((a) => (
            <Card key={a.request_id} className="border-l-[3px] border-l-amber-500">
              <CardContent className="flex flex-wrap items-start justify-between gap-3 p-5">
                <div className="min-w-0 flex-[1_1_240px]">
                  <div className="mb-1 text-sm font-medium text-[var(--text-primary)]">
                    {a.task_description}
                  </div>
                  <div className="mb-1.5 text-xs text-[var(--text-muted)]">
                    Agent:{" "}
                    <code className="text-cyan-400" title={a.agent_id}>
                      {agentNames[a.agent_id] || a.agent_id}
                    </code>{" "}
                    · {formatTime(a.timestamp)}
                  </div>
                  <div className="text-xs text-amber-400">Reason: {a.reason}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {canApprove ? (
                    <>
                      <Button
                        variant="success"
                        size="sm"
                        onClick={() => handle(a.request_id, "approve")}
                        disabled={processing === a.request_id}
                      >
                        {processing === a.request_id ? "..." : "Approve"}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => handle(a.request_id, "reject")}
                        disabled={processing === a.request_id}
                      >
                        {processing === a.request_id ? "..." : "Reject"}
                      </Button>
                    </>
                  ) : (
                    <Badge variant="warning" className="italic">
                      Read-Only (Viewer)
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {pending.length === 0 && !loading && (
        <Card>
          <CardContent className="py-12 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-11 w-11 text-emerald-400" />
            <h3 className="mb-1.5 text-base font-semibold text-emerald-400">All Clear</h3>
            <p className="text-xs text-[var(--text-muted)]">
              No pending approvals. All agent actions reviewed.
            </p>
          </CardContent>
        </Card>
      )}

      {resolved.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-[var(--text-primary)]">History</h3>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Timestamp</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Task</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Decision</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resolved.map((a) => (
                <TableRow key={a.request_id}>
                  <TableCell className="timestamp whitespace-nowrap">{formatTime(a.timestamp)}</TableCell>
                  <TableCell>
                    <code className="text-[11px] text-cyan-400" title={a.agent_id}>
                      {agentNames[a.agent_id] || a.agent_id}
                    </code>
                  </TableCell>
                  <TableCell className="text-xs font-medium text-[var(--text-primary)]">
                    {a.task_description}
                  </TableCell>
                  <TableCell className="text-xs">{a.reason}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(a.status)}>{a.status}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
