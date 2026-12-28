"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api, DashboardStats, AgentHealth, AgentCost } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import {
  Bot,
  Activity,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  TrendingUp,
  ShieldCheck,
  ArrowUpRight,
  RefreshCw,
  Zap,
} from "lucide-react";

function HealthBar({ score }: { score: number }) {
  const cls =
    score >= 90
      ? "health-excellent"
      : score >= 70
      ? "health-good"
      : score >= 50
      ? "health-fair"
      : score >= 30
      ? "health-poor"
      : "health-critical";

  const color =
    score >= 70
      ? "var(--accent-green)"
      : score >= 50
      ? "var(--accent-yellow)"
      : "var(--accent-red)";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div className="health-bar-bg" style={{ width: 120 }}>
        <div className={`health-bar-fill ${cls}`} style={{ width: `${score}%` }} />
      </div>
      <span style={{ fontSize: 13, fontWeight: 700, color, fontVariantNumeric: "tabular-nums" }}>
        {score}
      </span>
    </div>
  );
}

function CostBar({ pct }: { pct: number }) {
  const color =
    pct > 100
      ? "var(--accent-red)"
      : pct > 75
      ? "var(--accent-yellow)"
      : "var(--accent-cyan)";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div className="cost-bar-bg" style={{ flex: 1 }}>
        <div
          className="cost-bar-fill"
          style={{ width: `${Math.min(pct, 100)}%`, background: color }}
        />
      </div>
      <span
        style={{
          fontSize: 12,
          fontWeight: 600,
          color,
          minWidth: 46,
          textAlign: "right",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {pct.toFixed(1)}%
      </span>
    </div>
  );
}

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

export default function DashboardPage() {
  const { canRegisterAgents } = usePermissions();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [health, setHealth] = useState<AgentHealth[]>([]);
  const [costs, setCosts] = useState<AgentCost[]>([]);
  const [compliance, setCompliance] = useState<ComplianceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOnboardingDismissed(localStorage.getItem("velyrion_onboarding_dismissed") === "1");
    }
  }, []);

  const loadData = () => {
    setRefreshing(true);
    Promise.all([
      api.getStats(),
      api.getHealth(),
      api.getCosts(),
      api.getRegulatoryAssessments().catch(() => []),
    ])
      .then(([s, h, c, reg]) => {
        setStats(s);
        setHealth(h);
        setCosts(c);
        setCompliance(reg);
      })
      .catch((err) => console.error("Error loading dashboard data:", err))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading || !stats) {
    return (
      <div>
        <div className="page-header">
          <h1>Governance Overview</h1>
          <p>Loading real-time fleet telemetry...</p>
        </div>
        <div className="stats-grid">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="stat-card" style={{ height: 110 }}>
              <div className="loading-shimmer" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div
        className="page-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 16,
        }}
      >
        <div>
          <h1>Governance Overview</h1>
          <p>Real-time security telemetry, policy enforcement, and spend analytics</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            onClick={loadData}
            disabled={refreshing}
            className="btn btn-secondary btn-sm"
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw
              style={{
                width: 13,
                height: 13,
                animation: refreshing ? "spin 1s linear infinite" : "none",
              }}
            />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
          <Link
            href="/connect"
            className="btn btn-primary btn-sm"
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <Bot style={{ width: 14, height: 14 }} />
            Connect Agent
          </Link>
        </div>
      </div>

      {/* Enterprise Security Perimeter Banner */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 18px",
          background: "rgba(16, 185, 129, 0.06)",
          border: "1px solid rgba(16, 185, 129, 0.2)",
          borderRadius: 8,
          marginBottom: 20,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <ShieldCheck style={{ width: 18, height: 18, color: "var(--accent-green)" }} />
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
            Runtime Perimeter:{" "}
            <span style={{ color: stats.total_agents > 0 ? "var(--accent-green)" : "var(--accent-cyan)" }}>
              {stats.total_agents > 0 ? "Guardrails Enforcing" : "Policy Rules Armed (No Agents Enrolled)"}
            </span>
          </span>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            · Pre-Execution Policy Engine Ready (&lt;&#160;15ms server eval target)
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Link
            href="/policies"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: 11, padding: "4px 10px" }}
          >
            Review Active Policies →
          </Link>
          <Link
            href="/regulatory"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: 11, padding: "4px 10px" }}
          >
            Compliance Pack →
          </Link>
        </div>
      </div>

      {/* Empty-Tenant Guided Onboarding */}
      {stats.total_agents === 0 && !onboardingDismissed && (
        <div
          className="card"
          style={{
            marginBottom: 20,
            padding: "18px 20px",
            borderColor: "rgba(56, 189, 248, 0.3)",
            background: "rgba(56, 189, 248, 0.04)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 12, flexWrap: "wrap" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                Workspace Onboarding Checklist (0 Agents Enrolled)
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
                Connect your first autonomous agent or test policies in the Sandbox to populate fleet telemetry.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setOnboardingDismissed(true);
                if (typeof window !== "undefined") localStorage.setItem("velyrion_onboarding_dismissed", "1");
              }}
            >
              Dismiss
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            {canRegisterAgents ? (
              <Link href="/settings" className="btn btn-secondary btn-sm" style={{ justifyContent: "space-between" }}>
                <span>1. Generate API Key / OIDC (Admin)</span>
                <span>→</span>
              </Link>
            ) : (
              <Link href="/policies" className="btn btn-secondary btn-sm" style={{ justifyContent: "space-between" }}>
                <span>1. Review Policies (Viewer OK · Keys: Admin)</span>
                <span>→</span>
              </Link>
            )}
            <Link href="/connect" className="btn btn-primary btn-sm" style={{ justifyContent: "space-between" }}>
              <span>{canRegisterAgents ? "2. Connect AWS / Azure / GCP Agent" : "2. Read Connector Guides (Viewer OK)"}</span>
              <span>→</span>
            </Link>
            {canRegisterAgents ? (
              <button
                type="button"
                className="btn btn-success btn-sm"
                disabled={seedingSample}
                onClick={async () => {
                  setSeedingSample(true);
                  setSampleError(null);
                  try {
                    await api.seedSampleFleet();
                    loadData();
                  } catch (e: unknown) {
                    setSampleError(e instanceof Error ? e.message : "Failed to load sample fleet");
                  } finally {
                    setSeedingSample(false);
                  }
                }}
                style={{ justifyContent: "space-between" }}
              >
                <span>{seedingSample ? "Loading Multi-Cloud Fleet..." : "3. Load Multi-Cloud Sample Fleet"}</span>
                <Zap size={14} />
              </button>
            ) : (
              <Link href="/docs" className="btn btn-secondary btn-sm" style={{ justifyContent: "space-between" }}>
                <span>3. Explore API Docs (Sandbox: Operator+)</span>
                <span>→</span>
              </Link>
            )}
          </div>
          {!canRegisterAgents && (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--text-muted)" }}>
              Your account has read-only <strong>Viewer</strong> access. Ask an Organization <strong>Admin</strong> or <strong>Operator</strong> to generate credentials, enroll an agent, or run Sandbox simulations.
            </div>
          )}
          {sampleError && (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--accent-red)" }}>{sampleError}</div>
          )}
        </div>
      )}

      {/* Core Telemetry Cards — balanced 3x2 grid */}
      <div className="dashboard-kpi-grid">
        <div className="stat-card blue">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Total Fleet</span>
            <Bot style={{ width: 15, height: 15, opacity: 0.6 }} />
          </div>
          <div className="stat-value">{stats.total_agents}</div>
          <div className="stat-subtitle">
            <span style={{ color: "var(--accent-green)", fontWeight: 600 }}>{stats.active_agents} active</span> ·{" "}
            {stats.locked_agents} quarantined
          </div>
        </div>

        <div className="stat-card green">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Total Events</span>
            <Activity style={{ width: 15, height: 15, opacity: 0.6 }} />
          </div>
          <div className="stat-value">{stats.total_events.toLocaleString()}</div>
          <div className="stat-subtitle">
            <span style={{ color: "var(--accent-cyan)", fontWeight: 600 }}>{stats.events_last_24h}</span> in last 24h
          </div>
        </div>

        <div className="stat-card red">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Policy Violations</span>
            <ShieldAlert style={{ width: 15, height: 15, color: "var(--accent-red)" }} />
          </div>
          <div className="stat-value">{stats.total_violations}</div>
          <div className="stat-subtitle">
            {stats.violations_by_severity?.CRITICAL || 0} critical ·{" "}
            {stats.violations_by_severity?.HIGH || 0} high
          </div>
        </div>

        <div className="stat-card yellow">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Anomalies</span>
            <AlertTriangle style={{ width: 15, height: 15, opacity: 0.6 }} />
          </div>
          <div className="stat-value">{stats.total_anomalies}</div>
          <div className="stat-subtitle">Statistical outliers detected</div>
        </div>

        <div className="stat-card purple">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Pending HITL</span>
            <CheckCircle2 style={{ width: 15, height: 15, opacity: 0.6 }} />
          </div>
          <div className="stat-value">{stats.pending_approvals}</div>
          <div className="stat-subtitle">Awaiting operator sign-off</div>
        </div>

        <div className="stat-card cyan">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="stat-label">Token Spend</span>
            <DollarSign style={{ width: 15, height: 15, opacity: 0.6 }} />
          </div>
          <div className="stat-value" style={{ fontVariantNumeric: "tabular-nums" }}>
            ${stats.total_cost_usd.toFixed(2)}
          </div>
          <div className="stat-subtitle">Cumulative model consumption</div>
        </div>
      </div>

      {/* Two Column Layout */}
      <div className="grid-2">
        {/* Agent Health */}
        <div className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 16,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Activity style={{ width: 16, height: 16, color: "var(--accent-cyan)" }} />
              <h3 className="section-title" style={{ margin: 0 }}>
                Fleet Health Scores
              </h3>
            </div>
            <Link
              href="/agents"
              className="btn btn-ghost btn-sm"
              style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}
            >
              View Fleet <ArrowUpRight style={{ width: 12, height: 12 }} />
            </Link>
          </div>

          <div className="data-table-wrapper" style={{ border: "none" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Agent Name</th>
                  <th>Health</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {health.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ textAlign: "center", padding: "24px 12px", color: "var(--text-muted)", fontSize: 12 }}>
                      No agents registered yet. Connect your first agent in <Link href="/connect" style={{ color: "var(--accent-cyan)" }}>Connect Agent</Link> to inspect health scores.
                    </td>
                  </tr>
                ) : (
                  health.map((h) => (
                    <tr key={h.agent_id}>
                      <td className="cell-primary">{h.agent_name}</td>
                      <td>
                        <HealthBar score={h.health_score} />
                      </td>
                      <td>
                        <span className={`badge badge-${h.status.toLowerCase()}`}>{h.status}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Token Costs */}
        <div className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 16,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <TrendingUp style={{ width: 16, height: 16, color: "var(--accent-yellow)" }} />
              <h3 className="section-title" style={{ margin: 0 }}>
                Token Budget Consumption
              </h3>
            </div>
            <Link
              href="/cost-optimizer"
              className="btn btn-ghost btn-sm"
              style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}
            >
              Cost Analytics <ArrowUpRight style={{ width: 12, height: 12 }} />
            </Link>
          </div>

          <div className="data-table-wrapper" style={{ border: "none" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Budget Allocated</th>
                  <th>Total Cost</th>
                </tr>
              </thead>
              <tbody>
                {costs.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ textAlign: "center", padding: "24px 12px", color: "var(--text-muted)", fontSize: 12 }}>
                      No token spend recorded yet. Budget utilization appears once governed events arrive.
                    </td>
                  </tr>
                ) : (
                  costs.map((c) => (
                    <tr key={c.agent_id}>
                      <td className="cell-primary">{c.agent_name}</td>
                      <td style={{ minWidth: 180 }}>
                        <CostBar pct={c.budget_usage_pct} />
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                        ${c.total_cost_usd.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Violations by Severity */}
      <div className="card" style={{ marginTop: 20, marginBottom: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldAlert style={{ width: 16, height: 16, color: "var(--accent-red)" }} />
            <h3 className="section-title" style={{ margin: 0 }}>
              Violations by Severity Tier
            </h3>
          </div>
          <Link
            href="/violations"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}
          >
            All Violations <ArrowUpRight style={{ width: 12, height: 12 }} />
          </Link>
        </div>

        <div className="severity-tier-grid">
          {Object.entries(stats.violations_by_severity || {}).map(([level, count]) => (
            <div
              key={level}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "14px 18px",
                background: "var(--bg-secondary)",
                borderRadius: 10,
                border: "1px solid var(--border-subtle)",
              }}
            >
              <span className={`badge badge-${level.toLowerCase()}`}>{level}</span>
              <span style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {count}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Compliance Posture — synced directly with Regulatory Autopilot */}
      <div className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck style={{ width: 16, height: 16, color: "var(--accent-green)" }} />
            <h3 className="section-title" style={{ margin: 0 }}>
              Framework Compliance Posture
            </h3>
          </div>
          <Link
            href="/regulatory"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}
          >
            Audit Matrix <ArrowUpRight style={{ width: 12, height: 12 }} />
          </Link>
        </div>

        {compliance.length > 0 && (
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 14 }}>
            Scope: <code>{compliance[0].tenant_scope || "current-workspace"}</code> · Evidence items: {compliance[0].evidence_count ?? 0} ·{" "}
            {compliance[0].scoring_definition || "Calculated from live org telemetry."}
          </div>
        )}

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
            <div key={regId} className="compliance-item">
              <span className="compliance-label">{item?.regulation_name || fallbackLabels[regId]}</span>
              <div className="compliance-bar-bg">
                <div className="compliance-bar-fill" style={{ width: `${pct}%` }} />
              </div>
              <span className="compliance-pct">
                {item ? (evCount === 0 && pct === 0 ? "No evidence yet (0%)" : `${pct}%`) : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
