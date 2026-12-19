"use client";
import { useEffect, useState, useCallback } from "react";
import { api, Agent } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import {
  ShieldCheck,
  Award,
  Activity,
  TrendingUp,
  RefreshCw,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Zap,
  DollarSign,
  Cpu
} from "lucide-react";

interface ScoreDimension {
  name: string;
  icon?: string;
  score: number;
  weight: number;
  description: string;
  color: string;
}

interface GovernanceScoreRecord {
  score_id: string;
  agent_id: string;
  overall_score: number;
  grade: string;
  certified: boolean;
  certification_status?: "CERTIFIED" | "SUSPENDED" | "UNCERTIFIED";
  suspended?: boolean;
  agent_status?: string;
  open_critical_incidents?: number;
  dimensions: ScoreDimension[];
  computed_at: string;
}

const GRADE_COLORS: Record<string, string> = {
  "A+": "#10b981",
  "A": "#34d399",
  "A-": "#6ee7b7",
  "B+": "#3b82f6",
  "B": "#60a5fa",
  "B-": "#93c5fd",
  "C": "#f59e0b",
  "D": "#f97316",
  "F": "#ef4444",
};

export default function GovernanceScorePage() {
  const { isAdmin, isOperator, canConfigurePolicies } = usePermissions();
  const canRecompute = canConfigurePolicies || isAdmin || isOperator;

  const [scores, setScores] = useState<GovernanceScoreRecord[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");

  const loadScores = useCallback(async () => {
    setLoading(true);
    try {
      const [fetchedScores, fetchedAgents] = await Promise.all([
        api.getGovernanceScores().catch(() => []),
        api.getAgents().catch(() => []),
      ]);

      setAgents(fetchedAgents);

      if (fetchedScores.length === 0 && fetchedAgents.length > 0) {
        // First-time compute
        try {
          await api.recomputeGovernanceScores();
          const fresh = await api.getGovernanceScores();
          setScores(fresh);
          if (fresh.length > 0) setSelectedAgentId(fresh[0].agent_id);
          setLoading(false);
          return;
        } catch {
          // ignore
        }
      }

      setScores(fetchedScores);
      if (fetchedScores.length > 0 && !selectedAgentId) {
        setSelectedAgentId(fetchedScores[0].agent_id);
      }
    } catch (e) {
      console.error("Failed to load governance scores:", e);
    } finally {
      setLoading(false);
    }
  }, [selectedAgentId]);

  useEffect(() => {
    loadScores();
  }, [loadScores]);

  const handleRecompute = async () => {
    if (!canRecompute || recomputing) return;
    setRecomputing(true);
    try {
      const res = await api.recomputeGovernanceScores();
      setFeedback(`Successfully recomputed ${res.recomputed} agent scores`);
      setTimeout(() => setFeedback(""), 4000);
      await loadScores();
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : "Failed to recompute scores");
    } finally {
      setRecomputing(false);
    }
  };

  const getDimensionIcon = (name: string) => {
    switch (name.toLowerCase()) {
      case "compliance":
        return <ShieldCheck style={{ width: 14, height: 14, color: "#3b82f6" }} />;
      case "cost efficiency":
        return <DollarSign style={{ width: 14, height: 14, color: "#10b981" }} />;
      case "budget discipline":
        return <Zap style={{ width: 14, height: 14, color: "#8b5cf6" }} />;
      case "reliability":
        return <Activity style={{ width: 14, height: 14, color: "#f59e0b" }} />;
      case "risk profile":
        return <AlertTriangle style={{ width: 14, height: 14, color: "#ef4444" }} />;
      default:
        return <TrendingUp style={{ width: 14, height: 14, color: "#06b6d4" }} />;
    }
  };

  if (loading) {
    return (
      <div className="gs-page">
        <div className="lb-header">
          <h1 className="lb-title">Governance Score™</h1>
          <p className="lb-subtitle">Loading persistent agent trust scores from backend database...</p>
        </div>
      </div>
    );
  }

  const hasFleetEvidence = scores.length > 0 || agents.length > 0;
  const isScoreSuspended = (s: GovernanceScoreRecord) => {
    const ag = agents.find(a => a.agent_id === s.agent_id);
    const agStatus = s.agent_status || ag?.status || "ACTIVE";
    return Boolean(s.suspended) || agStatus !== "ACTIVE" || (s.open_critical_incidents ?? 0) > 0;
  };
  const suspendedScores = scores.filter(isScoreSuspended);
  const certifiedCount = scores.filter(s => s.certified && !isScoreSuspended(s)).length;
  const fleetAvg = scores.length > 0
    ? Math.round(scores.reduce((s, sc) => s + sc.overall_score, 0) / scores.length)
    : 0;
  const fleetColor = !hasFleetEvidence ? "#06b6d4" : suspendedScores.length > 0 ? "#f59e0b" : fleetAvg >= 80 ? "#10b981" : fleetAvg >= 60 ? "#f59e0b" : "#ef4444";
  const selected = scores.find(s => s.agent_id === selectedAgentId);
  const selectedAgent = agents.find(a => a.agent_id === selectedAgentId);
  const selectedSuspended = selected ? isScoreSuspended(selected) : false;

  return (
    <div className="gs-page">
      <div className="gs-header">
        <div>
          <h1 className="lb-title">Governance Score™</h1>
          <p className="lb-subtitle">Standardized trust certification and dimensional risk auditing for autonomous agents</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {feedback && (
            <span style={{ fontSize: 12, color: "var(--accent-cyan)", background: "rgba(6,182,212,0.1)", padding: "4px 10px", borderRadius: 4 }}>
              {feedback}
            </span>
          )}
          {canRecompute ? (
            <button
              className="btn btn-primary btn-sm"
              onClick={handleRecompute}
              disabled={recomputing}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <RefreshCw style={{ width: 13, height: 13, animation: recomputing ? "spin 1s linear infinite" : "none" }} />
              <span>{recomputing ? "Recomputing..." : "Recompute Scores"}</span>
            </button>
          ) : (
            <span style={{ fontSize: 11, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 4 }}>
              <Lock style={{ width: 12, height: 12 }} />
              Viewer Mode
            </span>
          )}
        </div>
      </div>

      {/* Fleet Overview - Enterprise Trust Scorecard */}
      <div className="gs-fleet-banner" style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 28, padding: "24px 28px", background: "var(--bg-card)", border: "1px solid var(--border-subtle)", borderRadius: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, borderRight: "1px solid var(--border-subtle)", paddingRight: 24 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
              Fleet Trust Index
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 4,
                background: !hasFleetEvidence ? "rgba(6,182,212,0.12)" : fleetAvg >= 80 ? "rgba(16,185,129,0.12)" : fleetAvg >= 60 ? "rgba(245,158,11,0.12)" : "rgba(239,68,68,0.12)",
                color: fleetColor,
                border: `1px solid ${fleetColor}30`,
              }}
            >
              {!hasFleetEvidence ? "Insufficient Evidence" : suspendedScores.length > 0 ? `${suspendedScores.length} Suspended` : fleetAvg >= 80 ? "Certified Fleet" : fleetAvg >= 60 ? "Monitored Fleet" : "At-Risk Fleet"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontSize: 44, fontWeight: 900, color: "var(--text-primary)", letterSpacing: "-0.03em", lineHeight: 1 }}>
              {scores.length > 0 ? fleetAvg : "—"}
            </span>
            <span style={{ fontSize: 16, fontWeight: 600, color: "var(--text-muted)" }}>/ 100</span>
          </div>

          {/* Linear Threshold Track */}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ width: "100%", height: 8, background: "rgba(255,255,255,0.06)", borderRadius: 4, overflow: "hidden", position: "relative" }}>
              <div
                style={{
                  width: `${fleetAvg}%`,
                  height: "100%",
                  background: fleetColor,
                  borderRadius: 4,
                  transition: "width 0.6s cubic-bezier(0.16, 1, 0.3, 1)",
                }}
              />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>
              <span>0 (Critical)</span>
              <span>60 (Warning)</span>
              <span>80 (Certified)</span>
              <span>100</span>
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, alignItems: "center" }}>
          <div style={{ padding: "14px 16px", background: "var(--bg-secondary)", borderRadius: 8, border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.04em", marginBottom: 6 }}>
              Certified Agents
            </div>
            <div style={{ fontSize: 24, fontWeight: 800, color: "var(--accent-green)", display: "flex", alignItems: "baseline", gap: 6 }}>
              {certifiedCount}
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>/ {scores.length} agents</span>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 4 }}>
              Score &ge; 80, ACTIVE, 0 open critical
            </div>
          </div>

          <div style={{ padding: "14px 16px", background: "var(--bg-secondary)", borderRadius: 8, border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.04em", marginBottom: 6 }}>
              Certification Rate
            </div>
            <div style={{ fontSize: 24, fontWeight: 800, color: "var(--accent-cyan)", display: "flex", alignItems: "baseline", gap: 6 }}>
              {scores.length > 0 ? `${Math.round((certifiedCount / scores.length) * 100)}%` : "—"}
            </div>
            <div style={{ fontSize: 11, color: suspendedScores.length > 0 ? "var(--accent-red)" : "var(--text-secondary)", marginTop: 4 }}>
              {suspendedScores.length > 0
                ? `${suspendedScores.length} suspended (review required)`
                : "Zero-Trust Qualified"}
            </div>
          </div>

          <div style={{ padding: "14px 16px", background: "var(--bg-secondary)", borderRadius: 8, border: "1px solid var(--border-subtle)" }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.04em", marginBottom: 6 }}>
              Evaluation Engine
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck style={{ width: 15, height: 15, color: "var(--accent-green)" }} />
              Active Telemetry
            </div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>
              Real-time audit telemetry
            </div>
          </div>
        </div>
      </div>

      {scores.length === 0 ? (
        <div className="card" style={{ padding: 48, textAlign: "center", color: "var(--text-muted)", marginTop: 20 }}>
          <CheckCircle2 style={{ width: 40, height: 40, color: "var(--accent-green)", margin: "0 auto 12px" }} />
          <h3 style={{ margin: "0 0 6px", color: "var(--text-primary)" }}>No Evidence Yet</h3>
          <p style={{ margin: 0, fontSize: 13 }}>
            {canRecompute
              ? 'Register agents and ingest telemetry, then click "Recompute Scores" to evaluate governance criteria.'
              : "No agents or governance telemetry exist in this organization yet."}
          </p>
        </div>
      ) : (
        <div className="gs-main" style={{ marginTop: 24 }}>
          {/* Agent Score List */}
          <div className="gs-scores-list">
            <div className="fr-sidebar-header">
              <span className="an-chart-title" style={{ margin: 0 }}>Agent Trust Rankings</span>
            </div>
            <div className="gs-agent-list">
              {scores.map(s => {
                const ag = agents.find(a => a.agent_id === s.agent_id);
                const suspended = isScoreSuspended(s);
                const gColor = suspended ? "#ef4444" : (GRADE_COLORS[s.grade] || "#3b82f6");
                return (
                  <button
                    key={s.agent_id}
                    className={`gs-agent-card ${selectedAgentId === s.agent_id ? "active" : ""}`}
                    onClick={() => setSelectedAgentId(s.agent_id)}
                  >
                    <div className="gs-agent-info">
                      <span className="gs-agent-name">
                        {ag?.agent_name || s.agent_id}
                        {suspended && (
                          <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 800, padding: "1px 5px", borderRadius: 3, background: "rgba(239,68,68,0.16)", color: "#ef4444", verticalAlign: "middle" }}>
                            SUSPENDED
                          </span>
                        )}
                      </span>
                      <span className="gs-agent-dept">{ag?.department || "Autonomous Agent"}</span>
                    </div>
                    <div style={{ textAlign: "right", display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: gColor }}>{s.overall_score}</span>
                      <span className="gs-score-pill" style={{ background: `${gColor}20`, color: gColor }}>
                        {s.grade}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Agent Score Breakdown */}
          {selected && (
            <div className="gs-detail">
              <div className="dna-header-card">
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                    {selectedAgent?.agent_name || selected.agent_id}
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
                    Department: {selectedAgent?.department || "Unassigned"} • Computed: {new Date(selected.computed_at).toLocaleDateString()}
                  </p>
                </div>
                <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
                  {selectedSuspended ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "#ef4444", background: "rgba(239,68,68,0.12)", padding: "4px 10px", borderRadius: 6, border: "1px solid rgba(239,68,68,0.3)" }}>
                      <AlertTriangle style={{ width: 14, height: 14 }} />
                      Certification Suspended ({selected.agent_status || selectedAgent?.status || "LOCKED"})
                    </span>
                  ) : selected.certified ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "var(--accent-green)", background: "rgba(16,185,129,0.1)", padding: "4px 10px", borderRadius: 6, border: "1px solid rgba(16,185,129,0.2)" }}>
                      <Award style={{ width: 14, height: 14 }} />
                      Velyrion Certified
                    </span>
                  ) : (
                    <span style={{ fontSize: 12, color: "var(--text-muted)", background: "rgba(255,255,255,0.05)", padding: "4px 10px", borderRadius: 6 }}>
                      Uncertified (&lt; 80)
                    </span>
                  )}
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 28, fontWeight: 900, color: GRADE_COLORS[selected.grade] || "#3b82f6" }}>
                      {selected.overall_score}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                      Historical Grade {selected.grade}
                    </div>
                  </div>
                </div>
              </div>

              {selectedSuspended && (
                <div style={{ marginTop: 12, marginBottom: 12, padding: "12px 16px", borderRadius: 8, background: "rgba(239,68,68,0.09)", border: "1px solid rgba(239,68,68,0.3)", fontSize: 12.5, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 10 }}>
                  <AlertTriangle style={{ width: 16, height: 16, color: "#ef4444", flexShrink: 0 }} />
                  <span>
                    <strong>Not cleared to operate.</strong> Historical score ({selected.overall_score}/100) reflects past telemetry only. Status is{" "}
                    <strong>{selected.agent_status || selectedAgent?.status || "LOCKED"}</strong>
                    {(selected.open_critical_incidents ?? 0) > 0
                      ? ` with ${selected.open_critical_incidents} open critical incident(s) pending review.`
                      : " — resolve incident review in Incidents & War Room before restoring certification."}
                  </span>
                </div>
              )}

              {/* Dimensions Breakdown */}
              <div className="an-chart-card">
                <div className="an-chart-title">Dimensional Trust Breakdown</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
                  {(selected.dimensions || []).map((dim, idx) => (
                    <div key={idx} style={{ padding: "10px 14px", background: "var(--bg-secondary)", borderRadius: 6, border: "1px solid var(--border-color)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {getDimensionIcon(dim.name)}
                          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>{dim.name}</span>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>({Math.round(dim.weight * 100)}% weight)</span>
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 700, color: dim.color || "var(--text-primary)" }}>
                          {dim.score}/100
                        </span>
                      </div>
                      <div className="an-budget-bar" style={{ height: 6 }}>
                        <div className="an-budget-fill" style={{ width: `${dim.score}%`, background: dim.color || "var(--accent-cyan)" }} />
                      </div>
                      <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--text-muted)" }}>{dim.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
