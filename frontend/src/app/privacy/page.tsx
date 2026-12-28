import Link from "next/link";

const FIELD_MATRIX = [
  {
    field: "agent_id, tool_used, risk_level",
    collection: "Always collected on /api/agent/event",
    redaction: "Plain identifier / tool name (required for policy matching)",
    storage: "PostgreSQL org-scoped ledger + SHA-256 chain hash",
    retention: "30 days (Starter/Pro) · Custom / Enterprise archive",
    traceMode: "Metadata-only & Full-trace",
  },
  {
    field: "task_description",
    collection: "Collected for rule condition & replay summary",
    redaction: "Avoid passing raw secrets/PII; PII patterns should be masked client-side",
    storage: "Included in canonical SHA-256 event digest",
    retention: "Follows workspace audit retention schedule",
    traceMode: "Metadata-only & Full-trace",
  },
  {
    field: "token_cost, compute_cost_usd, duration_ms, confidence_score",
    collection: "Optional numeric telemetry metrics",
    redaction: "No sensitive content; numeric aggregates only",
    storage: "PostgreSQL metrics & cost optimizer tables",
    retention: "90 days rolled aggregates / workspace lifecycle",
    traceMode: "Metadata-only & Full-trace",
  },
  {
    field: "input_data (prompt / parameters)",
    collection: "Optional — omit in Metadata-only mode",
    redaction: "Omitted by default unless explicitly supplied by caller",
    storage: "Stored only when explicitly sent for replay/forensics opt-in",
    retention: "Purged on workspace deletion or retention expiry",
    traceMode: "Full-trace opt-in only",
  },
  {
    field: "output_data (tool response)",
    collection: "Optional — post-execution reporting only",
    redaction: "Do not include downstream output in pre-exec gates; redact PII before sending",
    storage: "Stored only when explicitly sent by post-exec connector",
    retention: "Purged on workspace deletion or retention expiry",
    traceMode: "Full-trace opt-in only",
  },
];

export default function PrivacyPage() {
  return (
    <main className="legal-main" style={{ maxWidth: 960, margin: "0 auto", padding: "48px 24px", color: "var(--text-primary)" }}>
      <div style={{ marginBottom: 32, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "var(--accent-cyan)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Velyrion Trust &amp; Privacy
          </p>
          <h1 style={{ margin: "6px 0 8px", fontSize: 30, fontWeight: 800 }}>Privacy &amp; Data Retention Matrix</h1>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14 }}>
            Exact specification of what Velyrion collects, hashes, stores, and retains across Metadata-Only and Full-Trace integration modes.
          </p>
        </div>
        <Link href="/" className="btn btn-secondary btn-sm">← Back to Home</Link>
      </div>

      <section className="card" style={{ padding: 24, marginBottom: 24 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>Supported Ingestion Modes</h2>
        <ul style={{ margin: 0, paddingLeft: 20, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
          <li><strong>Default Metadata-Only / Hashed Mode:</strong> Send <code>agent_id</code>, <code>task_description</code> (summary), <code>tool_used</code>, and numeric telemetry without <code>input_data</code> or <code>output_data</code>. Policy evaluation and SHA-256 hash chaining operate without storing raw prompts or LLM completions.</li>
          <li><strong>Explicit Full-Trace Opt-In:</strong> Organizations needing Execution Replay or Forensic payload capture may optionally include redacted <code>input_data</code> / <code>output_data</code> on <code>POST /api/agent/event</code>.</li>
          <li><strong>Deletion &amp; Scoping:</strong> All audit events, agents, policies, and API keys are strictly partitioned by <code>org_id</code> and removed upon agent deletion or workspace termination.</li>
        </ul>
      </section>

      <section className="card" style={{ padding: 24, marginBottom: 24 }}>
        <h2 style={{ margin: "0 0 16px", fontSize: 18 }}>Per-Field Collection &amp; Retention Matrix</h2>
        <div className="data-table-wrapper">
        <table className="data-table" style={{ width: "100%", minWidth: 720 }}>
          <thead>
            <tr>
              <th>Payload Field</th>
              <th>Collection Scope</th>
              <th>Redaction / Handling</th>
              <th>Storage &amp; Digest</th>
              <th>Retention &amp; Deletion</th>
              <th>Mode</th>
            </tr>
          </thead>
          <tbody>
            {FIELD_MATRIX.map((row) => (
              <tr key={row.field}>
                <td className="cell-primary"><code>{row.field}</code></td>
                <td>{row.collection}</td>
                <td>{row.redaction}</td>
                <td>{row.storage}</td>
                <td>{row.retention}</td>
                <td>{row.traceMode}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <div style={{ display: "flex", gap: 16, fontSize: 13 }}>
        <Link href="/security" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Security &amp; SLA Scope →</Link>
        <Link href="/terms" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Terms of Service →</Link>
      </div>
    </main>
  );
}
