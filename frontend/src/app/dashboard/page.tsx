"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, type DashboardStats, type AgentHealth, type AgentCost } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  DollarSign,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Zap,
} from "lucide-react";

interface ComplianceSummary {
  assessment_id: string;
  regulation_id: string;
  regulation_name: string;
  compliance_rate: number;
  assessed_at: string;
  tenant_scope?: string;
  evidence_count?: number;
  scoring_definition?: string;
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "#ef4444",
  HIGH: "#f97316",
  MEDIUM: "#f59e0b",
  LOW: "#10b981",
};

function HealthProgress({ score }: { score: number }) {
  const barColor =
    score >= 90
      ? "bg-gradient-to-r from-emerald-500 to-teal-500"
      : score >= 70
      ? "bg-blue-500"
      : score >= 50
      ? "bg-amber-500"
      : "bg-red-500";
  const textColor =
    score >= 70 ? "text-emerald-400" : score >= 50 ? "text-amber-400" : "text-red-400";

  return (
    <div className="flex items-center gap-2.5">
      <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-500/20">
        <div className={cn("h-full rounded-full transition-all", barColor)} style={{ width: `${score}%` }} />
      </div>
      <span className={cn("text-xs font-bold tabular-nums", textColor)}>{score}</span>
    </div>
  );
}

function CostProgress({ pct }: { pct: number }) {
  const barColor = pct > 100 ? "bg-red-500" : pct > 75 ? "bg-amber-500" : "bg-cyan-500";
  const textColor = pct > 100 ? "text-red-400" : pct > 75 ? "text-amber-400" : "text-cyan-400";

  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-500/20">
        <div
          className={cn("h-full rounded-full transition-all", barColor)}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <span className={cn("min-w-[46px] text-right text-xs font-semibold tabular-nums", textColor)}>
        {pct.toFixed(1)}%
      </span>
    </div>
  );
}

