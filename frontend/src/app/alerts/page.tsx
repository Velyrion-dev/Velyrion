"use client";
import { useEffect, useState } from "react";
import { api, type Alert } from "@/lib/api";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ShieldAlert,
  AlertTriangle,
  UserCheck,
  Flame,
  CheckCircle2,
  RefreshCw,
  Clock,
} from "lucide-react";

function formatTime(ts: string) {
  try {
    return new Date(ts).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return ts;
  }
}

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = () => {
    setLoading(true);
    api.getAlerts().then(setAlerts).finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, []);

  const getAlertIcon = (type: string) => {
    switch (type) {
      case "VIOLATION":
        return <ShieldAlert className="h-3.5 w-3.5 text-red-400" />;
      case "ANOMALY":
        return <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />;
      case "HITL_REQUIRED":
        return <UserCheck className="h-3.5 w-3.5 text-violet-400" />;
      case "INCIDENT":
        return <Flame className="h-3.5 w-3.5 text-orange-400" />;
      default:
        return <ShieldAlert className="h-3.5 w-3.5" />;
    }
  };

  const borderForRisk = (risk: string) => {
    if (risk === "CRITICAL") return "border-l-red-500";
    if (risk === "HIGH") return "border-l-orange-500";
    if (risk === "MEDIUM") return "border-l-amber-500";
    return "border-l-emerald-500";
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Alert Center"
        description="Real-time system alerts — policy violations, behavioral anomalies, HITL escalations, and critical incidents"
        actions={
          <Button variant="secondary" size="sm" onClick={loadData} title="Refresh Alerts">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      <div className="space-y-2.5">
        {loading ? (
          [...Array(5)].map((_, i) => <Skeleton key={i} className="h-20 w-full" />)
        ) : alerts.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-[var(--text-muted)]">
              <CheckCircle2 className="mx-auto mb-3 h-9 w-9 text-emerald-400" />
              <h3 className="mb-1 text-base font-semibold text-[var(--text-primary)]">
                All Clear — No Active Alerts
              </h3>
              <p className="text-[13px]">
                All autonomous agent actions are within safe operating bounds.
              </p>
            </CardContent>
          </Card>
        ) : (
          alerts.map((a) => (
            <Card key={a.alert_id} className={cn("border-l-4", borderForRisk(a.risk_level))}>
              <CardContent className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        a.alert_type === "HITL_REQUIRED"
                          ? "purple"
                          : a.alert_type === "ANOMALY"
                          ? "warning"
                          : "destructive"
                      }
                    >
                      {getAlertIcon(a.alert_type)}
                      <span>{a.alert_type.replace(/_/g, " ")}</span>
                    </Badge>
                    <Badge variant={statusBadgeVariant(a.risk_level || "LOW")}>
                      {a.risk_level}
                    </Badge>
                  </div>
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {a.event_description}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>
                      Agent: <code className="text-cyan-400">{a.agent_id}</code>
                    </span>
                    <span>·</span>
                    <span>
                      Action: <strong>{a.action_taken}</strong>
                    </span>
                    {a.human_action_required && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-amber-400">
                          Requires: {a.human_action_required}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                  <Clock className="h-3 w-3" />
                  <span>{formatTime(a.timestamp)}</span>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
