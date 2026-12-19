"use client";
import { useState } from "react";
import {
  Terminal,
  Cpu,
  Bot,
  Zap,
  Code,
  ShieldCheck,
  Check,
  Copy,
  Globe,
  Webhook as WebhookIcon,
  Layers,
  Sparkles,
  Server
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";

interface Platform {
  name: string;
  icon: React.ComponentType<{ style?: React.CSSProperties }>;
  level: "Cloud" | "Code" | "No-Code" | "Any";
  color: string;
  description: string;
  code: string;
}

const PLATFORMS: Platform[] = [
  {
    name: "Python SDK",
    icon: Code,
    level: "Code",
    color: "#38bdf8",
    description: "Native runtime governance with deterministic kill switch, policy engine, and async streaming.",
    code: `pip install velyrion

from velyrion import Velyrion

v = Velyrion(api_url="${API_BASE}", api_key="vlr_sk_your_org_key")
v.wrap(agent, agent_id="my-agent")

# Every agent tool execution and completion is now strictly governed`,
  },
  {
    name: "OpenAI",
    icon: Sparkles,
    level: "Code",
    color: "#10b981",
    description: "Wrap standard OpenAI client to monitor completions, token budgets, and cost ceilings.",
    code: `from openai import OpenAI
from velyrion import Velyrion

client = OpenAI()
v = Velyrion(api_url="${API_BASE}", api_key="vlr_sk_your_org_key")
v.wrap(client, agent_id="openai-agent")

# Every chat completion is now audited against policies
response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Analyze telemetry"}]
)`,
  },
  {
    name: "Anthropic",
    icon: Bot,
    level: "Code",
    color: "#f59e0b",
    description: "Intercept Claude Messages API with real-time prompt firewall and boundary checks.",
    code: `from anthropic import Anthropic
from velyrion import Velyrion

client = Anthropic()
v = Velyrion(api_url="${API_BASE}", api_key="vlr_sk_your_org_key")
v.wrap(client, agent_id="claude-agent")

response = client.messages.create(
    model="claude-3-5-sonnet-20241022",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Summarize financial risk"}]
)`,
  },
  {
    name: "LangChain",
    icon: Layers,
    level: "Code",
    color: "#a78bfa",
    description: "Full governance hook for LangChain agent executors, custom tools, and vector chains.",
    code: `from langchain.agents import AgentExecutor
from velyrion import Velyrion

agent = AgentExecutor(agent=my_agent, tools=tools)
v = Velyrion(api_url="${API_BASE}", api_key="vlr_sk_your_org_key")
v.wrap(agent, agent_id="langchain-agent")

result = agent.invoke({"input": "Perform database audit"})`,
  },
  {
    name: "n8n Workflow",
    icon: Zap,
    level: "No-Code",
    color: "#ea4b71",
    description: "Choose Pre-Execution Enforcement before sensitive tools run, or Post-Execution Telemetry after agent completion.",
    code: `// AUTHENTICATION (both accepted on agent endpoints):
//   x-api-key: vlr_sk_your_org_key   (recommended for n8n/Make)
//   Authorization: Bearer vlr_sk_your_org_key
//
// 1) PRE-EXECUTION ENFORCEMENT (place BEFORE tool execution; set "Continue on Fail" or IF node):
// Method: POST
// URL: ${API_BASE}/api/agent/event
// Body (do NOT include downstream output_data yet):
{
  "agent_id": "n8n-workflow-001",
  "task_description": "{{$json.task}}",
  "tool_used": "stripe_payout",
  "token_cost": 0
}
// Branch downstream execution on response:
// - HTTP 201 & human_in_loop === false -> ALLOW: proceed to downstream tool
// - HTTP 201 & human_in_loop === true  -> PAUSE: halt & poll /api/approvals before running tool
// - HTTP 403                           -> DENY / KILL: abort tool call and notify SecOps
// - Network error / 5xx                -> GATEWAY UNREACHABLE: fail closed on critical tools
//
// 2) POST-EXECUTION TELEMETRY (optional second node AFTER tool finishes, omits sensitive payloads unless opted in):
// POST ${API_BASE}/api/agent/event -> { "agent_id": "n8n-workflow-001", "task_description": "{{$json.task}}", "tool_used": "n8n_{{$node.name}}", "duration_ms": 420 }`,
  },
  {
    name: "Make.com",
    icon: Cpu,
    level: "No-Code",
    color: "#8b5cf6",
    description: "Add an HTTP module before sensitive steps to gate execution, or after steps to record audit telemetry.",
    code: `// Add an HTTP "Make a request" module BEFORE your critical action:
//
// URL: ${API_BASE}/api/agent/event
// Method: POST
// Headers: x-api-key: vlr_sk_your_org_key   (Bearer vlr_sk_... also accepted)
// Body type: JSON
{
  "agent_id": "make-scenario-001",
  "task_description": "{{1.task}}",
  "tool_used": "make_module",
  "token_cost": 0
}
// Router step:
//   - HTTP 201 & human_in_loop=false -> Execute downstream action
//   - HTTP 201 & human_in_loop=true  -> Route to Approval Queue
//   - HTTP 403 or Gateway Error      -> Abort action`,
  },
  {
    name: "REST API",
    icon: Globe,
    level: "Any",
    color: "#3b82f6",
    description: "Universal REST endpoints — supports both Pre-Execution Gating and Post-Execution Telemetry.",
    code: `# Step 1: Pre-Execution Policy Check (or POST /api/agent/event to gate & audit atomically)
curl -X POST ${API_BASE}/api/policies/evaluate \\
  -H "x-api-key: vlr_sk_your_org_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agent_id": "my-agent-001",
    "tool_used": "payment_gateway",
    "task": "Process customer payment verification",
    "confidence_score": 0.98
  }'
# Response [] -> No rule violations; non-empty list shows action: BLOCK | REQUIRE_APPROVAL | KILL | WARN

# Step 2: Enforce & Record Immutable Audit Event (201 = allowed / HITL pending, 403 = blocked/locked)
curl -X POST ${API_BASE}/api/agent/event \\
  -H "x-api-key: vlr_sk_your_org_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agent_id": "my-agent-001",
    "task_description": "Process customer payment verification",
    "tool_used": "payment_gateway",
    "token_cost": 250,
    "confidence_score": 0.98,
    "compute_cost_usd": 0.003
  }'`,
  },
  {
    name: "AWS Lambda / Bedrock",
    icon: Server,
    level: "Cloud",
    color: "#f59e0b",
    description: "Store vlr_sk_... in AWS Secrets Manager and gate refunds / side-effect tools pre-execution with fail-closed protection.",
    code: `import os
from velyrion import Velyrion, ApprovalRequiredException

v = Velyrion(
    api_url="${API_BASE}",
    api_key=os.environ["VELYRION_API_KEY"],  # From AWS Secrets Manager / SSM
    fail_closed=True,
)

def lambda_handler(event, context):
    # 1. Read-only invoice lookup passes immediately (HTTP 201, human_in_loop=false)
    v.pre_check(agent_id="aws-billing-agent", tool="read_invoice", task="Read invoice #8841")

    # 2. Refund pauses before touching Stripe / ERP until an operator approves in /approvals
    try:
        v.pre_check(agent_id="aws-billing-agent", tool="issue_refund", task="Issue $450 refund")
    except ApprovalRequiredException as pause:
        # Poll status or pass pause.approval_id to Step Functions / SQS:
        v.wait_for_approval(pause.approval_id, poll_interval=2.0, timeout=300.0)
    return execute_refund()`,
  },
  {
    name: "Azure AI Foundry",
    icon: ShieldCheck,
    level: "Cloud",
    color: "#38bdf8",
    description: "Run identical refund and tool-allowlist policies on Azure Functions / AKS with secrets in Azure Key Vault.",
    code: `import os
from velyrion import Velyrion, ApprovalRequiredException

v = Velyrion(
    api_url="${API_BASE}",
    api_key=os.environ["VELYRION_API_KEY"],  # Key Vault reference
    fail_closed=True,
)

# Uses the exact same org policies & audit hash chain as your AWS agents
def handle_refund(invoice_id: str, amount_usd: float, execute_refund):
    idempotency_key = f"azure-refund-{invoice_id}"
    try:
        v.pre_check(
            agent_id="azure-support-agent",
            tool="issue_refund",
            task=f"Issue \${amount_usd:.2f} refund on {invoice_id} [req:{idempotency_key}]",
        )
    except ApprovalRequiredException as pause:
        # Pause & wait for operator decision in /approvals (or Durable external event)
        decision = v.wait_for_approval(pause.approval_id, poll_interval=2.0, timeout=300.0)
        if not decision.get("approved"):
            raise RuntimeError(f"Refund rejected/expired: {decision}")
    # Execute exactly once using your ERP/Stripe idempotency_key
    return execute_refund(invoice_id=invoice_id, idempotency_key=idempotency_key)`,
  },
  {
    name: "GCP Vertex AI / Cloud Run",
    icon: Globe,
    level: "Cloud",
    color: "#22c55e",
    description: "Govern Vertex AI and Cloud Run agents using GCP Secret Manager or GCP Service Account OIDC federation.",
    code: `import os
from velyrion import Velyrion

v = Velyrion(
    api_url="${API_BASE}",
    api_key=os.environ["VELYRION_API_KEY"],  # Secret Manager env var
    fail_closed=True,
)

res = v.pre_check(
    agent_id="gcp-data-analyst",
    tool="bigquery_read",
    task="Query anonymized invoice totals for Q4 reconciliation",
)`,
  },
  {
    name: "Workload OIDC (Zero Keys)",
    icon: Terminal,
    level: "Cloud",
    color: "#a855f7",
    description: "Passwordless token exchange for Kubernetes / AWS / Azure / GCP OIDC workloads — zero long-lived vlr_sk_ secrets.",
    code: `from velyrion import Velyrion

# Configure issuer + JWKS once in Settings -> API Keys & Access
v = Velyrion(api_url="${API_BASE}", fail_closed=True)
short_lived_jwt = v.exchange_workload_token(
    org_slug="your-org-slug",
    assertion=open("/var/run/secrets/kubernetes.io/serviceaccount/token").read().strip(),
)

# Now pre_check / call_mcp_tool authenticate via 15-minute workload JWT
v.pre_check(agent_id="onprem-treasury-bot", tool="ledger_read", task="Verify balance")`,
  },
  {
    name: "TypeScript SDK",
    icon: Code,
    level: "Code",
    color: "#06b6d4",
    description: "Node 20+ / Edge @velyrion/sdk with fail-closed preCheck, HITL polling, MCP proxy, and offline Ed25519 verification.",
    code: `import { Velyrion, ApprovalRequiredError } from "@velyrion/sdk";

const v = new Velyrion({ apiUrl: "${API_BASE}", apiKey: process.env.VELYRION_API_KEY!, failClosed: true });

try {
  await v.preCheck({ agentId: "aws-billing-agent", tool: "issue_refund", task: "Issue $450 refund" });
} catch (err) {
  if (err instanceof ApprovalRequiredError && err.approvalId) {
    await v.waitForApproval(err.approvalId);
  } else {
    throw err;
  }
}`,
  },
  {
    name: "Outbound Webhook",
    icon: WebhookIcon,
    level: "Any",
    color: "#f97316",
    description: "Fire-and-forget JSON POST from Zapier, webhook relays, or edge serverless workers.",
    code: `// From any HTTP client or webhook trigger, POST to:
// ${API_BASE}/api/agent/event
//
// Required fields:
//   agent_id (string) — registered agent identifier
//   task_description (string) — operation performed
//   tool_used (string) — tool or service invoked
//
// Optional fields:
//   token_cost (int) — tokens consumed
//   compute_cost_usd (float) — cost in USD
//   confidence_score (float) — 0.0 to 1.0`,
  },
];

export default function ConnectPage() {
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState("All");
  const [copied, setCopied] = useState(false);

  const filteredPlatforms = filter === "All" ? PLATFORMS : PLATFORMS.filter(p => p.level === filter);

  const copyCode = () => {
    navigator.clipboard.writeText(PLATFORMS[selected].code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const SelectedIcon = PLATFORMS[selected].icon;

  return (
    <div className="cn-page">
      <div className="cn-header">
        <div>
          <h1 className="cn-title">Universal Agent Connector</h1>
          <p className="cn-subtitle">Integrate any AI agent runtime — from visual automation workflows to Python SDK and REST APIs</p>
        </div>
      </div>

      {/* Filter */}
      <div className="cn-filters">
        {["All", "Cloud", "Code", "No-Code", "Any"].map(f => (
          <button
            key={f}
            className={`cn-filter-btn ${filter === f ? "active" : ""}`}
            onClick={() => {
              setFilter(f);
              const nextFiltered = f === "All" ? PLATFORMS : PLATFORMS.filter(p => p.level === f);
              const nextIdx = nextFiltered.length > 0 ? PLATFORMS.indexOf(nextFiltered[0]) : 0;
              setSelected(nextIdx >= 0 ? nextIdx : 0);
              setCopied(false);
            }}
          >
            {f === "All" ? "All Integrations" : f === "Cloud" ? "AWS / Azure / GCP" : f === "Code" ? "Code SDKs" : f === "No-Code" ? "No-Code Platforms" : "Universal APIs"}
          </button>
        ))}
      </div>

      {/* Credential & Enforcement Mode Banner */}
      <div className="card" style={{ padding: "14px 18px", marginBottom: 20, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--accent-cyan)", letterSpacing: "0.05em", marginBottom: 4 }}>
            Accepted Agent Credentials
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            Pass your org secret key via <code>x-api-key: vlr_sk_...</code> (recommended) or <code>Authorization: Bearer vlr_sk_...</code>. Both headers authenticate identically on <code>/api/agent/event</code> and <code>/api/policies/evaluate</code>.
          </p>
        </div>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--accent-green)", letterSpacing: "0.05em", marginBottom: 4 }}>
            Enforcement vs. Telemetry Modes
          </div>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            <strong>Pre-Execution Gate:</strong> Call <code>POST /api/agent/event</code> before invoking a downstream tool; run the tool only on HTTP <code>201</code> with <code>human_in_loop: false</code>, pause on <code>human_in_loop: true</code>, and abort on HTTP <code>403</code> or unreachable gateway (fail-closed). <strong>Post-Execution Reporting:</strong> Log completed actions without blocking downstream flow.
          </p>
        </div>
      </div>

      {/* Main Grid */}
      <div className="cn-main">
        {/* Platform List */}
        <div className="cn-platform-list">
          {filteredPlatforms.map((p, i) => {
            const Icon = p.icon;
            const isSel = selected === PLATFORMS.indexOf(p);
            return (
              <button
                key={p.name}
                className={`cn-platform-card ${isSel ? "active" : ""}`}
                onClick={() => setSelected(PLATFORMS.indexOf(p))}
              >
                <div style={{ width: 32, height: 32, borderRadius: 6, background: "var(--bg-secondary)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Icon style={{ width: 16, height: 16, color: p.color }} />
                </div>
                <div className="cn-platform-info">
                  <span className="cn-platform-name">{p.name}</span>
                  <span className="cn-platform-level" style={{ color: p.color }}>{p.level}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Code Viewer */}
        <div className="cn-code-panel">
          <div className="cn-code-top">
            <div>
              <div className="cn-code-platform-name" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <SelectedIcon style={{ width: 22, height: 22, color: PLATFORMS[selected].color }} />
                <span>{PLATFORMS[selected].name}</span>
              </div>
              <p className="cn-code-desc">{PLATFORMS[selected].description}</p>
            </div>
            <button
              className="btn btn-primary btn-sm"
              onClick={copyCode}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
            >
              {copied ? <Check style={{ width: 14, height: 14 }} /> : <Copy style={{ width: 14, height: 14 }} />}
              <span>{copied ? "Copied!" : "Copy Snippet"}</span>
            </button>
          </div>
          <div className="lp-code-block" style={{ borderRadius: 12 }}>
            <div className="lp-code-header">
              <span className="lp-code-dots"><span /><span /><span /></span>
              <span className="lp-code-filename">{PLATFORMS[selected].name} Setup</span>
            </div>
            <pre className="lp-code-content"><code>{PLATFORMS[selected].code}</code></pre>
          </div>
        </div>
      </div>

      {/* API Reference */}
      <div className="cn-api-ref">
        <h2 className="cn-section-title">Telemetry Ingestion Endpoint</h2>
        <div className="cn-endpoint-card">
          <div className="cn-endpoint-method">POST</div>
          <code className="cn-endpoint-url">{API_BASE}/api/agent/event</code>
        </div>
        <div className="cn-fields-grid">
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">agent_id</span>
              <span className="cn-field-type">string</span>
              <span className="cn-field-req">required</span>
            </div>
            <p className="cn-field-desc">Unique identifier for your registered agent</p>
          </div>
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">task_description</span>
              <span className="cn-field-type">string</span>
              <span className="cn-field-req">required</span>
            </div>
            <p className="cn-field-desc">Semantic description of the autonomous action</p>
          </div>
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">tool_used</span>
              <span className="cn-field-type">string</span>
              <span className="cn-field-req">required</span>
            </div>
            <p className="cn-field-desc">API or tool invoked during execution</p>
          </div>
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">token_cost</span>
              <span className="cn-field-type">integer</span>
              <span className="cn-field-opt">optional</span>
            </div>
            <p className="cn-field-desc">Total prompt and completion tokens consumed</p>
          </div>
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">compute_cost_usd</span>
              <span className="cn-field-type">float</span>
              <span className="cn-field-opt">optional</span>
            </div>
            <p className="cn-field-desc">Incurred inference cost in USD</p>
          </div>
          <div className="cn-field">
            <div className="cn-field-header">
              <span className="cn-field-name">confidence_score</span>
              <span className="cn-field-type">float</span>
              <span className="cn-field-opt">optional</span>
            </div>
            <p className="cn-field-desc">Agent self-reported confidence metric (0.0 to 1.0)</p>
          </div>
        </div>
      </div>
    </div>
  );
}
