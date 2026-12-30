const DIRECT_API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";
// Route browser requests through Next.js same-origin rewrite so HttpOnly SameSite=Lax cookies
// remain strictly first-party with zero third-party cookie blocking.
const API_BASE = typeof window !== "undefined" ? "/backend-api" : DIRECT_API_BASE;

const _MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)velyrion_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function getLegacyToken(): string | null {
  return null;
}

export type RefreshResult =
  | { status: "refreshed"; user?: unknown }
  | { status: "invalid" }
  | { status: "transient_error" };

let activeRefreshPromise: Promise<RefreshResult> | null = null;

async function performTokenRefresh(): Promise<RefreshResult> {
  try {
    const refreshSignal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(15000)
      : undefined;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
    const refreshRes = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({}),
      signal: refreshSignal,
    });
    if (refreshRes.ok) {
      const data = await refreshRes.json();
      if (data.user) localStorage.setItem("velyrion_user", JSON.stringify(data.user));
      return { status: "refreshed", user: data.user };
    }
    if (refreshRes.status === 401 || refreshRes.status === 403) {
      return { status: "invalid" };
    }
    return { status: "transient_error" };
  } catch {
    return { status: "transient_error" };
  }
}

/**
 * Single-flight, cross-tab safe cookie session refresh shared by API requests and AuthProvider.
 * Uses HttpOnly cookies (no raw JWTs stored in localStorage) and never wipes state on 5xx/timeouts.
 */
export function refreshSessionTokens(): Promise<RefreshResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ status: "transient_error" });
  }
  if (activeRefreshPromise) return activeRefreshPromise;

  const run = async (): Promise<RefreshResult> => {
    const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (locks?.request) {
      return locks.request("velyrion_auth_refresh", () => performTokenRefresh());
    }
    return performTokenRefresh();
  };

  activeRefreshPromise = run().finally(() => {
    activeRefreshPromise = null;
  });
  return activeRefreshPromise;
}

export async function getWsTicket(): Promise<string | null> {
  try {
    const data = await fetchAPI<{ token: string; expires_in: number }>("/api/auth/ws-token");
    return data.token || null;
  } catch {
    return null;
  }
}

async function fetchAPI<T>(path: string, options?: RequestInit, isRetry = false): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string> || {}),
  };
  if (_MUTATING_METHODS.has(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  const signal = options?.signal ?? (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(15000) : undefined);

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
    signal,
  });

  if (!res.ok) {
    if (res.status === 401 && !isRetry && typeof window !== "undefined") {
      const refreshResult = await refreshSessionTokens();
      if (refreshResult.status === "refreshed") {
        return fetchAPI<T>(path, options, true);
      }
    }
    const err = await res.json().catch(() => ({ detail: res.statusText || `HTTP ${res.status}` }));
    const detail = String(err.detail || "API Error");
    if (
      res.status === 403 &&
      typeof window !== "undefined" &&
      (detail.startsWith("Account suspended") || detail.startsWith("Organization suspended"))
    ) {
      window.dispatchEvent(new CustomEvent("velyrion:suspended", { detail }));
    }
    throw new Error(detail);
  }
  return res.json();
}

// ── Types ──

export interface Agent {
  agent_id: string;
  agent_name: string;
  owner_email: string;
  department: string;
  allowed_tools: string[];
  allowed_data_sources: string[];
  max_token_budget: number;
  max_task_duration_seconds: number;
  requires_human_approval_for: string[];
  compliance_frameworks: string[];
  status: string;
  tokens_used: number;
  total_cost_usd: number;
  total_actions: number;
  total_violations: number;
  created_at: string;
  updated_at: string;
}

export interface AuditEvent {
  event_id: string;
  timestamp: string;
  agent_id: string;
  agent_name: string;
  task_description: string;
  tool_used: string;
  input_data: string;
  output_data: string;
  confidence_score: number;
  duration_ms: number;
  token_cost: number;
  compute_cost_usd: number;
  human_in_loop: boolean;
  risk_level: string;
}

export interface Violation {
  violation_id: string;
  timestamp: string;
  agent_id: string;
  event_id: string | null;
  violation_type: string;
  description: string;
  severity: string;
  action_taken: string;
  resolved: boolean;
}

export interface Anomaly {
  anomaly_id: string;
  timestamp: string;
  agent_id: string;
  event_id: string | null;
  anomaly_type: string;
  description: string;
  risk_level: string;
}

export interface Incident {
  incident_id: string;
  timestamp: string;
  agent_id: string;
  violation_type: string;
  severity: string;
  system_action: string;
  agent_state_snapshot: string;
  resolution_status: string;
}

