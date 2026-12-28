import Link from "next/link";

export default function SecurityPage() {
  return (
    <main className="legal-main" style={{ maxWidth: 960, margin: "0 auto", padding: "48px 24px", color: "var(--text-primary)" }}>
      <div style={{ marginBottom: 32, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "var(--accent-green)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Velyrion Security Center
          </p>
          <h1 style={{ margin: "6px 0 8px", fontSize: 30, fontWeight: 800 }}>Architecture, Controls &amp; Enterprise Scope</h1>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14 }}>
            Transparent boundary between built-in platform capabilities and contract-backed Enterprise entitlements.
          </p>
        </div>
        <Link href="/" className="btn btn-secondary btn-sm">← Back to Home</Link>
      </div>

      <div style={{ display: "grid", gap: 20 }}>
        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>1. Cryptographic Audit Ledger</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Every ingested event on <code>POST /api/agent/event</code> is linked sequentially within its organization via SHA-256 hashes (<code>previous_hash</code> -&gt; <code>event_hash</code>). Integrity verification (<code>GET /api/audit/verify</code>) checks linkage across populated events and returns <code>NO_EVIDENCE</code> when an organization has 0 events.
          </p>
        </section>

        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>2. Authentication, RBAC &amp; SSO Scope</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Standard workspaces support JWT email/password authentication, Google OAuth SSO, per-organization <code>vlr_sk_...</code> API keys (SHA-256 hashed at rest), and three enforced roles (<strong>Admin</strong>, <strong>Operator</strong>, <strong>Viewer</strong>). Dedicated SAML 2.0 / Okta / SCIM directory sync is provisioned under custom Enterprise contracts.
          </p>
        </section>

        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>3. Service Objectives &amp; Latency Attribution</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Deterministic in-process policy evaluation targets sub-15ms server execution inside the control plane. End-to-end HTTP probe times reported in <Link href="/status" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>System Health</Link> include client network RTT and multi-tenant database queries. The 99.99% uptime SLA applies strictly to dedicated Enterprise deployments with contracted HA architecture — not Starter/Free sandbox instances.
          </p>
        </section>

        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>4. Private Cloud / Self-Hosted VPC Deployment</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Velyrion ships containerized FastAPI and Next.js services compatible with customer VPCs (AWS, GCP, Azure) and Neon/PostgreSQL backends so sensitive telemetry can remain inside private network boundaries.
          </p>
        </section>
      </div>

      <div style={{ display: "flex", gap: 16, fontSize: 13, marginTop: 24 }}>
        <Link href="/privacy" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Privacy &amp; Retention Matrix →</Link>
        <Link href="/terms" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Terms of Service →</Link>
      </div>
    </main>
  );
}
