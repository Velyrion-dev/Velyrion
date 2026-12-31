"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import { usePermissions } from "@/lib/auth";
import { useToast } from "@/components/ToastProvider";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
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
  const [evalResult, setEvalResult] = useState<
    { rule_name: string; action: string; severity: string; message: string; policy_file: string }[] | null
  >(null);
  const [evalAgent, setEvalAgent] = useState("");
  const [evalTool, setEvalTool] = useState("");
  const [evaluating, setEvaluating] = useState(false);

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
      if (latestReqRef.current === reqId) setSelectedPolicy(data as PolicyDetail);
    } catch {
      if (latestReqRef.current === reqId) setSelectedPolicy(null);
    } finally {
      if (latestReqRef.current === reqId) setLoadingPolicy(false);
    }
  }, []);

  const reloadPolicies = useCallback(
    async (selectFirst = false) => {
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
    },
    [loadPolicy, selectedFile]
  );

  useEffect(() => {
    reloadPolicies(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !ruleName.trim() || !ruleCondition.trim() || creating) return;
    setCreating(true);
    try {
      const agentList = newAgents.split(",").map((s) => s.trim()).filter(Boolean);
      const res = (await api.createPolicy({
        name: newName.trim(),
        version: "1.0",
        agents: agentList.length > 0 ? agentList : ["*"],
        rules: [
          {
            name: ruleName.trim(),
            condition: ruleCondition.trim(),
            action: ruleAction,
            severity: ruleSeverity,
            message: ruleMessage.trim() || `${ruleName.trim()} triggered`,
          },
        ],
      })) as { filename?: string };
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
      const result = await api.evaluatePolicy({
        agent_id: evalAgent,
        tool_used: evalTool,
        confidence_score: 0.5,
      });
      setEvalResult(result);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Evaluation failed", "error");
    } finally {
      setEvaluating(false);
    }
  };

  const actionVariant = (act: string) => {
    if (act === "KILL" || act === "BLOCK") return "destructive";
    if (act === "WARN") return "warning";
    if (act === "REQUIRE_APPROVAL") return "purple";
    return "cyan";
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Policy-as-Code Engine"
        description="Declarative governance rules stored per organization and enforced at runtime"
        actions={
          <>
            <span className="timestamp">{policies.length} policies active</span>
            {canManagePolicies && (
              <Button size="sm" onClick={() => setShowCreate(!showCreate)}>
                {showCreate ? (
                  <>
                    <X className="h-3.5 w-3.5" /> Close
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" /> New Policy
                  </>
                )}
              </Button>
            )}
          </>
        }
      />

      {!canTest && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-500/25 bg-slate-500/10 px-3.5 py-2 text-xs text-[var(--text-muted)]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            Viewer mode: Read-only access to policy configurations. Evaluation testing requires Operator or Admin privileges.
          </span>
        </div>
      )}

      {showCreate && canManagePolicies && (
        <Card>
          <CardHeader>
            <CardTitle>Create Custom Runtime Policy</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePolicy} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <Label htmlFor="pol-name">Policy Name</Label>
                  <Input
                    id="pol-name"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Customer PII Guardrail"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="pol-agents">Target Agents (* for all)</Label>
                  <Input
                    id="pol-agents"
                    value={newAgents}
                    onChange={(e) => setNewAgents(e.target.value)}
                    placeholder="*, agent-001"
                  />
                </div>
                <div>
                  <Label htmlFor="pol-rule">Rule Name</Label>
                  <Input
                    id="pol-rule"
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="e.g. Block Bulk Export"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="pol-cond">Condition Expression</Label>
                  <Input
                    id="pol-cond"
                    value={ruleCondition}
                    onChange={(e) => setRuleCondition(e.target.value)}
                    placeholder="task contains 'export' OR token_cost > 50000"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="pol-action">Enforcement Action</Label>
                  <Select id="pol-action" value={ruleAction} onChange={(e) => setRuleAction(e.target.value)}>
                    <option value="BLOCK">BLOCK</option>
                    <option value="REQUIRE_APPROVAL">REQUIRE_APPROVAL</option>
                    <option value="KILL">KILL</option>
                    <option value="WARN">WARN</option>
                    <option value="THROTTLE">THROTTLE</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="pol-sev">Severity</Label>
                  <Select id="pol-sev" value={ruleSeverity} onChange={(e) => setRuleSeverity(e.target.value)}>
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="pol-msg">Violation Message</Label>
                <Input
                  id="pol-msg"
                  value={ruleMessage}
                  onChange={(e) => setRuleMessage(e.target.value)}
                  placeholder="Human-readable reason displayed when rule triggers"
                />
              </div>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? "Saving Policy..." : "Save & Enforce Policy"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <CardHeader className="flex-row items-center gap-2 border-b border-[var(--border-subtle)] py-3.5">
              <Layers className="h-4 w-4 text-cyan-400" />
              <CardTitle>Active Policies</CardTitle>
            </CardHeader>
            {loading ? (
              <div className="p-4">
                <Skeleton className="h-16 w-full" />
              </div>
            ) : policies.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No policies configured for this organization
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {policies.map((p) => (
                  <button
                    key={p.filename}
                    type="button"
                    onClick={() => loadPolicy(p.filename)}
                    className={cn(
                      "block w-full cursor-pointer border-l-[3px] px-5 py-3 text-left transition-colors hover:bg-blue-500/[0.04]",
                      selectedFile === p.filename
                        ? "border-l-violet-500 bg-indigo-500/10"
                        : "border-l-transparent"
                    )}
                  >
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{p.name}</div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                      v{p.version} · {p.rules_count} rules · Scope: {p.agents.join(", ")}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2 pb-1">
              <Play className="h-3.5 w-3.5 text-emerald-400" />
              <CardTitle>Policy Evaluator Sandbox</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <p className="text-xs text-[var(--text-muted)]">
                Simulate how declarative rules enforce against agent actions
              </p>
              <Input
                placeholder="Agent ID (e.g. agent-008)"
                value={evalAgent}
                disabled={!canTest}
                onChange={(e) => setEvalAgent(e.target.value)}
              />
              <Input
                placeholder="Tool (e.g. sql_executor)"
                value={evalTool}
                disabled={!canTest}
                onChange={(e) => setEvalTool(e.target.value)}
              />
              <Button
                variant="success"
                size="sm"
                className="w-full"
                onClick={runEval}
                disabled={!canTest || !evalAgent || evaluating}
              >
                <Play className="h-3.5 w-3.5" />
                {evaluating ? "Evaluating..." : "Run Policy Evaluation"}
              </Button>

              {evalResult && (
                <div className="pt-2">
                  {evalResult.length === 0 ? (
                    <div className="rounded-lg bg-emerald-500/10 p-3 text-center text-xs text-emerald-400">
                      <CheckCircle2 className="mx-auto mb-1 h-4 w-4" />
                      No violations — action fully compliant
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {evalResult.map((v, i) => (
                        <div key={i} className="py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">{v.rule_name}</span>
                            <Badge variant={actionVariant(v.action)}>{v.action}</Badge>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{v.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div>
          {loadingPolicy ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-[var(--text-muted)]">
                Loading policy <code>{selectedFile}</code>...
              </CardContent>
            </Card>
          ) : selectedPolicy ? (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {selectedPolicy.policy.name}
                  </h3>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Version {selectedPolicy.policy.version} · Applies to:{" "}
                    {selectedPolicy.policy.agents.join(", ")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <code className="rounded-md bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] text-cyan-400">
                    {selectedFile}
                  </code>
                  {canManagePolicies && selectedFile && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-400 hover:text-red-300"
                      onClick={() => handleDeletePolicy(selectedFile)}
                      title="Delete policy"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {selectedPolicy.policy.rules.map((rule, idx) => (
                  <div key={idx} className="space-y-2 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {rule.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusBadgeVariant(rule.severity || "MEDIUM")}>
                          {rule.severity}
                        </Badge>
                        <Badge variant={actionVariant(rule.action)}>{rule.action}</Badge>
                      </div>
                    </div>
                    <code className="inline-block rounded bg-[var(--bg-primary)] px-2.5 py-1 text-xs text-amber-400">
                      {rule.condition}
                    </code>
                    {rule.message && (
                      <p className="text-xs text-[var(--text-muted)]">{rule.message}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-16 text-center text-[var(--text-muted)]">
                <FileCode className="mx-auto mb-4 h-11 w-11 opacity-60" />
                <h3 className="mb-1 text-sm font-semibold text-[var(--text-primary)]">
                  Select a policy to view its rules
                </h3>
                <p className="text-xs">Policies are declarative governance contracts enforced in real time.</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