export interface ApprovalRequest {
  request_id: string;
  timestamp: string;
  agent_id: string;
  task_description: string;
  action_context: string;
  reason: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

export interface Alert {
  alert_id: string;
  timestamp: string;
  alert_type: string;
  agent_id: string;
  event_description: string;
  risk_level: string;
  action_taken: string;
  human_action_required: string;
  channel: string;
  delivered: boolean;
}

export interface DashboardStats {
  total_agents: number;
  active_agents: number;
  locked_agents: number;
  total_events: number;
  total_violations: number;
  total_anomalies: number;
  total_incidents: number;
  pending_approvals: number;
  total_cost_usd: number;
  violations_by_severity: Record<string, number>;
  events_last_24h: number;
}

export interface AgentHealth {
  agent_id: string;
  agent_name: string;
  health_score: number;
  total_actions: number;
  total_violations: number;
  total_cost_usd: number;
  status: string;
}

export interface AgentCost {
  agent_id: string;
  agent_name: string;
  tokens_used: number;
  max_token_budget: number;
  total_cost_usd: number;
  budget_usage_pct: number;
}

export interface ComplianceReport {
  report_period: string;
  total_agent_actions: number;
  policy_violations: Record<string, number>;
  human_interventions: number;
  cost_per_agent: { agent_id: string; agent_name: string; cost_usd: number }[];
  top_performing_agents: { agent_id: string; agent_name: string; actions: number; violations: number }[];
  underperforming_agents: { agent_id: string; agent_name: string; actions: number; violations: number }[];
  department_risk_scores: { department: string; risk_score: number; total_agents: number; total_violations: number }[];
}

// ── API Functions ──

export const api = {
  // Dashboard
  getStats: () => fetchAPI<DashboardStats>("/api/dashboard/stats"),
  getHealth: () => fetchAPI<AgentHealth[]>("/api/dashboard/health"),
  getCosts: () => fetchAPI<AgentCost[]>("/api/dashboard/costs"),

  // Agents
  getAgents: () => fetchAPI<Agent[]>("/api/agents"),
  getAgent: (id: string) => fetchAPI<Agent>(`/api/agents/${id}`),
  createAgent: (data: Partial<Agent>) =>
    fetchAPI<Agent>("/api/agents", { method: "POST", body: JSON.stringify(data) }),
  updateAgent: (id: string, data: Partial<Agent>) =>
    fetchAPI<Agent>(`/api/agents/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deactivateAgent: (id: string) =>
    fetchAPI(`/api/agents/${id}`, { method: "DELETE" }),

  // Events
  getEvents: (limit = 100) => fetchAPI<AuditEvent[]>(`/api/events?limit=${limit}`),

  // Violations
  getViolations: (limit = 100) => fetchAPI<Violation[]>(`/api/violations?limit=${limit}`),

  // Anomalies
  getAnomalies: (limit = 100) => fetchAPI<Anomaly[]>(`/api/anomalies?limit=${limit}`),

  // Incidents
  getIncidents: () => fetchAPI<Incident[]>("/api/incidents"),
  resolveIncident: (id: string) =>
    fetchAPI(`/api/incidents/${id}/resolve`, { method: "POST" }),

  // Approvals
  getApprovals: () => fetchAPI<ApprovalRequest[]>("/api/approvals"),
  approveRequest: (id: string) =>
    fetchAPI(`/api/approvals/${id}/approve`, { method: "POST", body: JSON.stringify({}) }),
  rejectRequest: (id: string) =>
    fetchAPI(`/api/approvals/${id}/reject`, { method: "POST", body: JSON.stringify({}) }),

  // Alerts
  getAlerts: (limit = 100) => fetchAPI<Alert[]>(`/api/alerts?limit=${limit}`),

  // Reports
  getComplianceReport: (period = "2025-Q1") =>
    fetchAPI<ComplianceReport>(`/api/reports/compliance?period=${period}`),

  // ── Agent Controls (Kill Switch) ──
  killAgent: (id: string, reason = "") =>
    fetchAPI(`/api/agents/${id}/kill`, { method: "POST", body: JSON.stringify({ reason }) }),
  pauseAgent: (id: string, reason = "") =>
    fetchAPI(`/api/agents/${id}/pause`, { method: "POST", body: JSON.stringify({ reason }) }),
  unlockAgent: (id: string, reason = "") =>
    fetchAPI(`/api/agents/${id}/unlock`, { method: "POST", body: JSON.stringify({ reason }) }),
  revokeToolFromAgent: (id: string, tool: string, reason = "") =>
    fetchAPI(`/api/agents/${id}/revoke-tool`, { method: "POST", body: JSON.stringify({ tool, reason }) }),
  getAgentStatus: (id: string) =>
    fetchAPI<{ agent_id: string; status: string; should_kill: boolean; should_pause: boolean }>(`/api/agents/${id}/status`),

  // ── Policies ──
  getPolicies: () =>
    fetchAPI<{ filename: string; name: string; version: string; agents: string[]; rules_count: number }[]>("/api/policies"),
  getPolicy: (filename: string) =>
    fetchAPI(`/api/policies/${filename}`),
  createPolicy: (data: { name: string; version?: string; agents?: string[]; rules: { name: string; condition: string; action: string; severity?: string; message?: string }[] }) =>
    fetchAPI("/api/policies", { method: "POST", body: JSON.stringify(data) }),
  deletePolicy: (filename: string) =>
    fetchAPI(`/api/policies/${filename}`, { method: "DELETE" }),
  evaluatePolicy: (data: { agent_id: string; tool_used?: string; task?: string; confidence_score?: number }) =>
    fetchAPI<{ rule_name: string; action: string; severity: string; message: string; policy_file: string }[]>(
      "/api/policies/evaluate", { method: "POST", body: JSON.stringify(data) }
    ),

  // ── Replay / Forensics ──
  getAgentReplay: (agentId: string) =>
    fetchAPI<{
      session: { agent_id: string; agent_name: string; total_events: number; total_tokens: number; total_cost_usd: number; avg_confidence: number; risk_breakdown: Record<string, number>; first_event: string; last_event: string };
      timeline: AuditEvent[];
      violations: { violation_id: number; type: string; description: string; severity: string; action_taken: string; created_at: string }[];
      anomalies: { anomaly_id: number; type: string; description: string; risk_level: string; detected_at: string }[];
    }>(`/api/replay/${agentId}`),
  compareAgents: (a: string, b: string) =>
    fetchAPI(`/api/replay/compare/${a}/${b}`),

  // ── Webhooks ──
  getWebhooks: () =>
    fetchAPI<{ id: number; name: string; url: string; channel: string; events: string[]; severity_filter: string[]; enabled: boolean; deliveries: number; failures: number }[]>("/api/webhooks"),
  createWebhook: (data: { name: string; url: string; channel?: string; events?: string[]; severity_filter?: string[]; slack_channel?: string }) =>
    fetchAPI("/api/webhooks", { method: "POST", body: JSON.stringify(data) }),
  deleteWebhook: (id: number) =>
    fetchAPI(`/api/webhooks/${id}`, { method: "DELETE" }),
  toggleWebhook: (id: number) =>
    fetchAPI(`/api/webhooks/${id}/toggle`, { method: "POST" }),
  testWebhook: (id: number) =>
    fetchAPI<{ success: boolean; status_code: number | null; message: string }>(`/api/webhooks/${id}/test`, { method: "POST" }),
  getWebhookDeliveries: (limit = 50) =>
    fetchAPI<{ alert_id: string; type: string; agent_id: string; description: string; severity: string; channel: string; delivered: boolean; timestamp: string }[]>(`/api/webhooks/deliveries?limit=${limit}`),

  // ── v3.0: Predictions ──
  getPredictions: () =>
    fetchAPI<{ agent_id: string; agent_name: string; department: string; risk_score: number; risk_level: string; prediction: string; recommended_action: string; factors: { factor: string; severity: string; detail: string; score_impact: number }[]; analyzed_at: string }[]>("/api/predictions"),

  // ── v3.0: Graph Intelligence ──
  getGraphNodes: () =>
    fetchAPI<{ id: string; label: string; type: string; department?: string; status?: string; risk_score?: number; total_actions?: number; total_violations?: number; total_cost?: number; size: number }[]>("/api/graph/nodes"),
  getGraphEdges: () =>
    fetchAPI<{ source: string; target: string; type: string; weight: number }[]>("/api/graph/edges"),
  getBlastRadius: (agentId: string) =>
    fetchAPI<{ agent_id: string; agent_name: string; department: string; status: string; blast_radius: { risk_rating: string; direct_tools: string[]; direct_data_sources: string[]; connected_agents: { agent_id: string; agent_name: string; department: string; shared_tools: string[]; shared_data_sources: string[]; risk: string }[]; total_connected_agents: number; total_exposure_points: number }; violations: { type: string; description: string; severity: string }[] }>(`/api/graph/blast-radius/${agentId}`),

  // ── v3.0: Audit Chain ──
  verifyAuditChain: () =>
    fetchAPI<{ chain_integrity: string; total_events: number; verified_events: number; merkle_root: string | null; broken_at: string | null; error: string | null }>("/api/audit/verify"),
  getAuditChain: (limit = 20) =>
    fetchAPI<{ event_id: string; timestamp: string; agent_id: string; agent_name: string; task: string; risk_level: string; event_hash: string; previous_hash: string; hash_linked: boolean }[]>(`/api/audit/chain?limit=${limit}`),

  // ── Sample Multi-Cloud Evaluation Fleet ──
  seedSampleFleet: () =>
    fetchAPI<{ already_seeded: boolean; agents_created: number; agent_ids: string[] }>("/api/sandbox/sample-fleet", { method: "POST" }),
  clearSampleFleet: () =>
    fetchAPI<{ deleted: number }>("/api/sandbox/sample-fleet", { method: "DELETE" }),

  // ══════════════════════════════════════════════════════════════════════════════
  //  MOAT FEATURE APIs
  // ══════════════════════════════════════════════════════════════════════════════

  // ── Governance Score ──
  getGovernanceScores: () =>
    fetchAPI<{ score_id: string; agent_id: string; overall_score: number; grade: string; certified: boolean; dimensions: { name: string; icon: string; score: number; weight: number; description: string; color: string }[]; computed_at: string }[]>("/api/governance-score"),
  recomputeGovernanceScores: () =>
    fetchAPI<{ recomputed: number }>("/api/governance-score/recompute", { method: "POST" }),

  // ── Threat Intelligence ──
  getThreatPatterns: () =>
    fetchAPI<{ pattern_id: string; pattern_type: string; severity: string; description: string; occurrences: number; affected_agents: string[]; mitigation: string; first_seen: string; last_seen: string }[]>("/api/threat-intel/patterns"),
  getThreatFeed: (limit = 20) =>
    fetchAPI<{ timestamp: string; type: string; agent_id: string; severity: string; detail: string }[]>(`/api/threat-intel/feed?limit=${limit}`),
  getThreatHourly: () =>
    fetchAPI<{ hours: number[] }>("/api/threat-intel/hourly"),

  // ── Behavioral DNA ──
  getBehavioralProfiles: () =>
    fetchAPI<{ profile_id: string; agent_id: string; fingerprint: string; drift_score: number; traits: { name: string; value: number; baseline: number; deviation: number; status: string }[]; computed_at: string }[]>("/api/behavioral-dna"),
  recomputeBehavioralDNA: () =>
    fetchAPI<{ recomputed: number }>("/api/behavioral-dna/recompute", { method: "POST" }),

  // ── Regulatory Autopilot ──
  getRegulatoryAssessments: () =>
    fetchAPI<{
      assessment_id: string;
      regulation_id: string;
      regulation_name: string;
      compliance_rate: number;
      requirements: { name: string; status: string; detail: string }[];
      assessed_at: string;
      tenant_scope?: string;
      evidence_count?: number;
      evidence_summary?: Record<string, number>;
      scoring_definition?: string;
    }[]>("/api/regulatory"),
  reassessRegulatory: () =>
    fetchAPI<{ assessed: number }>("/api/regulatory/reassess", { method: "POST" }),
  exportRegulatoryReport: (regulationId: string) =>
    fetchAPI(`/api/regulatory/export/${regulationId}`),

  // ── Trust Registry ──
  getTrustRegistry: (tier?: string) =>
    fetchAPI<{ entry_id: string; agent_id: string; trust_score: number; tier: string; verified: boolean; tags: string[]; integrations: number; last_audit: string }[]>(
      `/api/trust-registry${tier ? `?tier=${tier}` : ""}`
    ),

  // ── Trust Mesh ──
  getTrustAgreements: () =>
    fetchAPI<{ agreement_id: string; org_a: string; org_b: string; status: string; agent_count: number; shared_policies: string[]; created_at: string; expires_at: string | null }[]>("/api/trust-mesh/agreements"),
  getCrossOrgEvents: (limit = 50) =>
    fetchAPI<{ event_id: string; timestamp: string; from_org: string; from_agent: string; to_org: string; to_agent: string; action: string; status: string }[]>(`/api/trust-mesh/events?limit=${limit}`),

  // ── Insurance Scoring ──
  getInsuranceProfiles: () =>
    fetchAPI<{ profile_id: string; agent_id: string; risk_score: number; tier: string; premium_estimate: number; annual_savings: number; factors: { name: string; impact: string; weight: number; detail: string }[]; computed_at: string }[]>("/api/insurance-scoring"),

  // ── Copilot ──
  askCopilot: (query: string) =>
    fetchAPI<{ response: string; data_points: number }>("/api/copilot/ask", { method: "POST", body: JSON.stringify({ query }) }),

  // ── Sandbox ──
  runSimulation: (scenarioId: string, agentId?: string) =>
    fetchAPI<{ run_id: string; scenario_id: string; score: number; grade: string; violations: { type: string; severity: string }[]; actions: number; cost: number; risk: string; recommendations: string[]; ran_at: string }>(
      `/api/sandbox/run?scenario_id=${scenarioId}${agentId ? `&agent_id=${agentId}` : ""}`, { method: "POST" }
    ),
  getSimulationHistory: (limit = 20) =>
    fetchAPI<{ run_id: string; scenario_id: string; agent_id: string | null; score: number; grade: string; risk: string; ran_at: string }[]>(`/api/sandbox/history?limit=${limit}`),

  // ── War Room ──
  getWarRoomIncidents: (status?: string) =>
    fetchAPI<{ incident_id: string; violation_id: string | null; agent_id: string; title: string; severity: string; status: string; assignee: string; timeline: { time: string; action: string; actor: string }[]; notes: { content: string; author: string; time: string }[]; created_at: string; updated_at: string }[]>(
      `/api/war-room${status ? `?status=${status}` : ""}`
    ),
  createWarRoomIncident: (data: { agent_id: string; title: string; severity?: string; assignee?: string; violation_id?: string }) =>
    fetchAPI<{ incident_id: string }>("/api/war-room", { method: "POST", body: JSON.stringify(data) }),
  updateWarRoomStatus: (incidentId: string, status: string) =>
    fetchAPI(`/api/war-room/${incidentId}/status`, { method: "PUT", body: JSON.stringify({ status }) }),
  addWarRoomNote: (incidentId: string, content: string, author = "Operator") =>
    fetchAPI(`/api/war-room/${incidentId}/notes`, { method: "POST", body: JSON.stringify({ content, author }) }),
  autoCreateWarRoomIncidents: () =>
    fetchAPI<{ created: number }>("/api/war-room/auto-create", { method: "POST" }),

  // ── Multi-Agent Protocol ──
  getAgentFlows: (limit = 50) =>
    fetchAPI<{ flow_id: string; from_agent_id: string; from_agent_name: string; to_agent_id: string; to_agent_name: string; action: string; status: string; timestamp: string }[]>(`/api/multi-agent/flows?limit=${limit}`),
  getFlowStats: () =>
    fetchAPI<{ total: number; governed: number; blocked: number; pending: number }>("/api/multi-agent/flows/stats"),
  getInterAgentPolicies: () =>
    fetchAPI<{ policy_id: string; name: string; rule: string; enforcement: string; created_at: string }[]>("/api/multi-agent/policies"),
};

// ── Organization API ──

export interface OrgDetails {
  org_id: string;
  name: string;
  slug: string;
  plan: string;
  max_agents: number;
  max_members: number;
  member_count: number;
  agent_count: number;
  created_by: string;
  created_at: string;
  your_role: string | null;
}

export interface OrgMember {
  user_id: string;
  email: string;
  name: string;
  avatar_url: string;
  role: string;
  joined_at: string;
}

export interface OrgInvitation {
  invite_id: string;
  email: string;
  role: string;
  token: string;
  expires_at: string;
  created_at: string;
}

export const orgApi = {
  getOrg: () => fetchAPI<OrgDetails>("/api/org"),
  createOrg: (name: string, slug?: string) =>
    fetchAPI<{ org_id: string; name: string; slug: string; plan: string; message: string }>("/api/org", {
      method: "POST",
      body: JSON.stringify({ name, slug }),
    }),
  updateOrg: (data: { name?: string; plan?: string; max_agents?: number; max_members?: number }) =>
    fetchAPI<{ message: string }>("/api/org", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  getMembers: () => fetchAPI<OrgMember[]>("/api/org/members"),
  inviteMember: (email: string, role: string = "VIEWER") =>
    fetchAPI<{ invite_id: string; email: string; role: string; token: string; expires_at: string; message: string }>("/api/org/invite", {
      method: "POST",
      body: JSON.stringify({ email, role }),
    }),
  getInvitations: () => fetchAPI<OrgInvitation[]>("/api/org/invitations"),
  acceptInvite: (token: string) =>
    fetchAPI<{ message: string; org_id: string; role: string }>("/api/org/invite/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  changeMemberRole: (userId: string, role: string) =>
    fetchAPI<{ message: string }>(`/api/org/members/${userId}/role`, {
      method: "PUT",
      body: JSON.stringify({ role }),
    }),
  removeMember: (userId: string) =>
    fetchAPI<{ message: string }>(`/api/org/members/${userId}`, {
      method: "DELETE",
    }),
  leaveOrg: () =>
    fetchAPI<{ message: string }>("/api/org/leave", { method: "POST" }),
  transferOwnership: (newOwnerUserId: string) =>
    fetchAPI<{ message: string; new_owner: { user_id: string; email: string; name: string } }>("/api/org/transfer-ownership", {
      method: "POST",
      body: JSON.stringify({ new_owner_user_id: newOwnerUserId }),
    }),
  listMyOrgs: () =>
    fetchAPI<{ org_id: string; name: string; slug: string; plan: string; role: string; is_active: boolean }[]>("/api/org/my-orgs"),
  switchOrg: (orgId: string) =>
    fetchAPI<{ message: string; org: { org_id: string; name: string; slug: string; plan: string; role: string } }>("/api/org/switch", {
      method: "POST",
      body: JSON.stringify({ org_id: orgId }),
    }),
  getAuditLog: (limit: number = 50) =>
    fetchAPI<{ log_id: string; action: string; actor_email: string; target_email: string; details: string; created_at: string }[]>(`/api/org/audit-log?limit=${limit}`),
};

// ── Agent Groups API ──

export interface AgentGroupSummary {
  group_id: string;
  name: string;
  description: string;
  agent_count: number;
  member_count: number;
  created_at: string;
}

export interface AgentGroupDetail {
  group_id: string;
  name: string;
  description: string;
  agents: { agent_id: string; agent_name: string; status: string }[];
  members: { user_id: string; name: string; email: string; avatar_url: string }[];
  created_at: string;
}

export const groupApi = {
  listGroups: () => fetchAPI<AgentGroupSummary[]>("/api/org/groups"),
  getGroup: (groupId: string) => fetchAPI<AgentGroupDetail>(`/api/org/groups/${groupId}`),
  createGroup: (name: string, description: string = "") =>
    fetchAPI<{ group_id: string; name: string; message: string }>("/api/org/groups", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    }),
  updateGroup: (groupId: string, data: { name?: string; description?: string }) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteGroup: (groupId: string) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}`, { method: "DELETE" }),
  assignAgent: (groupId: string, agentId: string) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}/agents`, {
      method: "POST",
      body: JSON.stringify({ agent_id: agentId }),
    }),
  removeAgent: (groupId: string, agentId: string) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}/agents/${agentId}`, { method: "DELETE" }),
  addMember: (groupId: string, userId: string) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}/members`, {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    }),
  removeMember: (groupId: string, userId: string) =>
    fetchAPI<{ message: string }>(`/api/org/groups/${groupId}/members/${userId}`, { method: "DELETE" }),
};

// ── Platform Admin API ──

export const platformAdmin = {
  getStats: () => fetchAPI<{
    total_users: number; suspended_users: number; total_orgs: number; suspended_orgs: number;
    archived_orgs: number; total_agents: number; active_agents: number; locked_agents: number;
    total_groups: number; pending_invitations: number;
  }>("/api/admin/stats"),
  getUsers: () => fetchAPI<any[]>("/api/admin/users"),
  getUserSessions: (userId: string) =>
    fetchAPI<{ token_id: string; created_at: string; expires_at: string }[]>(`/api/admin/users/${userId}/sessions`),
  revokeUserSession: (userId: string, tokenId: string) =>
    fetchAPI<{ message: string; token_id: string }>(`/api/admin/users/${userId}/sessions/${tokenId}`, { method: "DELETE" }),
  getOrgs: (includeDeleted = false) =>
    fetchAPI<any[]>(`/api/admin/orgs${includeDeleted ? "?include_deleted=true" : ""}`),
  getOrgApiKeys: (orgId: string) =>
    fetchAPI<{ key_id: string; name: string; key_prefix: string; active: boolean; last_used_at: string; created_at: string }[]>(`/api/admin/orgs/${orgId}/api-keys`),
  revokeOrgApiKey: (orgId: string, keyId: string) =>
    fetchAPI<{ message: string; key_id: string }>(`/api/admin/orgs/${orgId}/api-keys/${keyId}`, { method: "DELETE" }),
  restoreOrg: (orgId: string) =>
    fetchAPI<{ message: string }>(`/api/admin/orgs/${orgId}/restore`, { method: "POST" }),
  getOrgDetail: (orgId: string) => fetchAPI<any>(`/api/admin/orgs/${orgId}`),
  updateOrg: (orgId: string, data: { plan?: string; max_agents?: number; max_members?: number }) =>
    fetchAPI<any>(`/api/admin/orgs/${orgId}`, { method: "PATCH", body: JSON.stringify(data) }),
  suspendOrg: (orgId: string, reason = "") =>
    fetchAPI<{ message: string }>(`/api/admin/orgs/${orgId}/suspend`, { method: "POST", body: JSON.stringify({ reason }) }),
  unsuspendOrg: (orgId: string) =>
    fetchAPI<{ message: string }>(`/api/admin/orgs/${orgId}/unsuspend`, { method: "POST" }),
  revokeOrgApiKeys: (orgId: string) =>
    fetchAPI<{ message: string; keys_revoked: number }>(`/api/admin/orgs/${orgId}/revoke-api-keys`, { method: "POST" }),
  assignOrgMemberRole: (orgId: string, userId: string, role: string) =>
    fetchAPI<{ message: string }>(`/api/admin/orgs/${orgId}/members/${userId}/role`, { method: "PUT", body: JSON.stringify({ role }) }),
  removeOrgMember: (orgId: string, userId: string) =>
    fetchAPI<{ message: string }>(`/api/admin/orgs/${orgId}/members/${userId}`, { method: "DELETE" }),
  deleteOrg: (orgId: string, permanent = false) =>
    fetchAPI<{ message: string; archived?: boolean }>(`/api/admin/orgs/${orgId}${permanent ? "?permanent=true" : ""}`, { method: "DELETE" }),
  changeUserRole: (userId: string, role: string) =>
    fetchAPI<{ message: string }>(`/api/admin/users/${userId}/role?role=${role}`, { method: "PATCH" }),
  suspendUser: (userId: string, reason = "") =>
    fetchAPI<{ message: string; sessions_revoked: number }>(`/api/admin/users/${userId}/suspend`, { method: "POST", body: JSON.stringify({ reason }) }),
  unsuspendUser: (userId: string) =>
    fetchAPI<{ message: string }>(`/api/admin/users/${userId}/unsuspend`, { method: "POST" }),
  revokeUserSessions: (userId: string) =>
    fetchAPI<{ message: string; sessions_revoked: number }>(`/api/admin/users/${userId}/revoke-sessions`, { method: "POST" }),
  deleteUser: (userId: string) =>
    fetchAPI<{ message: string }>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  getAuditLog: (limit: number = 100) =>
    fetchAPI<any[]>(`/api/admin/audit-log?limit=${limit}`),
  getPlatformAuditLog: (limit: number = 100) =>
    fetchAPI<any[]>(`/api/admin/platform-audit-log?limit=${limit}`),
};

// ── Auth Profile & API Keys ──

export interface ApiKeyItem {
  key_id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  expires_at: string | null;
  active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface ApiKeyCreated extends ApiKeyItem {
  secret_key: string;
}

export const authProfileApi = {
  updateProfile: (data: { name?: string; avatar_url?: string; preferences?: Record<string, unknown> }) =>
    fetchAPI<any>("/api/auth/me", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  forgotPassword: (email: string) =>
    fetchAPI<{ message: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, new_password: string) =>
    fetchAPI<{ message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, new_password }),
    }),
  sendVerification: () =>
    fetchAPI<{ message: string }>("/api/auth/send-verification", { method: "POST" }),
  verifyEmail: (token: string) =>
    fetchAPI<{ message: string }>("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
};

export const mfaApi = {
  setup: () =>
    fetchAPI<{ secret: string; otpauth_uri: string }>("/api/auth/mfa/setup", { method: "POST" }),
  enable: (code: string) =>
    fetchAPI<{ message: string; backup_codes: string[] }>("/api/auth/mfa/enable", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  disable: (password: string, code: string) =>
    fetchAPI<{ message: string }>("/api/auth/mfa/disable", {
      method: "POST",
      body: JSON.stringify({ password, code }),
    }),
};

export const apiKeysApi = {
  list: () => fetchAPI<ApiKeyItem[]>("/api/api-keys"),
  create: (name: string, scopes: string[] = ["*"], expires_in_days?: number) =>
    fetchAPI<ApiKeyCreated>("/api/api-keys", {
      method: "POST",
      body: JSON.stringify({ name, scopes, expires_in_days: expires_in_days || undefined }),
    }),
  revoke: (keyId: string) =>
    fetchAPI<{ message: string; key_id: string }>(`/api/api-keys/${keyId}`, {
      method: "DELETE",
    }),
};

// ── MCP Security Gateway, Firewall & OpenTelemetry GenAI ──

export interface McpServerItem {
  server_id: string;
  name: string;
  endpoint_url: string;
  transport: string;
  allowed_tools: string[];
  scan_status: string;
  poison_findings: { tool_name: string; severity: string; reasons: string[] }[];
  enabled: boolean;
  created_at: string;
}

export interface OtelTraceSummary {
  trace_id: string;
  span_count: number;
  total_tokens: number;
  max_latency_ms: number;
  last_seen: string;
}

export const mcpGatewayApi = {
  listServers: () => fetchAPI<McpServerItem[]>("/api/mcp/servers"),
  registerServer: (data: { name: string; endpoint_url: string; transport?: string; allowed_tools?: string[] }) =>
    fetchAPI<McpServerItem>("/api/mcp/servers", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteServer: (serverId: string) =>
    fetchAPI<{ message: string }>(`/api/mcp/servers/${serverId}`, { method: "DELETE" }),
  scanTools: (tools: Record<string, unknown>[], server_id?: string) =>
    fetchAPI<{
      total_tools: number;
      clean_count: number;
      poisoned_count: number;
      status: string;
      findings: { tool_name: string; severity: string; reasons: string[] }[];
    }>("/api/mcp/scan-tools", {
      method: "POST",
      body: JSON.stringify({ tools, server_id }),
    }),
  firewallScan: (text: string, mcp_tools: Record<string, unknown>[] = []) =>
    fetchAPI<{
      allowed: boolean;
      redacted_text: string;
      redaction_tags: string[];
      injection_findings: { type: string; severity: string; detail: string }[];
    }>("/api/firewall/scan", {
      method: "POST",
      body: JSON.stringify({ text, mcp_tools }),
    }),
  listOtelTraces: (limit = 25) => fetchAPI<OtelTraceSummary[]>(`/api/otel/traces?limit=${limit}`),
};

// ── Workload Identity Federation (AWS / Azure / GCP OIDC) ──

export interface WorkloadProviderItem {
  provider_id: string;
  org_id: string;
  name: string;
  cloud: string;
  issuer: string;
  audience: string;
  jwks_url: string;
  subject_pattern: string;
  has_inline_jwks: boolean;
  enabled: boolean;
  created_at: string;
}

export const workloadApi = {
  listProviders: () => fetchAPI<WorkloadProviderItem[]>("/api/workload-providers"),
  createProvider: (data: {
    name: string;
    cloud: string;
    issuer: string;
    audience?: string;
    jwks_url: string;
    subject_pattern?: string;
  }) =>
    fetchAPI<WorkloadProviderItem>("/api/workload-providers", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteProvider: (providerId: string) =>
    fetchAPI<{ deleted: boolean; provider_id: string }>(`/api/workload-providers/${providerId}`, {
      method: "DELETE",
    }),
};

// ── Stripe Billing ──

export interface BillingStatus {
  configured: boolean;
  webhook_configured: boolean;
  plan: string;
  billing_status: string;
  max_agents: number;
  max_members: number;
  agent_count: number;
  member_count: number;
  has_customer: boolean;
  prices_configured: { pro: boolean; enterprise: boolean };
  plans: Record<string, { max_agents: number; max_members: number }>;
}

export const billingApi = {
  getStatus: () => fetchAPI<BillingStatus>("/api/billing/status"),
  createCheckout: (plan: "pro" | "enterprise") =>
    fetchAPI<{ checkout_url: string; session_id: string }>("/api/billing/checkout", {
      method: "POST",
      body: JSON.stringify({ plan }),
    }),
  createPortal: () =>
    fetchAPI<{ portal_url: string }>("/api/billing/portal", {
      method: "POST",
      body: JSON.stringify({}),
    }),
};

// ── WebSocket URL ──
const WS_BASE = DIRECT_API_BASE.replace("https://", "wss://").replace("http://", "ws://") + "/ws/events";
export const WS_URL = WS_BASE;

/** Build authenticated WebSocket URL from a short-lived ticket from getWsTicket(). */
export function getAuthenticatedWsUrl(ticket?: string | null): string {
  const token = ticket || getLegacyToken();
  if (!token) return WS_BASE;
  return `${WS_BASE}?token=${encodeURIComponent(token)}`;
}
