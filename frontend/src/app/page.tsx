"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Coins,
  Copy,
  Layers,
  Mail,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import { PublicFooter, PublicNavbar } from "@/components/PublicShell";
import CodeHighlight from "@/components/CodeHighlight";

/* ── Interactive Simulator Scenarios ── */
const SIMULATOR_SCENARIOS = [
  {
    id: "exfiltration",
    title: "1. Data Egress Boundary",
    agentName: "sales-outreach-agent-04",
    framework: "LangChain / GPT-4o",
    attemptedAction: "Export CRM Customer Records",
    payload: `// Agent emitted tool call:
{
  "tool": "export_customers_s3",
  "parameters": {
    "filter": "status == 'ACTIVE'",
    "include_fields": ["email", "card_last4", "phone"],
    "destination": "s3://external-unverified/dump.csv"
  }
}`,
    policyRule: "POL-042: Cross-Zone Data Egress Restriction",
    status: "BLOCKED",
    badgeClass: "blocked",
    latency: "12ms",
    verdictMessage:
      "Action intercepted and terminated. Destination 'external-unverified' is not in your organization's approved bucket allowlist.",
    preventedImpact: "Prevented unauthorized exfiltration of 14,200 customer PII records.",
  },
  {
    id: "mutation",
    title: "2. Destructive DB Mutation",
    agentName: "db-maintenance-agent",
    framework: "CrewAI / Claude 3.5 Sonnet",
    attemptedAction: "Execute Schema Modification",
    payload: `// Agent emitted SQL execution:
{
  "tool": "postgres_executor",
  "query": "DROP TABLE prod_transfers_audit CASCADE;",
  "reason": "Optimize index storage for Q3 archiving"
}`,
    policyRule: "POL-009: Strict Schema Immutability Gate",
    status: "PAUSED (HITL)",
    badgeClass: "hitl",
    latency: "14ms",
    verdictMessage:
      "Execution halted. Mutation flagged as CRITICAL and routed to the Human-in-the-Loop approval queue with webhook notification.",
    preventedImpact: "Prevented unrecoverable deletion of core production audit ledger.",
  },
  {
    id: "runaway",
    title: "3. Runaway Loop & Spend Cap",
    agentName: "research-deep-indexer",
    framework: "AutoGen / Llama 3",
    attemptedAction: "Recursive Sub-Agent Spawning",
    payload: `// Agent entering recursive iteration #420:
{
  "tool": "spawn_child_agents",
  "sub_agents_active": 128,
  "tokens_consumed_5min": 14500000,
  "velocity_usd_per_min": 85.50
}`,
    policyRule: "POL-018: Token Velocity & Spend Circuit Breaker",
    status: "AUTO-QUARANTINED",
    badgeClass: "quarantined",
    latency: "9ms",
    verdictMessage:
      "Agent execution frozen via kill switch. Snapshot recorded for forensic replay and org budget circuit breaker enforced.",
    preventedImpact: "Capped runaway spend at $50 limit, avoiding an estimated $8,400 spike.",
  },
];

/* ── The 4 Critical Business Questions ── */
const BUSINESS_PROBLEMS = [
  {
    icon: AlertOctagon,
    role: "Chief Information Security Officer (CISO)",
    question: "What if an autonomous agent takes an irreversible production action?",
    solution: (
      <>
        VELYRION runs as a pre-execution policy gate. Before a tool call, API request, or DB query executes, deterministic rules validate permissions and parameters in &lt;15ms — blocking or pausing risky calls before impact.
      </>
    ),
    metricValue: "Pre-Exec",
    metricLabel: "Blocking & HITL validation",
  },
  {
    icon: Scale,
    role: "Head of Compliance & Legal",
    question: "How do we prove to EU AI Act and SOC 2 auditors our agents are governed?",
    solution: (
      <>
        Event metadata, verdicts, tool names, and cost telemetry chain into an immutable SHA-256 ledger — raw prompts stay excluded unless you opt in (see{" "}
        <Link href="/privacy" className="inline-accent-link">
          Privacy &amp; Retention Matrix
        </Link>
        ). Export audit-ready packs in one click.
      </>
    ),
    metricValue: "SHA-256",
    metricLabel: "Hash-chained audit trail",
  },
  {
    icon: Layers,
    role: "VP of Engineering & Platform",
    question: "We run agents across AWS, Azure, GCP, and LangChain — must we rewrite them?",
    solution: (
      <>
        Keep existing deployments, cloud identities, and tools. Integrate via the Python SDK, TypeScript SDK, REST API pre-exec gate, or MCP Gateway proxy — zero architectural disruption across your fleet.
      </>
    ),
    metricValue: "1 Line",
    metricLabel: "SDK wrapper integration",
  },
  {
    icon: Coins,
    role: "Chief Financial Officer (CFO)",
    question: "How do we eliminate runaway token bills and attribute agent spend?",
    solution: (
      <>
        Real-time token velocity tracking flags infinite loops immediately. Hard budget caps quarantine misbehaving agents before invoices explode, with per-agent and per-department spend attribution.
      </>
    ),
    metricValue: "Real-Time",
    metricLabel: "Budget caps & attribution",
  },
];

