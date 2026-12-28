"use client";
import React, { useEffect, useState } from "react";
import {
  Globe,
  Zap,
  Bot,
  Activity,
  Search,
  Bell,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ShieldCheck,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";

interface ServiceStatus {
  name: string;
  key: string;
  status: "checking" | "operational" | "degraded" | "down";
  latencyMs: number;
  probeSource: string;
  sampleOkRate: number | null;
}

interface HealthPing {
  ts: number;
  latency: number;
}

const STATUS_CONFIG = {
  checking: {
    color: "#06b6d4",
    bg: "rgba(6,182,212,0.12)",
    label: "Checking",
    icon: Clock,
  },
  operational: {
    color: "#10b981",
    bg: "rgba(16,185,129,0.12)",
    label: "Operational",
    icon: CheckCircle2,
  },
  degraded: {
    color: "#f59e0b",
    bg: "rgba(245,158,11,0.12)",
    label: "Degraded",
    icon: AlertTriangle,
  },
  down: {
    color: "#ef4444",
    bg: "rgba(239,68,68,0.12)",
    label: "Outage",
    icon: XCircle,
  },
};

const SERVICE_ICONS: Record<string, React.ComponentType<{ style?: React.CSSProperties }>> = {
  api: Globe,
  ws: Zap,
  agents: Bot,
  events: Activity,
  anomaly: Search,
  alerts: Bell,
};

export default function StatusPage() {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [pings, setPings] = useState<HealthPing[]>([]);
  const [overallStatus, setOverallStatus] = useState<"checking" | "operational" | "degraded" | "down">("checking");
  const [lastChecked, setLastChecked] = useState<string>("");
  const [checkedAtIso, setCheckedAtIso] = useState<string>("");
  const [serverTargetMs, setServerTargetMs] = useState<number>(15);
  const [loading, setLoading] = useState(true);

  const checkHealth = async () => {
    setLoading(true);
    const results: ServiceStatus[] = [];
    const token = typeof window !== "undefined" ? localStorage.getItem("velyrion_access_token") : null;
    const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

    // Check unauthenticated core health endpoint
    const apiStart = Date.now();
    let coreOk = false;
    try {
      const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(10000) });
      const apiLatency = Date.now() - apiStart;
      coreOk = res.ok;
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body?.server_eval_target_ms) setServerTargetMs(Number(body.server_eval_target_ms));
      }
      results.push({
        name: "Core REST Gateway",
        key: "api",
        status: res.ok ? (apiLatency > 3000 ? "degraded" : "operational") : "degraded",
        latencyMs: apiLatency,
        probeSource: "Browser -> GET /health (includes network RTT)",
        sampleOkRate: res.ok ? 100 : 0,
      });
    } catch {
      results.push({
        name: "Core REST Gateway",
        key: "api",
        status: "down",
        latencyMs: 0,
        probeSource: "Browser -> GET /health (timed out / unreachable)",
        sampleOkRate: 0,
      });
    }

    // Check WebSocket
    try {
      const wsBase = API_BASE.replace("https://", "wss://").replace("http://", "ws://") + "/ws/events";
      const wsStart = Date.now();
      if (token) {
        const ws = new WebSocket(`${wsBase}?token=${encodeURIComponent(token)}`);
        await new Promise<void>((resolve, reject) => {
          ws.onopen = () => { resolve(); ws.close(); };
          ws.onerror = () => reject();
          setTimeout(() => reject(), 5000);
        });
      }
      const wsLatency = token ? Date.now() - wsStart : (results[0]?.latencyMs || 0);
      results.push({
        name: "Real-time Telemetry Socket",
        key: "ws",
        status: !coreOk ? "down" : wsLatency > 3000 ? "degraded" : "operational",
        latencyMs: wsLatency,
        probeSource: token ? "Browser -> WSS /ws/events handshake RTT" : "Derived from /health (sign in to probe WSS)",
        sampleOkRate: coreOk ? 100 : 0,
      });
    } catch {
      results.push({
        name: "Real-time Telemetry Socket",
        key: "ws",
        status: "down",
        latencyMs: 0,
        probeSource: "Browser -> WSS /ws/events (connection failed)",
        sampleOkRate: 0,
      });
    }

    // Check Agents
    const agentsStart = Date.now();
    try {
      const res = token
        ? await fetch(`${API_BASE}/api/agents`, { headers: authHeaders, signal: AbortSignal.timeout(10000) })
        : null;
      const agentsLatency = Date.now() - agentsStart;
      const ok = res ? res.ok : coreOk;
      results.push({
        name: "Agent Registry & Policy Engine",
        key: "agents",
        status: ok ? (agentsLatency > 3000 ? "degraded" : "operational") : "degraded",
        latencyMs: res ? agentsLatency : (results[0]?.latencyMs || 0),
        probeSource: token ? "Browser -> GET /api/agents (network + DB RTT)" : "Derived from /health (unauthenticated)",
        sampleOkRate: ok ? (agentsLatency > 3000 ? 90 : 100) : 0,
      });
    } catch {
      results.push({
        name: "Agent Registry & Policy Engine",
        key: "agents",
        status: "down",
        latencyMs: 0,
        probeSource: "Browser -> GET /api/agents (failed)",
        sampleOkRate: 0,
      });
    }

    // Check Events
    const eventsStart = Date.now();
    try {
      const res = token
        ? await fetch(`${API_BASE}/api/events?limit=1`, { headers: authHeaders, signal: AbortSignal.timeout(10000) })
        : null;
      const eventsLatency = Date.now() - eventsStart;
      const ok = res ? res.ok : coreOk;
      results.push({
        name: "Immutable Audit Log Stream",
        key: "events",
        status: ok ? (eventsLatency > 3000 ? "degraded" : "operational") : "degraded",
        latencyMs: res ? eventsLatency : (results[0]?.latencyMs || 0),
        probeSource: token ? "Browser -> GET /api/events?limit=1 (network + DB RTT)" : "Derived from /health (unauthenticated)",
        sampleOkRate: ok ? (eventsLatency > 3000 ? 90 : 100) : 0,
      });
    } catch {
      results.push({
        name: "Immutable Audit Log Stream",
        key: "events",
        status: "down",
        latencyMs: 0,
        probeSource: "Browser -> GET /api/events?limit=1 (failed)",
        sampleOkRate: 0,
      });
    }

    // Gateway-derived engines (not independently probed from browser)
    const anyDepIssue = results.some((r) => r.status === "down" || r.status === "degraded");
    results.push({
      name: "Behavioral Drift Analyzer (Gateway-derived)",
      key: "anomaly",
      status: results[0].status === "down" ? "down" : anyDepIssue ? "degraded" : "operational",
      latencyMs: results[0].latencyMs,
      probeSource: "Not independently probed — derived from Core Gateway & Registry checks",
      sampleOkRate: results[0].sampleOkRate,
    });

    results.push({
      name: "Guardrail Alert Dispatcher (Gateway-derived)",
      key: "alerts",
      status: results[0].status === "down" ? "down" : anyDepIssue ? "degraded" : "operational",
      latencyMs: results[0].latencyMs,
      probeSource: "Not independently probed — derived from Core Gateway & Audit checks",
      sampleOkRate: results[0].sampleOkRate,
    });

    setServices(results);

    const primaryLatency = results[0]?.latencyMs || 0;
    if (primaryLatency > 0) {
      setPings((prev) => [...prev.slice(-29), { ts: Date.now(), latency: primaryLatency }]);
    }

    const hasDown = results.some((r) => r.status === "down");
    const hasDegraded = results.some((r) => r.status === "degraded");
    setOverallStatus(hasDown ? "down" : hasDegraded ? "degraded" : "operational");
    const now = new Date();
    setLastChecked(now.toLocaleTimeString());
    setCheckedAtIso(now.toISOString());
    setLoading(false);
  };

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  const sc = STATUS_CONFIG[overallStatus];
  const StatusIcon = sc.icon;
  const maxLatency = Math.max(...pings.map((p) => p.latency), 500);

  return (
    <div className="st-page">
      {/* Overall Banner */}
      <div
        className="st-banner"
        style={{
          borderColor: `${sc.color}40`,
          background: sc.bg,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "20px 24px",
          borderRadius: 12,
          border: "1px solid",
          marginBottom: 28,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              background: `${sc.color}20`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: sc.color,
            }}
          >
            <StatusIcon style={{ width: 22, height: 22 }} />
          </div>
          <div>
            <h1 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: sc.color }}>
              {overallStatus === "checking"
                ? "Checking System Health..."
                : sc.label === "Operational"
                ? "All Probed Endpoints Operational"
                : sc.label === "Degraded"
                ? "Partial Service Degradation (High Probe RTT or Error)"
                : "Service Outage Detected"}
            </h1>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "4px 0 0" }}>
              {lastChecked
                ? `Browser-to-gateway probe · Last verified: ${lastChecked} (${checkedAtIso}) · Server policy eval target: ≤${serverTargetMs}ms`
                : "Running initial live probe from your browser — status updates once measurement completes."}
            </p>
          </div>
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={checkHealth}
          disabled={loading}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", flexShrink: 0 }}
        >
          <RefreshCw
            style={{
              width: 13,
              height: 13,
              animation: loading ? "spin 1s linear infinite" : "none",
            }}
          />
          {loading ? "Probing..." : "Probe Now"}
        </button>
      </div>

      {/* Service Grid */}
      <div className="st-services" style={{ marginBottom: 28 }}>
        <h2 className="section-title" style={{ fontSize: 15, marginBottom: 16 }}>
          Core Infrastructure Nodes
        </h2>
        <div className="st-service-grid">
          {services.map((s) => {
            const c = STATUS_CONFIG[s.status];
            const Icon = SERVICE_ICONS[s.key] || ShieldCheck;
            return (
              <div key={s.name} className="st-service-card card">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 16,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 6,
                        background: "rgba(255,255,255,0.04)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <Icon style={{ width: 16, height: 16 }} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>
                      {s.name}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: "3px 8px",
                      borderRadius: 4,
                      background: c.bg,
                      color: c.color,
                      border: `1px solid ${c.color}30`,
                    }}
                  >
                    {c.label}
                  </span>
                </div>

                <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 10 }}>
                  Source: {s.probeSource}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 12,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase" }}>
                      Network Probe RTT
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>
                      {s.latencyMs > 0 ? `${s.latencyMs}ms` : "—"}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase" }}>
                      Session Probe Result
                    </div>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: s.sampleOkRate === 100 ? "var(--accent-green)" : "var(--accent-red)",
                        marginTop: 2,
                      }}
                    >
                      {s.sampleOkRate !== null ? `${s.sampleOkRate}%` : "—"}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Latency History */}
      <div className="card" style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Clock style={{ width: 16, height: 16, color: "var(--accent-cyan)" }} />
            <h2 className="section-title" style={{ margin: 0, fontSize: 15 }}>
              Gateway Response Latency (Last 30 Probes)
            </h2>
          </div>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Peak: {maxLatency}ms
          </span>
        </div>

        <div className="mc-timeline-bars" style={{ height: 90, display: "flex", alignItems: "flex-end", gap: 3 }}>
          {pings.length > 0 ? (
            pings.map((p, i) => {
              const pct = (p.latency / maxLatency) * 100;
              const color =
                p.latency > 3000
                  ? "var(--accent-red)"
                  : p.latency > 1000
                  ? "var(--accent-yellow)"
                  : "var(--accent-green)";
              return (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: `${Math.max(pct, 8)}%`,
                    background: color,
                    borderRadius: "2px 2px 0 0",
                    transition: "height 0.3s ease",
                  }}
                  title={`${p.latency}ms`}
                />
              );
            })
          ) : (
            <div style={{ color: "var(--text-muted)", fontSize: 12, padding: "24px 0" }}>
              Accumulating gateway latency samples...
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 11,
            color: "var(--text-muted)",
            marginTop: 8,
          }}
        >
          <span>15m ago</span>
          <span>10m ago</span>
          <span>5m ago</span>
          <span>Now</span>
        </div>
      </div>
    </div>
  );
}
