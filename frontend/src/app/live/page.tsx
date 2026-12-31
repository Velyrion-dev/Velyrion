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
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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

const EVENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  AUDIT_EVENT: FileText,
  VIOLATION: ShieldAlert,
  ANOMALY: AlertTriangle,
  AGENT_LOCKED: Lock,
  CONNECTED: CheckCircle2,
};

function borderForLevel(level: string) {
  switch (level.toUpperCase()) {
    case "CRITICAL":
      return "border-l-red-500";
    case "HIGH":
      return "border-l-orange-500";
    case "MEDIUM":
      return "border-l-amber-500";
    case "LOW":
      return "border-l-emerald-500";
    default:
      return "border-l-slate-500";
  }
}

function textForLevel(level: string) {
  switch (level.toUpperCase()) {
    case "CRITICAL":
      return "text-red-400";
    case "HIGH":
      return "text-orange-400";
    case "MEDIUM":
      return "text-amber-400";
    case "LOW":
      return "text-emerald-400";
    default:
      return "text-slate-400";
  }
}

export default function LiveFeedPage() {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [wsState, setWsState] = useState<"CONNECTING" | "CONNECTED" | "STANDBY" | "AUTH_REQUIRED">("CONNECTING");
  const [reconnectTrigger, setReconnectTrigger] = useState(0);
  const [chain, setChain] = useState<ChainEntry[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [predictionsLoaded, setPredictionsLoaded] = useState(false);
  const [chainStatus, setChainStatus] = useState<{
    chain_integrity: string;
    total_events: number;
    verified_events: number;
    merkle_root: string | null;
  } | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPredictions()
      .then((d) => {
        if (active) setPredictions(d);
      })
      .catch((err: unknown) => {
        if (active) setError((prev) => prev || (err instanceof Error ? err.message : "Failed to load predictions"));
      })
      .finally(() => {
        if (active) setPredictionsLoaded(true);
      });
    api
      .getAuditChain(15)
      .then((d) => {
        if (active) setChain(d);
      })
      .catch((err: unknown) => {
        if (active) setError((prev) => prev || (err instanceof Error ? err.message : "Failed to load audit chain"));
      });
    api
      .verifyAuditChain()
      .then((d) => {
        if (active) setChainStatus(d);
      })
      .catch(() => {
        /* surfaced by sibling requests if auth fails */
      });
    return () => {
      active = false;
    };
  }, [reconnectTrigger]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    let attempts = 0;

    api
      .getEvents(25)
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
        ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(ticket)}`);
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
        ws.onerror = () => {
          try {
            ws?.close();
          } catch {
            /* ignore */
          }
        };
        ws.onmessage = (msg) => {
          try {
            const event = JSON.parse(msg.data) as LiveEvent;
            if (event.type === "PONG") return;
            setEvents((prev) => [...prev.slice(-200), event]);
          } catch {
            /* ignore */
          }
        };
      } catch {
        setConnected(false);
        setWsState("STANDBY");
      }
    }
    connect();
    const pingInterval = setInterval(() => {
      try {
        if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
      } catch {
        /* ignore */
      }
    }, 30000);
    return () => {
      alive = false;
      clearInterval(pingInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [reconnectTrigger]);

  useEffect(() => {
    if (autoScroll && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live Feed"
        description="Real-time WebSocket stream — events, violations, and anomalies as they happen"
      />

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-[13px]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <span>Unable to refresh live telemetry: {error}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setError(null);
              setReconnectTrigger((n) => n + 1);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      )}

      {/* Connection Status + Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <Card className="min-w-[240px] flex-1">
          <CardContent className="px-5 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={cn("pulse-dot", connected ? "pulse-green" : "pulse-red")} />
                <span className="text-[13px] font-bold">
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
                <Button variant="secondary" size="sm" onClick={() => setReconnectTrigger((n) => n + 1)}>
                  Reconnect Stream
                </Button>
              )}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {wsState === "STANDBY"
                ? `Live socket unavailable — showing ${events.length} REST snapshot event(s)`
                : `WebSocket · ${events.length} events received`}
            </div>
          </CardContent>
        </Card>
        <Button
          variant={autoScroll ? "default" : "outline"}
          size="sm"
          onClick={() => setAutoScroll(!autoScroll)}
        >
          {autoScroll ? "⬇ Auto-Scroll ON" : "⬇ Auto-Scroll OFF"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Live Event Stream */}
        <Card className="min-h-[500px]">
          <CardHeader>
            <CardTitle>Real-Time Event Stream</CardTitle>
          </CardHeader>
          <CardContent>
            <div ref={feedRef} className="max-h-[450px] space-y-1 overflow-y-auto font-mono text-xs leading-relaxed">
              {events.length === 0 ? (
                <div className="py-10 text-center text-[var(--text-muted)]">
                  <Radio className="mx-auto mb-2.5 h-7 w-7 opacity-50" />
                  <div>Waiting for events...</div>
                  <div className="mt-1.5 text-[11px]">Run the live agent simulator to see real-time events</div>
                </div>
              ) : (
                events.map((e, i) => {
                  const rl = String(e.data?.risk_level || e.data?.severity || "LOW");
                  const IconComp = EVENT_ICONS[e.type] || FileText;
                  return (
                    <div
                      key={i}
                      className={cn(
                        "rounded-r-md border-l-[3px] px-2.5 py-1.5",
                        borderForLevel(rl),
                        e.type === "VIOLATION" || e.type === "AGENT_LOCKED"
                          ? "bg-red-500/[0.06]"
                          : "bg-[var(--bg-secondary)]"
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <IconComp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {new Date(e.timestamp).toLocaleTimeString()}
                        </span>
                        <Badge variant={statusBadgeVariant(rl)} className="px-1.5 py-0 text-[9px]">
                          {e.type}
                        </Badge>
                        <span className="font-semibold text-cyan-400">
                          {String(e.data?.agent_name || e.data?.agent_id || "")}
                        </span>
                      </div>
                      <div className="ml-5 text-[11px] text-[var(--text-secondary)]">
                        {String(e.data?.task_description || e.data?.description || e.data?.violation_type || "")}
                        {e.data?.event_hash && (
                          <span className="ml-2 inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <Link2 className="h-2.5 w-2.5" /> {String(e.data.event_hash)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        {/* Right Column: Predictions + Chain */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-400" />
              <CardTitle>AI Risk Predictive Modeling</CardTitle>
            </CardHeader>
            <CardContent>
              {predictions.length === 0 ? (
                <div className="py-5 text-center text-[13px] text-[var(--text-muted)]">
                  {predictionsLoaded
                    ? "No evidence yet — register agents and send events to compute risk forecasts."
                    : "Loading predictions..."}
                </div>
              ) : (
                <div className="space-y-2">
                  {predictions.slice(0, 6).map((p) => (
                    <div
                      key={p.agent_id}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg border-l-[3px] bg-[var(--bg-secondary)] px-3 py-2.5",
                        borderForLevel(p.risk_level)
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold">{p.agent_name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{p.prediction}</div>
                      </div>
                      <div className="text-right">
                        <div className={cn("text-xl font-extrabold tabular-nums", textForLevel(p.risk_level))}>
                          {p.risk_score}
                        </div>
                        <Badge variant={statusBadgeVariant(p.risk_level)} className="text-[9px]">
                          {p.risk_level}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <CardTitle>Cryptographic Audit Chain</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {chainStatus && (
                <div className="flex flex-wrap gap-2.5">
                  {(() => {
                    const hasEvents = chainStatus.total_events > 0;
                    const isVerified = hasEvents && chainStatus.chain_integrity === "VERIFIED";
                    const label =
                      !hasEvents || chainStatus.chain_integrity === "NO_EVIDENCE"
                        ? "NO EVIDENCE YET"
                        : chainStatus.chain_integrity;
                    return (
                      <Badge variant={!hasEvents ? "cyan" : isVerified ? "success" : "destructive"} className="px-3 py-1">
                        {isVerified ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {label}
                      </Badge>
                    );
                  })()}
                  <span className="rounded-md bg-[var(--bg-secondary)] px-3 py-1 text-[11px]">
                    {chainStatus.total_events} {chainStatus.total_events === 1 ? "event" : "events"}
                  </span>
                  {chainStatus.merkle_root && (
                    <span className="rounded-md bg-[var(--bg-secondary)] px-3 py-1 font-mono text-[10px]">
                      Root: {chainStatus.merkle_root.slice(0, 16)}...
                    </span>
                  )}
                </div>
              )}
              <div className="divide-y divide-[var(--border-subtle)] font-mono text-[11px]">
                {chain.slice(0, 8).map((c) => (
                  <div key={c.event_id} className="flex items-center gap-2 py-1.5">
                    {c.hash_linked ? (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                    )}
                    <span className="min-w-[100px] truncate text-violet-400">{c.event_hash}</span>
                    <span className="text-[var(--text-muted)]">←</span>
                    <span className="min-w-[100px] truncate text-[var(--text-muted)]">{c.previous_hash}</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{c.agent_name}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