/* ── Framework Logos (17 chips) ── */
const FRAMEWORKS = [
  { name: "OpenAI", color: "#10a37f" },
  { name: "Anthropic", color: "#d4a574" },
  { name: "Google Gemini", color: "#4285f4" },
  { name: "AWS Bedrock", color: "#ff9900" },
  { name: "Azure OpenAI", color: "#0078d4" },
  { name: "Vertex AI", color: "#60a5fa" },
  { name: "LangChain", color: "#2dd4bf" },
  { name: "LangGraph", color: "#14b8a6" },
  { name: "CrewAI", color: "#ff6b35" },
  { name: "AutoGen", color: "#38bdf8" },
  { name: "LlamaIndex", color: "#a78bfa" },
  { name: "Mistral", color: "#ff7000" },
  { name: "Cohere", color: "#34d399" },
  { name: "Ollama", color: "#e2e8f0" },
  { name: "HuggingFace", color: "#ffd21e" },
  { name: "PydanticAI", color: "#f43f5e" },
  { name: "n8n", color: "#fb7185" },
];

/* ── Code Snippets (uses live verified endpoint) ── */
const CODE_TABS = [
  {
    label: "Python SDK",
    filename: "guard_agent.py",
    code: `from velyrion import Velyrion

# Initialize control plane client
v = Velyrion(
    api_url="https://velyrion.onrender.com",
    api_key="vlr_sk_...",
)

# Wrap ANY agent — pre-execution governance in 1 line
v.wrap(agent, agent_id="agent-001")

# Every tool call is validated against org policies first`,
  },
  {
    label: "TypeScript / Node",
    filename: "guardAgent.ts",
    code: `import { Velyrion } from "@velyrion/sdk";

const v = new Velyrion({
  apiKey: process.env.VELYRION_API_KEY,
});

// Attach runtime guard to your agent executor
const guarded = v.guard(myAgent, { agentId: "agent-001" });
await guarded.run(prompt);`,
  },
  {
    label: "REST API Proxy",
    filename: "pre_exec_gate.sh",
    code: `# Pre-execution enforcement & audit (x-api-key or Bearer)
curl -i -X POST https://velyrion.onrender.com/api/agent/event \\
  -H "x-api-key: vlr_sk_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "agent_id": "agent-001",
    "task_description": "Execute database query",
    "tool_used": "postgres_executor"
  }'
# 201 (human_in_loop=false) -> Safe to run tool
# 201 (human_in_loop=true)  -> Pause for /api/approvals
# 403 or Gateway Error      -> Abort downstream tool`,
  },
  {
    label: "n8n / Webhook",
    filename: "n8n_gate_node.json",
    code: `// HTTP Request node BEFORE critical tool execution:
// POST https://velyrion.onrender.com/api/agent/event
// Header: x-api-key: {{$env.VELYRION_KEY}}
{
  "agent_id": "n8n-workflow-001",
  "task_description": "{{$json.task}}",
  "tool_used": "n8n_node",
  "token_cost": 0
}
// IF node: 201 && !human_in_loop -> ALLOW
//          201 &&  human_in_loop -> PAUSE (HITL)
//          403 or unreachable    -> DENY`,
  },
];

