"use client";
import React, { useEffect, useState, useRef } from "react";
import {
  FileText,
  ShieldAlert,
  AlertTriangle,
  Lock,
  CheckCircle2,
  Sparkles,
  Link2,
  ShieldCheck,
  Radio,
  RefreshCw,
} from "lucide-react";
import { api, getWsTicket, refreshSessionTokens } from "@/lib/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";
const WS_BASE = API_BASE.replace("https://", "wss://").replace("http://", "ws://") + "/ws/events";

interface LiveEvent {
  type: string;
  sequence?: number;
  timestamp: string;
  data: Record<string, string | number | boolean | undefined>;
}

interface ChainEntry {
  event_id: string;
  timestamp: string;
  agent_id: string;
  agent_name: string;
  task: string;
  risk_level: string;
  event_hash: string;
  previous_hash: string;
  hash_linked: boolean;
}

interface Prediction {
  agent_id: string;
  agent_name: string;
  department: string;
  risk_score: number;
  risk_level: string;
  prediction: string;
  recommended_action: string;
  factors: { factor: string; severity: string; detail: string; score_impact: number }[];
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "#ff3b5c",
  HIGH: "#ff6b35",
  MEDIUM: "#ffc107",
  LOW: "#00e5a0",
};

const EVENT_ICONS: Record<string, React.ComponentType<{ style?: React.CSSProperties }>> = {
  AUDIT_EVENT: FileText,
  VIOLATION: ShieldAlert,
  ANOMALY: AlertTriangle,
  AGENT_LOCKED: Lock,
  CONNECTED: CheckCircle2,
};

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("velyrion_access_token");
}

