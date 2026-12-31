"use client";
import { useEffect, useState } from "react";
import { api, type Agent, type AuditEvent } from "@/lib/api";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Coins, History } from "lucide-react";

interface ReplayData {
  session: {
    agent_id: string;
    agent_name: string;
    total_events: number;
    total_tokens: number;
    total_cost_usd: number;
    avg_confidence: number;
    risk_breakdown: Record<string, number>;
    first_event: string;
    last_event: string;
  };
  timeline: AuditEvent[];
  violations: {
    violation_id: number;
    type: string;
    description: string;
    severity: string;
    action_taken: string;
    resolved?: boolean;
    created_at: string;
  }[];
  anomalies: {
    anomaly_id: number;
    type: string;
    description: string;
    risk_level: string;
    detected_at: string;
  }[];
  empty_reason?: string | null;
}

function formatTS(ts: string) {
  const d = new Date(ts);
  return `${d.toLocaleString("en-US", { month: "short" })} ${d.getDate()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

export default function ReplayPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selectedAgent, setSelectedAgent] = useState("");
  const [replay, setReplay] = useState<ReplayData | null>(null);
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [playingIdx, setPlayingIdx] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    api
      .getAgents()
      .then((list) => {
        setAgents(list);
        setAgentsError(null);
      })
      .catch((err) => setAgentsError(err instanceof Error ? err.message : "Failed to load agents"));
  }, []);

  const loadReplay = async (agentId: string) => {
    setSelectedAgent(agentId);
    setError(null);
    setReplay(null);
    setPlayingIdx(-1);
    setIsPlaying(false);
    if (!agentId) return;
    setLoading(true);
    try {
      setReplay(await api.getAgentReplay(agentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load forensic replay for this agent.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isPlaying || !replay) return;
    if (playingIdx >= replay.timeline.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => setPlayingIdx((i) => i + 1), 800);
    return () => clearTimeout(timer);
  }, [isPlaying, playingIdx, replay]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agent Replay & Forensics"
        description="Step-by-step investigation of any agent's complete action history"
      />

      <div className="flex flex-wrap items-center gap-3">
        <Select
          className="w-full max-w-sm"
          value={selectedAgent}
          onChange={(e) => loadReplay(e.target.value)}
          aria-label="Select agent to replay"
        >
          <option value="">Select an agent to replay...</option>
          {agents.map((a) => (
            <option key={a.agent_id} value={a.agent_id}>
              {a.agent_name} ({a.agent_id}) — {a.status}
            </option>
          ))}
        </Select>
        {replay && replay.timeline.length > 0 && !isPlaying && (
          <Button
            variant="success"
            size="sm"
            onClick={() => {
              setPlayingIdx(0);
              setIsPlaying(true);
            }}
          >
            Play Replay
          </Button>
        )}
        {isPlaying && (
          <Button variant="outline" size="sm" onClick={() => setIsPlaying(false)}>
            Pause
          </Button>
        )}
        {replay && (
          <span className="timestamp">
            {replay.timeline.length} events · {replay.violations.length} violations
          </span>
        )}
        {selectedAgent && !loading && error && (
          <Button variant="secondary" size="sm" onClick={() => loadReplay(selectedAgent)}>
            Retry
          </Button>
        )}
      </div>

      {agentsError && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-[13px] text-red-400">
          Could not load agent list: {agentsError}
        </div>
      )}

      {error && (
        <Card className="border-red-500/35 bg-red-500/[0.08]">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="text-[13px] font-bold text-red-400">Replay unavailable</div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{error}</div>
            </div>
            {selectedAgent && (
              <Button variant="secondary" size="sm" onClick={() => loadReplay(selectedAgent)}>
                Retry
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {loading && (
        <div className="py-14 text-center text-sm text-[var(--text-muted)]">Loading forensic data...</div>
      )}

      {replay && replay.timeline.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-[var(--text-muted)]">
            <h3 className="mb-1.5 text-base font-semibold text-[var(--text-primary)]">
              No replayable events for {replay.session.agent_name}
            </h3>
            <p className="text-xs">
              {replay.empty_reason || "No audit events have been recorded for this agent yet."}
            </p>
          </CardContent>
        </Card>
      )}

      {replay && replay.timeline.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard accent="blue" label="Total Events" value={replay.session.total_events} />
            <StatCard
              accent="cyan"
              label="Total Tokens"
              value={replay.session.total_tokens.toLocaleString()}
            />
            <StatCard
              accent="green"
              label="Avg Confidence"
              value={`${(replay.session.avg_confidence * 100).toFixed(0)}%`}
            />
            <StatCard
              accent="yellow"
              label="Total Cost"
              value={`$${replay.session.total_cost_usd.toFixed(2)}`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Risk Distribution</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-5">
              {Object.entries(replay.session.risk_breakdown).map(([level, count]) => (
                <div key={level} className="flex items-center gap-2">
                  <Badge variant={statusBadgeVariant(level)}>{level}</Badge>
                  <span className="text-lg font-bold tabular-nums">{count}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="border-b border-[var(--border-subtle)] py-3.5">
              <CardTitle>Forensic Timeline — {replay.session.agent_name}</CardTitle>
            </CardHeader>
            <div className="max-h-[600px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {replay.timeline.map((event, idx) => {
                const isActive = playingIdx === idx;
                const isPast = playingIdx > idx;
                const isExpanded = expandedEvent === String(event.event_id);

                return (
                  <div
                    key={event.event_id}
                    onClick={() => setExpandedEvent(isExpanded ? null : String(event.event_id))}
                    className={cn(
                      "cursor-pointer border-l-[3px] px-5 py-3 transition-colors",
                      isActive
                        ? "border-l-violet-500 bg-indigo-500/15"
                        : isPast
                        ? "border-l-transparent bg-indigo-500/[0.05]"
                        : "border-l-transparent hover:bg-blue-500/[0.03]",
                      playingIdx >= 0 && !isPast && !isActive && "opacity-30"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-[1_1_220px] flex-wrap items-center gap-2.5">
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          #{idx + 1}
                        </span>
                        <span className="text-xs text-[var(--text-muted)] tabular-nums">
                          {formatTS(event.timestamp)}
                        </span>
                        <code className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[11px] text-cyan-400">
                          {event.tool_used}
                        </code>
                        <span className="max-w-full truncate text-[13px] text-[var(--text-primary)]">
                          {event.task_description}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={cn(
                            "text-[13px] font-bold tabular-nums",
                            event.confidence_score >= 0.8
                              ? "text-emerald-400"
                              : event.confidence_score >= 0.6
                              ? "text-amber-400"
                              : "text-red-400"
                          )}
                        >
                          {(event.confidence_score * 100).toFixed(0)}%
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {event.duration_ms}ms
                        </span>
                        <Badge variant={statusBadgeVariant(event.risk_level)}>
                          {event.risk_level}
                        </Badge>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {isExpanded ? "▲" : "▼"}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4">
                        <div className="grid grid-cols-1 gap-4 text-[13px] md:grid-cols-2">
                          <div>
                            <strong className="text-cyan-400">Input:</strong>
                            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[11px] text-[var(--text-muted)]">
                              {event.input_data || "(metadata-only event — no input payload captured)"}
                            </pre>
                          </div>
                          <div>
                            <strong className="text-emerald-400">Output:</strong>
                            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[11px] text-[var(--text-muted)]">
                              {event.output_data || "(metadata-only event — no output payload captured)"}
                            </pre>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-5 text-xs text-[var(--text-muted)]">
                          <span>Event ID: {event.event_id}</span>
                          <span className="inline-flex items-center gap-1">
                            <Coins className="h-3 w-3" /> Tokens: {event.token_cost.toLocaleString()}
                          </span>
                          <span>Cost: ${event.compute_cost_usd.toFixed(4)}</span>
                          <span>HITL: {event.human_in_loop ? "Yes" : "No"}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          {(replay.violations.length > 0 || replay.anomalies.length > 0) && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {replay.violations.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Violations ({replay.violations.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="divide-y divide-[var(--border-subtle)] pt-0">
                    {replay.violations.map((v) => (
                      <div key={v.violation_id} className="py-2.5 text-[13px]">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={statusBadgeVariant(v.severity)}>{v.severity}</Badge>
                          <span className="text-[11px] text-[var(--text-muted)]">{v.action_taken}</span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{v.description}</p>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
              {replay.anomalies.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Anomalies ({replay.anomalies.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="divide-y divide-[var(--border-subtle)] pt-0">
                    {replay.anomalies.map((a) => (
                      <div key={a.anomaly_id} className="py-2.5 text-[13px]">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={statusBadgeVariant(a.risk_level)}>{a.risk_level}</Badge>
                          <span className="text-xs text-amber-400">{a.type}</span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{a.description}</p>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </>
      )}

      {!replay && !loading && !error && !selectedAgent && (
        <div className="py-20 text-center text-[var(--text-muted)]">
          <History className="mx-auto mb-3 h-10 w-10 opacity-40" />
          <h3 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">
            Select an agent to begin forensic replay
          </h3>
          <p className="text-xs">
            Step through every action, inspect inputs/outputs, and identify incidents.
          </p>
        </div>
      )}
    </div>
  );
}