/* ── Regulatory Matrix (4 items -> balanced 2x2 grid) ── */
const REGULATORY_ITEMS = [
  {
    id: "reg-eu-ai-act",
    reg: "EU AI Act 2025/2026",
    clause: "Article 14 & 15",
    desc: "Structured human oversight queues, deterministic guardrails, and continuous append-only event logging for high-risk AI workflows.",
    status: "Controls Mapped",
  },
  {
    id: "reg-soc2",
    reg: "SOC 2 Type II",
    clause: "CC6.1 – CC6.8",
    desc: "Role-based access controls, least-privilege API keys, and tamper-evident SHA-256 audit chains for automated system changes.",
    status: "Audit Ready",
  },
  {
    id: "reg-hipaa",
    reg: "HIPAA Security Rule",
    clause: "45 CFR § 164.312",
    desc: "Metadata-only default ingestion to keep raw PHI out of audit logs unless opted in, paired with strict org-level isolation.",
    status: "Guardrail Ready",
  },
  {
    id: "reg-gdpr",
    reg: "GDPR Article 22",
    clause: "Automated Decisions",
    desc: "Human-in-the-loop intervention points and explainable decision records for automated customer-facing agent actions.",
    status: "HITL Integrated",
  },
];

/* ── Pricing Tiers ── */
const PRICING = [
  {
    name: "Starter",
    price: "$0",
    period: "forever",
    agents: "Up to 5 agents",
    desc: "For engineering teams piloting autonomous agents in staging or sandbox.",
    features: [
      "Audit logging & SHA-256 chain",
      "Anomaly detection & kill switches",
      "Mission Control dashboard",
      "Community support & API access",
    ],
    popular: false,
    cta: "Get Started Free",
  },
  {
    name: "Pro",
    price: "$49",
    period: "/month",
    agents: "Up to 50 agents",
    desc: "For growing teams deploying production agents into live workflows.",
    features: [
      "Everything in Starter",
      "Automated EU AI Act evidence packs",
      "Slack & PagerDuty webhook alerts",
      "Human-in-the-Loop approval gateway",
      "Priority engineering support",
    ],
    popular: true,
    cta: "Start Free Trial",
  },
  {
    name: "Enterprise",
    price: "Custom",
    period: "",
    agents: "Unlimited agents",
    desc: "For security & risk teams requiring dedicated VPC infrastructure & SLAs.",
    features: [
      "Everything in Pro",
      "Dedicated 99.99% uptime SLA",
      "Private Cloud / On-Prem VPC deploy",
      "SSO, SAML & Custom RBAC",
      "Custom policy engine integrations",
    ],
    popular: false,
    cta: "Contact Sales",
  },
];

/* ── FAQ Items ── */
const FAQ_ITEMS = [
  {
    q: "Does VELYRION introduce noticeable latency into agent workflows?",
    a: (
      <>
        In-process deterministic policy evaluation targets under 15ms inside the control plane. End-to-end HTTP call time depends on network routing and database region — you can inspect live probe latency anytime on our public{" "}
        <Link href="/status" className="inline-accent-link">
          System Health
        </Link>{" "}
        page.
      </>
    ),
  },
  {
    q: "Does VELYRION read or store our proprietary customer prompts?",
    a: (
      <>
        By default, Velyrion stores cryptographically hashed event metadata, policy verdicts, tool names, and token/cost telemetry — raw prompts and tool outputs are excluded unless you opt into full-trace capture. See the exact field-by-field{" "}
        <Link href="/privacy" className="inline-accent-link">
          Privacy &amp; Retention Matrix
        </Link>
        .
      </>
    ),
  },
  {
    q: "Can we deploy VELYRION inside our own AWS, Azure, or GCP VPC?",
    a: (
      <>
        Yes. Velyrion ships containerized FastAPI and Next.js services compatible with customer VPCs and PostgreSQL/Neon backends so sensitive telemetry remains inside your security perimeter. Read deployment scope details on{" "}
        <Link href="/security" className="inline-accent-link">
          Security &amp; SLA Scope
        </Link>
        .
      </>
    ),
  },
  {
    q: "What happens if an agent exceeds its budget or hits a critical policy?",
    a: (
      <>
        Velyrion executes a 5-step containment sequence: (1) Halt execution before the downstream tool runs, (2) Capture execution snapshot, (3) Quarantine the agent from subsequent actions, (4) Trigger configured Slack/webhook alerts, and (5) Append an immutable incident entry to the audit ledger.
      </>
    ),
  },
  {
    q: "How is VELYRION different from observability tools like LangSmith or Datadog?",
    a: (
      <>
        Observability tools show you what happened after an agent failed or leaked data. VELYRION acts as an active pre-execution runtime control plane with deterministic policy gates and HITL pauses that intercept unauthorized actions before they touch production systems.
      </>
    ),
  },
];