export default function LiveFeedPage() {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [wsState, setWsState] = useState<"CONNECTING" | "CONNECTED" | "STANDBY" | "AUTH_REQUIRED">("CONNECTING");
  const [reconnectTrigger, setReconnectTrigger] = useState(0);
  const [chain, setChain] = useState<ChainEntry[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [predictionsLoaded, setPredictionsLoaded] = useState(false);
  const [chainStatus, setChainStatus] = useState<{ chain_integrity: string; total_events: number; verified_events: number; merkle_root: string | null } | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Load predictions & chain on mount via shared auth-refreshing API client
  useEffect(() => {
    let active = true;
    api.getPredictions()
      .then((d) => { if (active) setPredictions(d); })
      .catch((err: unknown) => {
        if (active) setError((prev) => prev || (err instanceof Error ? err.message : "Failed to load predictions"));
      })
      .finally(() => { if (active) setPredictionsLoaded(true); });
    api.getAuditChain(15)
      .then((d) => { if (active) setChain(d); })
      .catch((err: unknown) => {
        if (active) setError((prev) => prev || (err instanceof Error ? err.message : "Failed to load audit chain"));
      });
    api.verifyAuditChain()
      .then((d) => { if (active) setChainStatus(d); })
      .catch(() => { /* surfaced by sibling requests if auth fails */ });
    return () => { active = false; };
  }, [reconnectTrigger]);

  // Seed initial events via HTTP snapshot + WebSocket live stream with bounded backoff
  useEffect(() => {
    if (typeof window === "undefined") return;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    let attempts = 0;

    // Seed initial recent audit events via REST (with automatic JWT refresh)
    api.getEvents(25)
      .then((recent) => {
        if (!alive || !Array.isArray(recent) || recent.length === 0) return;
        setError(null);
        setEvents((prev) => {
          if (prev.length > 0) return prev;
          return recent.map((ev) => ({
            type: "AUDIT_EVENT",
            timestamp: ev.timestamp,
            data: {
              event_id: ev.event_id,
              agent_id: ev.agent_id,
              agent_name: ev.agent_name,
              tool_used: ev.tool_used,
              task_description: ev.task_description,
              risk_level: ev.risk_level,
            },
          }));
        });
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : "Failed to load recent events");
      });

    async function connect() {
      if (!alive) return;
      if (attempts > 0) {
        const refreshed = await refreshSessionTokens();
        if (refreshed.status === "invalid") {
          setConnected(false);
          setWsState("AUTH_REQUIRED");
          return;
        }
      }
      const ticket = await getWsTicket();
      if (!ticket) {
        setConnected(false);
        setWsState("AUTH_REQUIRED");
        return;
      }
      setWsState("CONNECTING");
      try {
        const wsUrl = `${WS_BASE}?token=${encodeURIComponent(ticket)}`;
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        ws.onopen = () => {
          attempts = 0;
          setConnected(true);
          setWsState("CONNECTED");
          setError(null);
        };
        ws.onclose = () => {
          setConnected(false);
          if (!alive) return;
          attempts += 1;
          if (attempts >= 5) {
            setWsState("STANDBY");
            return;
          }
          const delay = Math.min(3000 * Math.pow(2, attempts - 1), 30000);
          reconnectTimer = setTimeout(connect, delay);
        };
        ws.onerror = () => { try { ws?.close(); } catch (_e) { /* */ } };
        ws.onmessage = (msg) => {
          try {
            const event = JSON.parse(msg.data) as LiveEvent;
            if (event.type === "PONG") return;
            setEvents((prev) => [...prev.slice(-200), event]);
          } catch (_e) { /* ignore */ }
        };
      } catch (_e) {
        setConnected(false);
        setWsState("STANDBY");
      }
    }
    connect();
    const pingInterval = setInterval(() => {
      try { if (ws?.readyState === WebSocket.OPEN) ws.send("ping"); } catch (_e) { /* */ }
    }, 30000);
    return () => {
      alive = false;
      clearInterval(pingInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { ws?.close(); } catch (_e) { /* */ }
    };
  }, [reconnectTrigger]);

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

  const riskColor = (level: string) => SEVERITY_COLORS[level] || "#8b95a5";

  return (
    <div>
      <div className="page-header">
        <h1>Live Feed</h1>
        <p>Real-time WebSocket stream — events, violations, and anomalies as they happen</p>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            padding: "12px 16px",
            marginBottom: 16,
            borderRadius: 10,
            background: "rgba(255, 59, 92, 0.1)",
            border: "1px solid rgba(255, 59, 92, 0.35)",
            color: "var(--text-primary)",
            fontSize: 13,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle style={{ width: 16, height: 16, color: "var(--accent-red)", flexShrink: 0 }} />
            <span>Unable to refresh live telemetry: {error}</span>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => { setError(null); setReconnectTrigger((n) => n + 1); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw style={{ width: 13, height: 13 }} /> Retry
          </button>
        </div>
      )}

      {/* Connection Status + Controls */}
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <div className="stat-card" style={{ flex: "1 1 240px", padding: "14px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className={`pulse-dot ${connected ? "pulse-green" : "pulse-red"}`} />
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                {wsState === "CONNECTED"
                  ? "CONNECTED"
                  : wsState === "CONNECTING"
                  ? "CONNECTING STREAM..."
                  : wsState === "AUTH_REQUIRED"
                  ? "SIGN IN REQUIRED"
                  : "HTTP SNAPSHOT MODE"}
              </span>
            </div>
            {wsState === "STANDBY" && (
              <button className="btn btn-secondary btn-sm" onClick={() => setReconnectTrigger((n) => n + 1)}>
                Reconnect Stream
              </button>
            )}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
            {wsState === "STANDBY"
              ? `Live socket unavailable — showing ${events.length} REST snapshot event(s)`
              : `WebSocket · ${events.length} events received`}
          </div>
        </div>
        <button
          className={`btn ${autoScroll ? "btn-primary" : "btn-ghost"} btn-sm`}
          onClick={() => setAutoScroll(!autoScroll)}
          style={{ alignSelf: "center" }}
        >
          {autoScroll ? "⬇ Auto-Scroll ON" : "⬇ Auto-Scroll OFF"}
        </button>
      </div>

      <div className="grid-2">
        {/* Live Event Stream */}
        <div className="card" style={{ minHeight: 500 }}>
          <h3 className="section-title">Real-Time Event Stream</h3>
          <div
            ref={feedRef}
            style={{
              maxHeight: 450,
              overflowY: "auto",
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            {events.length === 0 ? (
              <div style={{ color: "var(--text-muted)", textAlign: "center", padding: 40 }}>
                <div style={{ marginBottom: 10, display: "flex", justifyContent: "center" }}>
                  <Radio style={{ width: 28, height: 28, opacity: 0.5 }} />
                </div>
                <div>Waiting for events...</div>
                <div style={{ fontSize: 11, marginTop: 6 }}>Run the live agent simulator to see real-time events</div>
              </div>
            ) : (
              events.map((e, i) => {
                const rl = String(e.data?.risk_level || e.data?.severity || "LOW");
                return (
                  <div
                    key={i}
                    style={{
                      padding: "6px 10px",
                      borderLeft: `3px solid ${riskColor(rl)}`,
                      marginBottom: 4,
                      background: e.type === "VIOLATION" || e.type === "AGENT_LOCKED"
                        ? "rgba(255,59,92,0.06)"
                        : "var(--bg-secondary)",
                      borderRadius: "0 6px 6px 0",
                      animation: "fadeIn 0.3s ease",
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      {(() => {
                        const IconComp = EVENT_ICONS[e.type] || FileText;
                        return (
                          <span style={{ display: "inline-flex", alignItems: "center", color: "var(--text-muted)" }}>
                            <IconComp style={{ width: 13, height: 13 }} />
                          </span>
                        );
                      })()}
                      <span style={{ color: "var(--text-muted)", fontSize: 10 }}>
                        {new Date(e.timestamp).toLocaleTimeString()}
                      </span>
                      <span className={`badge badge-${rl.toLowerCase()}`} style={{ fontSize: 9, padding: "1px 6px" }}>
                        {e.type}
                      </span>
                      <span style={{ fontWeight: 600, color: "var(--accent-cyan)" }}>
                        {String(e.data?.agent_name || e.data?.agent_id || "")}
                      </span>
                    </div>
                    <div style={{ color: "var(--text-secondary)", marginLeft: 21, fontSize: 11 }}>
                      {String(e.data?.task_description || e.data?.description || e.data?.violation_type || "")}
                      {e.data?.event_hash && (
                        <span style={{ color: "var(--text-muted)", marginLeft: 8, display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Link2 style={{ width: 11, height: 11 }} /> {String(e.data.event_hash)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Predictions + Chain */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* AI Risk Predictions */}
          <div className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
              <Sparkles style={{ width: 16, height: 16, color: "var(--accent-purple)" }} />
              <h3 className="section-title" style={{ margin: 0 }}>AI Risk Predictive Modeling</h3>
            </div>
            {predictions.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13, padding: 20, textAlign: "center" }}>
                {predictionsLoaded
                  ? "No evidence yet — register agents and send events to compute risk forecasts."
                  : "Loading predictions..."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {predictions.slice(0, 6).map((p) => (
                  <div key={p.agent_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "var(--bg-secondary)", borderRadius: 8, borderLeft: `3px solid ${riskColor(p.risk_level)}` }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{p.agent_name}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{p.prediction}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 800, fontSize: 20, color: riskColor(p.risk_level) }}>{p.risk_score}</div>
                      <span className={`badge badge-${p.risk_level.toLowerCase()}`} style={{ fontSize: 9 }}>{p.risk_level}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cryptographic Audit Chain */}
          <div className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
              <ShieldCheck style={{ width: 16, height: 16, color: "var(--accent-green)" }} />
              <h3 className="section-title" style={{ margin: 0 }}>Cryptographic Audit Chain</h3>
            </div>
            {chainStatus && (
              <div style={{ display: "flex", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
                {(() => {
                  const hasEvents = chainStatus.total_events > 0;
                  const isVerified = hasEvents && chainStatus.chain_integrity === "VERIFIED";
                  const label = !hasEvents || chainStatus.chain_integrity === "NO_EVIDENCE" ? "NO EVIDENCE YET" : chainStatus.chain_integrity;
                  const bg = !hasEvents ? "rgba(6,182,212,0.1)" : isVerified ? "rgba(0,229,160,0.1)" : "rgba(255,59,92,0.1)";
                  const color = !hasEvents ? "var(--accent-cyan)" : isVerified ? "var(--accent-green)" : "var(--accent-red)";
                  return (
                    <div style={{ padding: "6px 14px", background: bg, borderRadius: 8, fontSize: 12, fontWeight: 700, color, display: "flex", alignItems: "center", gap: 6 }}>
                      {isVerified ? <CheckCircle2 style={{ width: 13, height: 13 }} /> : <AlertTriangle style={{ width: 13, height: 13 }} />} {label}
                    </div>
                  );
                })()}
                <div style={{ padding: "6px 14px", background: "var(--bg-secondary)", borderRadius: 8, fontSize: 11 }}>
                  {chainStatus.total_events} {chainStatus.total_events === 1 ? "event" : "events"}
                </div>
                {chainStatus.merkle_root && (
                  <div style={{ padding: "6px 14px", background: "var(--bg-secondary)", borderRadius: 8, fontSize: 10, fontFamily: "monospace" }}>
                    Root: {chainStatus.merkle_root.slice(0, 16)}...
                  </div>
                )}
              </div>
            )}
            <div style={{ fontSize: 11, fontFamily: "'JetBrains Mono', monospace" }}>
              {chain.slice(0, 8).map((c) => (
                <div key={c.event_id} style={{ display: "flex", gap: 8, padding: "4px 0", borderBottom: "1px solid var(--border-subtle)", alignItems: "center" }}>
                  <span style={{ color: c.hash_linked ? "var(--accent-green)" : "var(--accent-yellow)", display: "inline-flex", alignItems: "center" }}>
                    {c.hash_linked
                      ? <CheckCircle2 style={{ width: 12, height: 12 }} />
                      : <AlertTriangle style={{ width: 12, height: 12 }} />}
                  </span>
                  <span style={{ color: "var(--accent-purple)", minWidth: 110 }}>{c.event_hash}</span>
                  <span style={{ color: "var(--text-muted)" }}>←</span>
                  <span style={{ color: "var(--text-muted)", minWidth: 110 }}>{c.previous_hash}</span>
                  <span style={{ color: "var(--text-secondary)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.agent_name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
