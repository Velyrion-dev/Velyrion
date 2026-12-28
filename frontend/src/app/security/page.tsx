import Link from "next/link";
import PublicShell from "@/components/PublicShell";

export default function SecurityPage() {
  return (
    <PublicShell>
      <main className="legal-main">
        <div className="legal-header">
          <div>
            <p className="legal-eyebrow" style={{ color: "var(--accent-green)" }}>
              Velyrion Security Center
            </p>
            <h1>Architecture, Controls &amp; Enterprise Scope</h1>
            <p className="legal-subtitle">
              Transparent boundary between built-in platform capabilities and contract-backed Enterprise entitlements.
            </p>
          </div>
          <Link href="/" className="btn btn-secondary btn-sm legal-back-btn">
            ← Back to Home
          </Link>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>1. Cryptographic Audit Ledger</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Every ingested event on <code>POST /api/agent/event</code> is linked sequentially within its organization via SHA-256 hashes (<code>previous_hash</code> → <code>event_hash</code>). Integrity verification (<code>GET /api/audit/verify</code>) checks linkage across populated events and returns <code>NO_EVIDENCE</code> when an organization has 0 events.
            </p>
          </section>

          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>2. Authentication, RBAC &amp; SSO Scope</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Standard workspaces support JWT email/password authentication, Google OAuth SSO, per-organization <code>vlr_sk_...</code> API keys (SHA-256 hashed at rest), and three enforced roles (<strong>Admin</strong>, <strong>Operator</strong>, <strong>Viewer</strong>). Dedicated SAML 2.0 / Okta / SCIM directory sync is provisioned under custom Enterprise contracts.
            </p>
          </section>

          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>3. Service Objectives &amp; Latency Attribution</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Deterministic in-process policy evaluation targets sub-15ms server execution inside the control plane. End-to-end HTTP probe times reported in{" "}
              <Link href="/status" className="inline-accent-link">
                System Health
              </Link>{" "}
              include client network RTT and multi-tenant database queries. The 99.99% uptime SLA applies strictly to dedicated Enterprise deployments with contracted HA architecture — not Starter/Free sandbox instances.
            </p>
          </section>

          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>4. Private Cloud / Self-Hosted VPC Deployment</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Velyrion ships containerized FastAPI and Next.js services compatible with customer VPCs (AWS, GCP, Azure) and Neon/PostgreSQL backends so sensitive telemetry can remain inside private network boundaries.
            </p>
          </section>
        </div>

        <div className="legal-crosslinks">
          <Link href="/privacy" className="legal-crosslink-card">
            Privacy &amp; Retention Matrix →
          </Link>
          <Link href="/terms" className="legal-crosslink-card">
            Terms of Service →
          </Link>
          <Link href="/status" className="legal-crosslink-card">
            System Health →
          </Link>
        </div>
      </main>
    </PublicShell>
  );
}
