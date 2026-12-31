"use client";
import { useEffect, useState, useCallback } from "react";
import { api, type Incident, type Agent } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { usePermissions } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ShieldCheck } from "lucide-react";

function formatTime(ts: string) {
  return new Date(ts).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function IncidentsPage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState<string | null>(null);
  const { toast } = useToast();
  const { isAdmin, isOperator } = usePermissions();

  const reload = useCallback(async () => {
    try {
      const [list, agents] = await Promise.all([
        api.getIncidents(),
        api.getAgents().catch(() => [] as Agent[]),
      ]);
      setIncidents(list);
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
    const interval = setInterval(reload, 15000);
    return () => clearInterval(interval);
  }, [reload]);

  const handleResolve = async (id: string) => {
    setResolving(id);
    try {
      await api.resolveIncident(id);
      toast("Incident resolved — agent unlocked", "success");
      await reload();
    } catch {
      toast("Failed to resolve incident", "error");
    } finally {
      setResolving(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Incident Response Log"
        description="Critical security incidents — automated response, immutable audit trail"
      />

      {loading && <Skeleton className="h-32 w-full" />}

      {incidents.length === 0 && !loading && (
        <Card>
          <CardContent className="py-12 text-center">
            <ShieldCheck className="mx-auto mb-3 h-11 w-11 text-emerald-400" />
            <h3 className="mb-1.5 text-base font-semibold text-emerald-400">No Incidents</h3>
            <p className="text-xs text-[var(--text-muted)]">
              No critical incidents to report. System operating normally.
            </p>
          </CardContent>
        </Card>
      )}

      {incidents.map((inc) => (
        <Card
          key={inc.incident_id}
          className={cn(
            "border-l-[3px]",
            inc.resolution_status === "RESOLVED" ? "border-l-emerald-500" : "border-l-red-500"
          )}
        >
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="mb-1.5 flex items-center gap-2">
                  <Badge variant="destructive">CRITICAL INCIDENT</Badge>
                  <Badge variant={inc.resolution_status === "RESOLVED" ? "success" : "warning"}>
                    {inc.resolution_status.replace(/_/g, " ")}
                  </Badge>
                </div>
                <div className="timestamp">{formatTime(inc.timestamp)}</div>
              </div>
              {inc.resolution_status !== "RESOLVED" &&
                (isAdmin || isOperator ? (
                  <Button
                    variant="success"
                    size="sm"
                    onClick={() => handleResolve(inc.incident_id)}
                    disabled={resolving === inc.incident_id}
                  >
                    {resolving === inc.incident_id ? "Resolving..." : "Resolve & Unlock Agent"}
                  </Button>
                ) : (
                  <Badge variant="warning" className="italic">
                    Resolution Restricted (Viewer)
                  </Badge>
                ))}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <div className="mb-1 text-[11px] uppercase text-[var(--text-muted)]">Agent</div>
                <code className="text-[13px] text-cyan-400" title={inc.agent_id}>
                  {agentNames[inc.agent_id] || inc.agent_id}
                </code>
              </div>
              <div>
                <div className="mb-1 text-[11px] uppercase text-[var(--text-muted)]">Violation Type</div>
                <span className="font-semibold text-red-400">
                  {inc.violation_type.replace(/_/g, " ")}
                </span>
              </div>
              <div>
                <div className="mb-1 text-[11px] uppercase text-[var(--text-muted)]">System Action</div>
                <span className="font-semibold text-orange-400">{inc.system_action}</span>
              </div>
            </div>

            <details className="cursor-pointer">
              <summary className="text-xs font-semibold text-[var(--text-secondary)]">
                View Agent State Snapshot
              </summary>
              <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-[var(--bg-secondary)] p-3 text-[11px] text-cyan-400">
                {JSON.stringify(JSON.parse(inc.agent_state_snapshot || "{}"), null, 2)}
              </pre>
            </details>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