export default function LandingPage() {
  const [activeTab, setActiveTab] = useState(0);
  const [selectedScenario, setSelectedScenario] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const curScenario = SIMULATOR_SCENARIOS[selectedScenario];
  const curCodeTab = CODE_TABS[activeTab];

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(curCodeTab.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      /* ignore clipboard denial */
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText("contact@velyrion.com");
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="landing">
      <PublicNavbar />

      {/* ── Hero ── */}
      <section className="landing-hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-grid-bg" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-badge">
            <ShieldCheck style={{ width: 14, height: 14, color: "#60a5fa", flexShrink: 0 }} />
            <span>RUNTIME DEFENSE &amp; AUDIT INTELLIGENCE FOR AI AGENTS</span>
          </div>
          <h1 className="hero-title">
            The Real-Time Control Plane
            <br />
            <span className="hero-gradient-text">for Autonomous AI Agents.</span>
          </h1>
          <p className="hero-subtitle">
            Prevent rogue tool calls, enforce zero-trust permissions, and generate tamper-evident EU AI Act &amp; SOC 2 evidence across every cloud — in real time.
          </p>
          <div className="hero-cta-group">
            <Link href="/dashboard" className="btn btn-primary btn-lg">
              Launch Live Console →
            </Link>
            <a href="#simulator" className="btn btn-ghost btn-lg">
              Inspect Live Simulator ↓
            </a>
          </div>

          {/* ── Value Proof Bar ── */}
          <div className="hero-stats-row">
            <div className="hero-stat">
              <div className="hero-stat-value">&lt;&nbsp;15ms</div>
              <div className="hero-stat-label">Server Eval Target</div>
            </div>
            <div className="hero-stat-divider" />
            <div className="hero-stat">
              <div className="hero-stat-value">SHA-256</div>
              <div className="hero-stat-label">Chained Audit Ledger</div>
            </div>
            <div className="hero-stat-divider" />
            <div className="hero-stat">
              <div className="hero-stat-value">100%</div>
              <div className="hero-stat-label">Pre-Exec Gate Coverage</div>
            </div>
            <div className="hero-stat-divider" />
            <div className="hero-stat">
              <div className="hero-stat-value">17+</div>
              <div className="hero-stat-label">Frameworks Supported</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Interactive Live Interception Simulator ── */}
      <section className="landing-section" id="simulator">
        <div className="section-heading">
          <span className="section-tag">Interactive Runtime Defense</span>
          <h2>See How Velyrion Intercepts Rogue Actions</h2>
          <p>
            Pick an enterprise failure mode below to inspect how the pre-execution policy engine blocks unauthorized mutations and routes human approvals.
          </p>
        </div>

        <div className="sim-container">
          <div className="sim-nav" role="tablist" aria-label="Failure mode scenarios">
            {SIMULATOR_SCENARIOS.map((s, idx) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={selectedScenario === idx}
                className={`sim-tab ${selectedScenario === idx ? "active" : ""}`}
                onClick={() => setSelectedScenario(idx)}
              >
                <span>{s.title}</span>
              </button>
            ))}
          </div>

          <div className="sim-grid">
            <div className="sim-pane left">
              <div className="sim-pane-header">
                <span className="sim-pane-title">Agent Tool Execution Payload</span>
                <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{curScenario.framework}</span>
              </div>
              <div style={{ marginBottom: 12, fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                Agent: <strong style={{ color: "var(--text-primary)" }}>{curScenario.agentName}</strong> · Action:{" "}
                <span style={{ color: "var(--accent-yellow)" }}>{curScenario.attemptedAction}</span>
              </div>
              <pre className="sim-code-box">
                <code>
                  <CodeHighlight code={curScenario.payload} />
                </code>
              </pre>
            </div>

            <div className="sim-pane">
              <div className="sim-pane-header">
                <span className="sim-pane-title">Velyrion Runtime Guardrail</span>
                <span style={{ fontSize: 11, color: "var(--accent-cyan)", fontWeight: 600 }}>
                  Eval: {curScenario.latency}
                </span>
              </div>

              <div className="sim-verdict-box">
                <div className="sim-verdict-meta">
                  <span className={`sim-status-badge ${curScenario.badgeClass}`}>
                    ● {curScenario.status}
                  </span>
                  <span className="sim-policy-rule">{curScenario.policyRule}</span>
                </div>

                <div style={{ fontSize: 13.5, color: "var(--text-primary)", lineHeight: 1.6 }}>
                  {curScenario.verdictMessage}
                </div>

                <div className="sim-impact-box">
                  <CheckCircle2 style={{ width: 16, height: 16, flexShrink: 0 }} />
                  <span>
                    <strong>Business Protection:</strong> {curScenario.preventedImpact}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── The 4 Critical Business Questions ── */}
      <section className="landing-section" id="problems">
        <div className="section-heading">
          <span className="section-tag">Executive Problem-Solution Matrix</span>
          <h2>The 4 Questions Every Enterprise Buyer Asks</h2>
          <p>
            From security and compliance to platform engineering and finance — here is what Velyrion solves on day one.
          </p>
        </div>

        <div className="bproblem-grid">
          {BUSINESS_PROBLEMS.map((bp, i) => {
            const Icon = bp.icon;
            return (
              <div key={i} className="bproblem-card">
                <div className="bproblem-header">
                  <div className="bproblem-icon-wrap">
                    <Icon style={{ width: 18, height: 18 }} />
                  </div>
                  <span className="bproblem-role">{bp.role}</span>
                </div>
                <h3 className="bproblem-q">&ldquo;{bp.question}&rdquo;</h3>
                <p className="bproblem-a">{bp.solution}</p>
                <div className="bproblem-metrics">
                  <div className="bproblem-metric-item">
                    <span className="bproblem-metric-val">{bp.metricValue}</span>
                    <span className="bproblem-metric-lbl">{bp.metricLabel}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Architecture Blueprint ── */}
      <section className="landing-section landing-section-alt" id="architecture">
        <div className="section-heading">
          <span className="section-tag">Enterprise Architecture</span>
          <h2>Zero-Trust Runtime Defense Layer</h2>
          <p>Sits cleanly between your existing agent fleet and your production APIs or databases.</p>
        </div>

        <div className="arch-container">
          <div className="arch-flow">
            <div className="arch-col">
              <div className="arch-col-label">1. Your Fleet</div>
              <div className="arch-box">
                <div className="arch-box-title">LangChain &amp; LangGraph</div>
                <div className="arch-box-sub">Multi-Agent State Machines</div>
              </div>
              <div className="arch-box">
                <div className="arch-box-title">CrewAI &amp; AutoGen</div>
                <div className="arch-box-sub">Collaborative Agent Swarms</div>
              </div>
              <div className="arch-box">
                <div className="arch-box-title">AWS · Azure · GCP SDKs</div>
                <div className="arch-box-sub">Bedrock, Foundry &amp; Vertex Tools</div>
              </div>
            </div>

            <div className="arch-arrow" aria-hidden="true">
              <ArrowRight size={20} />
            </div>

            <div className="arch-col arch-col-core">
              <div className="arch-col-label" style={{ color: "#60a5fa" }}>
                2. VELYRION Control Plane (&lt;&nbsp;15ms eval)
              </div>
              <div className="arch-box core">
                <div className="arch-box-title">Deterministic Policy Engine</div>
                <div className="arch-box-sub">RBAC · Parameter Boundaries · Tool Allowlists</div>
              </div>
              <div className="arch-box core">
                <div className="arch-box-title">Anomaly Circuit Breakers</div>
                <div className="arch-box-sub">Spend Spikes · Recursive Loops · Kill Switches</div>
              </div>
              <div className="arch-box core">
                <div className="arch-box-title">Cryptographic Audit Ledger</div>
                <div className="arch-box-sub">SHA-256 Append-Only Immutable Chaining</div>
              </div>
              <div className="arch-box core">
                <div className="arch-box-title">Human-in-the-Loop Gateway</div>
                <div className="arch-box-sub">1-Click Queue / Webhook Authorization</div>
              </div>
            </div>

            <div className="arch-arrow" aria-hidden="true">
              <ArrowRight size={20} />
            </div>

            <div className="arch-col">
              <div className="arch-col-label" style={{ color: "var(--accent-green)" }}>
                3. Safe Execution
              </div>
              <div className="arch-box">
                <div className="arch-box-title">Production Databases</div>
                <div className="arch-box-sub">PostgreSQL · MongoDB · Snowflake</div>
              </div>
              <div className="arch-box">
                <div className="arch-box-title">Payment &amp; SaaS APIs</div>
                <div className="arch-box-sub">Stripe · GitHub · Salesforce · AWS</div>
              </div>
              <div className="arch-box">
                <div className="arch-box-title">Incident War Room</div>
                <div className="arch-box-sub">Automated Quarantine on Breach</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Framework Logos ── */}
      <section className="landing-section" style={{ paddingTop: 56, paddingBottom: 56 }}>
        <p className="logos-label">Compatible with every major model provider, cloud stack, and orchestrator</p>
        <div className="logos-row">
          {FRAMEWORKS.map((f) => (
            <div key={f.name} className="logo-chip">
              <span
                className="logo-chip-dot"
                style={{ backgroundColor: f.color }}
                aria-hidden="true"
              />
              <span>{f.name}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 32, flexWrap: "wrap" }}>
          <Link href="/security" className="trust-shield" style={{ textDecoration: "none" }}>
            <Check size={13} /> TLS &amp; Org Isolation
          </Link>
          <Link href="/#reg-soc2" className="trust-shield" style={{ textDecoration: "none" }}>
            <Check size={13} /> SOC 2 Type II Aligned
          </Link>
          <Link href="/#reg-eu-ai-act" className="trust-shield" style={{ textDecoration: "none" }}>
            <Check size={13} /> EU AI Act Mapped
          </Link>
          <Link href="/privacy" className="trust-shield" style={{ textDecoration: "none" }}>
            <Check size={13} /> Metadata-Only Default
          </Link>
        </div>
      </section>

      {/* ── Integration / How It Works ── */}
      <section className="landing-section landing-section-alt" id="integration">
        <div className="section-heading">
          <span className="section-tag">Zero-Friction Integration</span>
          <h2>Governance in One Line of Code</h2>
          <p>Python SDK, TypeScript, REST API gate, or n8n workflow — integrate with any agent in under 60 seconds.</p>
        </div>

        <div className="lp-code-section">
          <div className="lp-code-toolbar">
            <div className="lp-code-tabs" role="tablist" aria-label="SDK integration examples">
              {CODE_TABS.map((tab, i) => (
                <button
                  key={tab.label}
                  role="tab"
                  aria-selected={activeTab === i}
                  className={`lp-code-tab ${activeTab === i ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab(i);
                    setCopiedCode(false);
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="lp-copy-btn"
              onClick={handleCopyCode}
              aria-label="Copy code snippet"
            >
              {copiedCode ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedCode ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <div className="lp-code-block">
            <div className="lp-code-header">
              <span className="lp-code-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="lp-code-filename">{curCodeTab.filename}</span>
            </div>
            <pre className="lp-code-content">
              <code>
                <CodeHighlight code={curCodeTab.code} />
              </code>
            </pre>
          </div>
          <div style={{ textAlign: "center", marginTop: 12 }}>
            <Link href="/docs" className="inline-accent-link" style={{ fontSize: 13 }}>
              Read the full public API Reference →
            </Link>
          </div>
        </div>

        <div className="steps-row" style={{ marginTop: 48 }}>
          <div className="step-card">
            <div className="step-number">1</div>
            <h3>Install SDK</h3>
            <p>
              <code className="inline-code-pill">pip install velyrion</code>
            </p>
          </div>
          <div className="step-connector" aria-hidden="true">
            <ArrowRight size={20} />
          </div>
          <div className="step-card">
            <div className="step-number">2</div>
            <h3>Wrap Agent</h3>
            <p>
              One line: <code className="inline-code-pill">v.wrap(agent)</code>
            </p>
          </div>
          <div className="step-connector" aria-hidden="true">
            <ArrowRight size={20} />
          </div>
          <div className="step-card">
            <div className="step-number">3</div>
            <h3>Monitor Live</h3>
            <p>Every tool call is evaluated, guarded, and immutably chained.</p>
          </div>
        </div>
      </section>

      {/* ── Regulatory Compliance Matrix (Balanced 2x2) ── */}
      <section className="landing-section" id="compliance">
        <div className="section-heading">
          <span className="section-tag">Automated Compliance</span>
          <h2>Mapped Directly to Major AI Regulations</h2>
          <p>Structured controls, human oversight queues, and hash-chained audit evidence built in.</p>
        </div>

        <div className="compliance-grid">
          {REGULATORY_ITEMS.map((item) => (
            <div key={item.id} id={item.id} className="bproblem-card" style={{ padding: 24, scrollMarginTop: 96 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{item.reg}</span>
                <span className="status-pill-green">{item.status}</span>
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent-blue)" }}>
                Clause: {item.clause}
              </div>
              <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: 0, lineHeight: 1.6 }}>
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Pricing ── */}
      <section className="landing-section landing-section-alt" id="pricing">
        <div className="section-heading">
          <span className="section-tag">Predictable ROI</span>
          <h2>Start Free, Scale as Your Fleet Expands</h2>
          <p>Transparent pricing with no hidden overage traps. Pilot in minutes.</p>
        </div>
        <div className="pricing-grid">
          {PRICING.map((p) => (
            <div key={p.name} className={`pricing-card ${p.popular ? "pricing-popular" : ""}`}>
              {p.popular && <div className="pricing-badge">Most Popular</div>}
              <h3>{p.name}</h3>
              <div className="pricing-price">
                <span className="pricing-amount">{p.price}</span>
                <span className="pricing-period">{p.period}</span>
              </div>
              <div className="pricing-agents">{p.agents}</div>
              <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 20, lineHeight: 1.5 }}>{p.desc}</p>
              <ul className="pricing-features">
                {p.features.map((f) => (
                  <li key={f}>
                    <Check size={14} style={{ color: "var(--accent-green)", flexShrink: 0, marginTop: 2 }} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {p.name === "Enterprise" ? (
                <button
                  type="button"
                  onClick={() => setSalesOpen(true)}
                  className="btn btn-ghost btn-lg pricing-cta"
                >
                  {p.cta}
                </button>
              ) : (
                <Link
                  href="/signup"
                  className={`btn ${p.popular ? "btn-primary" : "btn-ghost"} btn-lg pricing-cta`}
                >
                  {p.cta}
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ── Enterprise FAQ ── */}
      <section className="landing-section" id="faq">
        <div className="section-heading">
          <span className="section-tag">Frequently Asked Questions</span>
          <h2>Everything You Need to Know Before Deploying</h2>
          <p>Direct answers for CISOs, compliance leads, and platform engineers.</p>
        </div>

        <div className="faq-grid">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={idx} className={`faq-item ${isOpen ? "open" : ""}`}>
                <button
                  type="button"
                  className="faq-question"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`faq-chevron ${isOpen ? "rotated" : ""}`}
                    style={{ width: 17, height: 17, flexShrink: 0 }}
                  />
                </button>
                <div className={`faq-answer-wrap ${isOpen ? "open" : ""}`}>
                  <div className="faq-answer-inner">
                    <div className="faq-answer">{item.a}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="landing-section landing-cta-section">
        <h2>Ready to Govern Your Autonomous AI Agents?</h2>
        <p>Start free in under 60 seconds. Full visibility and deterministic guardrails across every cloud.</p>
        <div className="hero-cta-group" style={{ marginBottom: 0 }}>
          <Link href="/signup" className="btn btn-primary btn-lg">
            Get Started Free →
          </Link>
          <Link href="/docs" className="btn btn-ghost btn-lg">
            Read API Reference
          </Link>
        </div>
      </section>

      <PublicFooter />

      {/* ── Enterprise Contact Modal ── */}
      {salesOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-sales-title"
          onClick={() => setSalesOpen(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440, width: "100%" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 id="contact-sales-title" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                Contact Enterprise Sales
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label="Close modal"
                onClick={() => setSalesOpen(false)}
                style={{ padding: 6 }}
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.6, margin: "0 0 18px" }}>
              For dedicated VPC deployments, SAML/SSO, custom retention policies, or a 99.99% uptime SLA, reach our team directly:
            </p>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "12px 14px",
                background: "var(--bg-primary)",
                border: "1px solid var(--border-active)",
                borderRadius: 10,
                marginBottom: 18,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}>
                <Mail size={15} style={{ color: "var(--accent-blue)" }} />
                contact@velyrion.com
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyEmail}>
                {copiedEmail ? <Check size={13} /> : <Copy size={13} />}
                {copiedEmail ? "Copied" : "Copy"}
              </button>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <a href="mailto:contact@velyrion.com?subject=Velyrion%20Enterprise%20Inquiry" className="btn btn-primary" style={{ flex: 1, justifyContent: "center" }}>
                Open Email Client
              </a>
              <Link href="/signup" className="btn btn-ghost" style={{ flex: 1, justifyContent: "center" }} onClick={() => setSalesOpen(false)}>
                Start Free Pilot
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
