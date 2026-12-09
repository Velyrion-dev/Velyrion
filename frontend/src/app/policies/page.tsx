"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import { useToast } from "@/components/ToastProvider";
import {
  FileCode,
  Play,
  CheckCircle2,
  Lock,
  Layers,
  Plus,
  Trash2,
  X,
} from "lucide-react";

interface PolicySummary {
  filename: string;
  name: string;
  version: string;
  agents: string[];
  rules_count: number;
}

interface PolicyDetail {
  policy: {
    name: string;
    version: string;
    agents: string[];
    rules: { name: string; condition: string; action: string; severity: string; message: string }[];
  };
}

export default function PoliciesPage() {
  const { isAdmin, isOperator, canConfigurePolicies, canManagePolicies } = usePermissions();
  const canTest = canConfigurePolicies || isAdmin || isOperator;
  const { toast } = useToast();

  const [policies, setPolicies] = useState<PolicySummary[]>([]);
  const [selectedPolicy, setSelectedPolicy] = useState<PolicyDetail | null>(null);
  const [selectedFile, setSelectedFile] = useState("");
  const [loading, setLoading] = useState(true);
  const [evalResult, setEvalResult] = useState<{ rule_name: string; action: string; severity: string; message: string; policy_file: string }[] | null>(null);
  const [evalAgent, setEvalAgent] = useState("");
  const [evalTool, setEvalTool] = useState("");
  const [evaluating, setEvaluating] = useState(false);

  // Create Policy Form State
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAgents, setNewAgents] = useState("*");
  const [ruleName, setRuleName] = useState("");
  const [ruleCondition, setRuleCondition] = useState("task contains 'export'");
  const [ruleAction, setRuleAction] = useState("BLOCK");
  const [ruleSeverity, setRuleSeverity] = useState("HIGH");
  const [ruleMessage, setRuleMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const [loadingPolicy, setLoadingPolicy] = useState(false);
  const latestReqRef = useRef(0);

  const loadPolicy = useCallback(async (filename: string) => {
    const reqId = ++latestReqRef.current;
    setSelectedFile(filename);
    setSelectedPolicy(null);
    setLoadingPolicy(true);
    try {
      const data = await api.getPolicy(filename);
      if (latestReqRef.current === reqId) {
        setSelectedPolicy(data as PolicyDetail);
      }
    } catch {
      if (latestReqRef.current === reqId) {
        setSelectedPolicy(null);
      }
    } finally {
      if (latestReqRef.current === reqId) {
        setLoadingPolicy(false);
      }
    }
  }, []);

  const reloadPolicies = useCallback(async (selectFirst = false) => {
    try {
      const p = await api.getPolicies();
      setPolicies(p);
      if (p.length > 0 && (selectFirst || !selectedFile)) {
        await loadPolicy(p[0].filename);
      } else if (p.length === 0) {
        setSelectedPolicy(null);
        setSelectedFile("");
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [loadPolicy, selectedFile]);

  useEffect(() => {
    reloadPolicies(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !ruleName.trim() || !ruleCondition.trim() || creating) return;
    setCreating(true);
    try {
      const agentList = newAgents.split(",").map(s => s.trim()).filter(Boolean);
      const res = await api.createPolicy({
        name: newName.trim(),
        version: "1.0",
        agents: agentList.length > 0 ? agentList : ["*"],
        rules: [{
          name: ruleName.trim(),
          condition: ruleCondition.trim(),
          action: ruleAction,
          severity: ruleSeverity,
          message: ruleMessage.trim() || `${ruleName.trim()} triggered`,
        }],
      }) as { filename?: string };
      toast(`Policy '${newName.trim()}' saved`, "success");
      setShowCreate(false);
      setNewName("");
      setRuleName("");
      setRuleMessage("");
      await reloadPolicies(false);
      if (res?.filename) await loadPolicy(res.filename);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to save policy", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleDeletePolicy = async (filename: string) => {
    try {
      await api.deletePolicy(filename);
      toast(`Policy '${filename}' deleted`, "success");
      setSelectedPolicy(null);
      setSelectedFile("");
      await reloadPolicies(true);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to delete policy", "error");
    }
  };

  const runEval = async () => {
    if (!evalAgent || !canTest || evaluating) return;
    setEvaluating(true);
    try {
      const result = await api.evaluatePolicy({ agent_id: evalAgent, tool_used: evalTool, confidence_score: 0.5 });
      setEvalResult(result);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Evaluation failed", "error");
    } finally {
      setEvaluating(false);
    }
  };

  const actionColor: Record<string, string> = {
    BLOCK: "var(--accent-red)",
    KILL: "#ff1744",
    WARN: "var(--accent-yellow)",
    REQUIRE_APPROVAL: "var(--accent-purple)",
    THROTTLE: "var(--accent-cyan)",
  };

  return (
    <div>
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
        <div>
          <h1>Policy-as-Code Engine</h1>
          <p>Declarative governance rules stored per organization and enforced at runtime</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className="timestamp">{policies.length} policies active</span>
          {canManagePolicies && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setShowCreate(!showCreate)}
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              {showCreate ? <><X style={{ width: 14, height: 14 }} /> Close</> : <><Plus style={{ width: 14, height: 14 }} /> New Policy</>}
            </button>
          )}
        </div>
      </div>

      {!canTest && (
        <div style={{ padding: "8px 14px", background: "rgba(100,116,139,0.1)", border: "1px solid rgba(100,116,139,0.2)", borderRadius: 6, marginBottom: 16, display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--text-muted)" }}>
          <Lock style={{ width: 14, height: 14 }} />
          <span>Viewer mode: Read-only access to policy configurations. Evaluation testing requires Operator or Admin privileges.</span>
        </div>
      )}

      {showCreate && canManagePolicies && (
        <form onSubmit={handleCreatePolicy} className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Create Custom Runtime Policy</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Policy Name</label>
              <input className="search-input" value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Customer PII Guardrail" required />
            </div>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Target Agents (* for all)</label>
              <input className="search-input" value={newAgents} onChange={e => setNewAgents(e.target.value)} placeholder="*, agent-001" />
            </div>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Rule Name</label>
              <input className="search-input" value={ruleName} onChange={e => setRuleName(e.target.value)} placeholder="e.g. Block Bulk Export" required />
            </div>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Condition Expression</label>
              <input className="search-input" value={ruleCondition} onChange={e => setRuleCondition(e.target.value)} placeholder="task contains 'export' OR token_cost > 50000" required />
            </div>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Enforcement Action</label>
              <select className="filter-select" value={ruleAction} onChange={e => setRuleAction(e.target.value)} style={{ width: "100%" }}>
                <option value="BLOCK">BLOCK</option>
                <option value="REQUIRE_APPROVAL">REQUIRE_APPROVAL</option>
                <option value="KILL">KILL</option>
                <option value="WARN">WARN</option>
                <option value="THROTTLE">THROTTLE</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Severity</label>
              <select className="filter-select" value={ruleSeverity} onChange={e => setRuleSeverity(e.target.value)} style={{ width: "100%" }}>
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Violation Message</label>
            <input className="search-input" value={ruleMessage} onChange={e => setRuleMessage(e.target.value)} placeholder="Human-readable reason displayed when rule triggers" />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={creating}>
            {creating ? "Saving Policy..." : "Save & Enforce Policy"}
          </button>
        </form>
      )}

      {/* Policy List */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 20 }}>
        <div>
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", gap: 8 }}>
              <Layers style={{ width: 16, height: 16, color: "var(--accent-cyan)" }} />
              <h3 style={{ margin: 0, fontSize: 14 }}>Active Policies</h3>
            </div>
            {loading ? (
              <div style={{ padding: 20 }}><div className="loading-shimmer" /></div>
            ) : policies.length === 0 ? (
              <div style={{ padding: 30, textAlign: "center", color: "var(--text-muted)" }}>No policies configured for this organization</div>
            ) : (
              policies.map(p => (
                <div
                  key={p.filename}
                  onClick={() => loadPolicy(p.filename)}
                  style={{
                    padding: "12px 20px",
                    borderBottom: "1px solid var(--border-color)",
                    cursor: "pointer",
                    transition: "all 0.2s",
                    background: selectedFile === p.filename ? "rgba(99,102,241,0.1)" : "transparent",
                    borderLeft: selectedFile === p.filename ? "3px solid var(--accent-purple)" : "3px solid transparent",
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                    v{p.version} · {p.rules_count} rules · Scope: {p.agents.join(", ")}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Policy Evaluator */}
          <div className="card" style={{ padding: 20, marginTop: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <Play style={{ width: 15, height: 15, color: "var(--accent-green)" }} />
              <h3 style={{ fontSize: 14, margin: 0 }}>Policy Evaluator Sandbox</h3>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
              Simulate how declarative rules enforce against agent actions
            </p>
            <input
              className="search-input"
              placeholder="Agent ID (e.g. agent-008)"
              value={evalAgent}
              disabled={!canTest}
              onChange={e => setEvalAgent(e.target.value)}
              style={{ marginBottom: 8 }}
            />
            <input
              className="search-input"
              placeholder="Tool name (e.g. admin_console)"
              value={evalTool}
              disabled={!canTest}
              onChange={e => setEvalTool(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <button
              className="btn btn-success btn-sm"
              onClick={runEval}
              disabled={!canTest || !evalAgent || evaluating}
              style={{ width: "100%", display: "inline-flex", justifyContent: "center", alignItems: "center", gap: 6 }}
            >
              <Play style={{ width: 13, height: 13 }} />
              <span>{evaluating ? "Evaluating..." : "Run Policy Evaluation"}</span>
            </button>

            {evalResult && (
              <div style={{ marginTop: 12 }}>
                {evalResult.length === 0 ? (
                  <div style={{ padding: 12, textAlign: "center", color: "var(--accent-green)", fontSize: 13, background: "rgba(16,185,129,0.08)", borderRadius: 6 }}>
                    <CheckCircle2 style={{ width: 16, height: 16, margin: "0 auto 4px", display: "block" }} />
                    No violations — action fully compliant
                  </div>
                ) : (
                  evalResult.map((v, i) => (
                    <div key={i} style={{ padding: "8px 0", borderTop: i > 0 ? "1px solid var(--border-color)" : "none", fontSize: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontWeight: 600 }}>{v.rule_name}</span>
                        <span style={{ color: actionColor[v.action] || "white", fontWeight: 700, fontSize: 11, padding: "2px 8px", background: "rgba(0,0,0,0.3)", borderRadius: 4 }}>
                          {v.action}
                        </span>
                      </div>
                      <div style={{ color: "var(--text-muted)", fontSize: 11, marginTop: 2 }}>{v.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Policy Detail */}
        <div>
          {loadingPolicy ? (
            <div className="card" style={{ padding: 48, textAlign: "center", color: "var(--text-muted)" }}>
              Loading policy <code>{selectedFile}</code>...
            </div>
          ) : selectedPolicy ? (
            <div className="card" style={{ padding: 0 }}>
              <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>{selectedPolicy.policy.name}</h3>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Version {selectedPolicy.policy.version} · Applies to: {selectedPolicy.policy.agents.join(", ")}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <code style={{ fontSize: 11, padding: "4px 10px", borderRadius: 6, background: "var(--bg-secondary)", color: "var(--accent-cyan)" }}>
                    {selectedFile}
                  </code>
                  {canManagePolicies && selectedFile && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDeletePolicy(selectedFile)}
                      style={{ color: "var(--accent-red)", display: "inline-flex", alignItems: "center", gap: 4 }}
                      title="Delete policy"
                    >
                      <Trash2 style={{ width: 13, height: 13 }} />
                    </button>
                  )}
                </div>
              </div>
              {selectedPolicy.policy.rules.map((rule, idx) => (
                <div key={idx} style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-color)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{rule.name}</span>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span className={`badge badge-${(rule.severity || "medium").toLowerCase()}`}>{rule.severity}</span>
                      <span style={{ color: actionColor[rule.action] || "white", fontWeight: 700, fontSize: 12, padding: "3px 10px", background: "rgba(0,0,0,0.3)", borderRadius: 6 }}>
                        {rule.action}
                      </span>
                    </div>
                  </div>
                  <div style={{ marginBottom: 6 }}>
                    <code style={{ fontSize: 12, padding: "4px 10px", borderRadius: 4, background: "var(--bg-primary)", color: "var(--accent-yellow)", display: "inline-block" }}>
                      {rule.condition}
                    </code>
                  </div>
                  {rule.message && (
                    <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>{rule.message}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="card" style={{ padding: 60, textAlign: "center", color: "var(--text-muted)" }}>
              <FileCode style={{ width: 44, height: 44, margin: "0 auto 16px", color: "var(--text-muted)" }} />
              <h3>Select a policy to view its rules</h3>
              <p>Policies are declarative governance contracts enforced in real time.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