export default function DashboardPage() {
  const { canRegisterAgents } = usePermissions();
  const queryClient = useQueryClient();
  const [seedingSample, setSeedingSample] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOnboardingDismissed(localStorage.getItem("velyrion_onboarding_dismissed") === "1");
    }
  }, []);

  const statsQuery = useQuery<DashboardStats>({
    queryKey: ["dashboard", "stats"],
    queryFn: () => api.getStats(),
  });
  const healthQuery = useQuery<AgentHealth[]>({
    queryKey: ["dashboard", "health"],
    queryFn: () => api.getHealth(),
  });
  const costsQuery = useQuery<AgentCost[]>({
    queryKey: ["dashboard", "costs"],
    queryFn: () => api.getCosts(),
  });
  const complianceQuery = useQuery<ComplianceSummary[]>({
    queryKey: ["dashboard", "regulatory"],
    queryFn: () => api.getRegulatoryAssessments().catch(() => []),
  });

  const stats = statsQuery.data;
  const health = healthQuery.data ?? [];
  const costs = costsQuery.data ?? [];
  const compliance = complianceQuery.data ?? [];
  const refreshing = statsQuery.isFetching || healthQuery.isFetching || costsQuery.isFetching;

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  if (statsQuery.isLoading || !stats) {
    return (
      <div>
        <PageHeader
          title="Governance Overview"
          description="Loading real-time fleet telemetry..."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }

  const severityData = Object.entries(stats.violations_by_severity || {}).map(([name, value]) => ({
    name,
    value,
    color: SEVERITY_COLORS[name.toUpperCase()] || "#64748b",
  }));

  const costChartData = costs.slice(0, 8).map((c) => ({
    name: c.agent_name.length > 14 ? `${c.agent_name.slice(0, 14)}…` : c.agent_name,
    cost: Number(c.total_cost_usd.toFixed(2)),
    utilization: Number(c.budget_usage_pct.toFixed(1)),
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Governance Overview"
        description="Real-time security telemetry, policy enforcement, and spend analytics"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={refreshAll} disabled={refreshing}>
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              {refreshing ? "Refreshing..." : "Refresh"}
            </Button>
            <Link href="/connect">
              <Button size="sm">
                <Bot className="h-3.5 w-3.5" />
                Connect Agent
              </Button>
            </Link>
          </>
        }
      />

      {/* Runtime Perimeter Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span className="font-bold text-[var(--text-primary)]">
            Runtime Perimeter:{" "}
            <span className={stats.total_agents > 0 ? "text-emerald-400" : "text-cyan-400"}>
              {stats.total_agents > 0 ? "Guardrails Enforcing" : "Policy Rules Armed (No Agents Enrolled)"}
            </span>
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            · Pre-Execution Policy Engine Ready (&lt; 15ms server eval target)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/policies">
            <Button variant="ghost" size="sm">Review Active Policies →</Button>
          </Link>
          <Link href="/regulatory">
            <Button variant="ghost" size="sm">Compliance Pack →</Button>
          </Link>
        </div>
      </div>

      {/* Empty-Tenant Guided Onboarding */}
      {stats.total_agents === 0 && !onboardingDismissed && (
        <Card className="border-sky-500/30 bg-sky-500/[0.04]">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Workspace Onboarding Checklist (0 Agents Enrolled)</CardTitle>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Connect your first autonomous agent or load a multi-cloud sample fleet to populate telemetry.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOnboardingDismissed(true);
                if (typeof window !== "undefined") localStorage.setItem("velyrion_onboarding_dismissed", "1");
              }}
            >
              Dismiss
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {canRegisterAgents ? (
                <Link href="/settings?tab=api" className="block">
                  <Button variant="secondary" size="sm" className="w-full justify-between">
                    <span>1. Generate Scoped API Key</span>
                    <span>→</span>
                  </Button>
                </Link>
              ) : (
                <Link href="/policies" className="block">
                  <Button variant="secondary" size="sm" className="w-full justify-between">
                    <span>1. Review Policies (Viewer)</span>
                    <span>→</span>
                  </Button>
                </Link>
              )}
              <Link href="/connect" className="block">
                <Button size="sm" className="w-full justify-between">
                  <span>{canRegisterAgents ? "2. Connect Cloud Agent" : "2. Read Connector Guides"}</span>
                  <span>→</span>
                </Button>
              </Link>
              {canRegisterAgents ? (
                <Button
                  variant="success"
                  size="sm"
                  className="w-full justify-between"
                  disabled={seedingSample}
                  onClick={async () => {
                    setSeedingSample(true);
                    setSampleError(null);
                    try {
                      await api.seedSampleFleet();
                      refreshAll();
                    } catch (e: unknown) {
                      setSampleError(e instanceof Error ? e.message : "Failed to load sample fleet");
                    } finally {
                      setSeedingSample(false);
                    }
                  }}
                >
                  <span>{seedingSample ? "Loading Sample Fleet..." : "3. Load Multi-Cloud Sample Fleet"}</span>
                  <Zap className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Link href="/docs" className="block">
                  <Button variant="secondary" size="sm" className="w-full justify-between">
                    <span>3. Explore API Docs</span>
                    <span>→</span>
                  </Button>
                </Link>
              )}
            </div>
            {sampleError && <p className="mt-2 text-xs text-red-400">{sampleError}</p>}
          </CardContent>
        </Card>
      )}

      {/* Core KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          accent="blue"
          label="Total Fleet"
          value={stats.total_agents}
          icon={<Bot className="h-4 w-4 opacity-70" />}
          subtitle={
            <>
              <span className="font-semibold text-emerald-400">{stats.active_agents} active</span> ·{" "}
              {stats.locked_agents} quarantined
            </>
          }
        />
        <StatCard
          accent="green"
          label="Total Events"
          value={stats.total_events.toLocaleString()}
          icon={<Activity className="h-4 w-4 opacity-70" />}
          subtitle={
            <>
              <span className="font-semibold text-cyan-400">{stats.events_last_24h}</span> in last 24h
            </>
          }
        />
        <StatCard
          accent="red"
          label="Policy Violations"
          value={stats.total_violations}
          icon={<ShieldAlert className="h-4 w-4 text-red-400" />}
          subtitle={`${stats.violations_by_severity?.CRITICAL || 0} critical · ${stats.violations_by_severity?.HIGH || 0} high`}
        />
        <StatCard
          accent="yellow"
          label="Anomalies"
          value={stats.total_anomalies}
          icon={<AlertTriangle className="h-4 w-4 opacity-70" />}
          subtitle="Statistical outliers detected"
        />
        <StatCard
          accent="purple"
          label="Pending HITL"
          value={stats.pending_approvals}
          icon={<CheckCircle2 className="h-4 w-4 opacity-70" />}
          subtitle="Awaiting operator sign-off"
        />
        <StatCard
          accent="cyan"
          label="Token Spend"
          value={`$${stats.total_cost_usd.toFixed(2)}`}
          icon={<DollarSign className="h-4 w-4 opacity-70" />}
          subtitle="Cumulative model consumption"
        />
      </div>

      {/* Recharts Visualizations */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-400" />
              Violations by Severity Tier
            </CardTitle>
            <Link href="/violations">
              <Button variant="ghost" size="sm">
                All Violations <ArrowUpRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {severityData.length === 0 ? (
              <p className="py-12 text-center text-xs text-[var(--text-muted)]">No violations recorded.</p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={severityData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                      {severityData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-amber-400" />
              Token Spend by Agent (USD)
            </CardTitle>
            <Link href="/cost-optimizer">
              <Button variant="ghost" size="sm">
                Cost Analytics <ArrowUpRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {costChartData.length === 0 ? (
              <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                No token spend recorded yet.
              </p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={costChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val) => [`$${Number(val).toFixed(2)}`, "Spend"]}
                      contentStyle={{
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="cost" fill="#38bdf8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tables Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
              Fleet Health Scores
            </CardTitle>
            <Link href="/agents">
              <Button variant="ghost" size="sm">
                View Fleet <ArrowUpRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <Table className="rounded-t-none border-x-0 border-b-0">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Agent</TableHead>
                  <TableHead>Health</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {health.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={3} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No agents registered yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  health.map((h) => (
                    <TableRow key={h.agent_id}>
                      <TableCell className="font-medium text-[var(--text-primary)]">{h.agent_name}</TableCell>
                      <TableCell><HealthProgress score={h.health_score} /></TableCell>
                      <TableCell><Badge variant={statusBadgeVariant(h.status)}>{h.status}</Badge></TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-cyan-400" />
              Budget Utilization
            </CardTitle>
            <Link href="/cost-optimizer">
              <Button variant="ghost" size="sm">
                Optimize <ArrowUpRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <Table className="rounded-t-none border-x-0 border-b-0">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Agent</TableHead>
                  <TableHead>Usage</TableHead>
                  <TableHead>Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {costs.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={3} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No token spend recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  costs.map((c) => (
                    <TableRow key={c.agent_id}>
                      <TableCell className="font-medium text-[var(--text-primary)]">{c.agent_name}</TableCell>
                      <TableCell className="min-w-[160px]"><CostProgress pct={c.budget_usage_pct} /></TableCell>
                      <TableCell className="font-semibold tabular-nums">${c.total_cost_usd.toFixed(2)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Compliance Posture */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Framework Compliance Posture
          </CardTitle>
          <Link href="/regulatory">
            <Button variant="ghost" size="sm">
              Audit Matrix <ArrowUpRight className="h-3 w-3" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {compliance.length > 0 && (
            <p className="mb-3 text-[11px] text-[var(--text-muted)]">
              Scope: <code>{compliance[0].tenant_scope || "current-workspace"}</code> · Evidence items:{" "}
              {compliance[0].evidence_count ?? 0} ·{" "}
              {compliance[0].scoring_definition || "Calculated from live org telemetry."}
            </p>
          )}
          <div className="divide-y divide-[var(--border-subtle)]/40">
            {["soc2", "gdpr", "eu_ai_act", "hipaa"].map((regId) => {
              const fallbackLabels: Record<string, string> = {
                soc2: "SOC 2 Type II",
                gdpr: "GDPR",
                eu_ai_act: "EU AI Act 2025",
                hipaa: "HIPAA",
              };
              const item = compliance.find((c) => c.regulation_id === regId);
              const pct = item ? item.compliance_rate : 0;
              const evCount = item?.evidence_count ?? 0;
              return (
                <div key={regId} className="flex items-center gap-4 py-3">
                  <span className="min-w-[120px] text-[13px] font-semibold text-[var(--text-primary)]">
                    {item?.regulation_name || fallbackLabels[regId]}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-500/20">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="min-w-[130px] text-right text-xs font-bold tabular-nums text-emerald-400">
                    {item ? (evCount === 0 && pct === 0 ? "No evidence yet (0%)" : `${pct}%`) : "—"}
                  </span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
