import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="legal-main" style={{ maxWidth: 960, margin: "0 auto", padding: "48px 24px", color: "var(--text-primary)" }}>
      <div style={{ marginBottom: 32, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "var(--accent-purple)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Velyrion Legal
          </p>
          <h1 style={{ margin: "6px 0 8px", fontSize: 30, fontWeight: 800 }}>Terms of Service</h1>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14 }}>
            Last updated: December 2026
          </p>
        </div>
        <Link href="/" className="btn btn-secondary btn-sm">← Back to Home</Link>
      </div>

      <div style={{ display: "grid", gap: 20 }}>
        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>1. Service Scope &amp; Integration Responsibility</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Velyrion provides pre-execution policy evaluation, audit logging, anomaly monitoring, and human-in-the-loop approval workflows. Customers remain responsible for configuring fail-closed vs. fail-open handling in downstream orchestrators and agents for unreachable gateway conditions.
          </p>
        </section>

        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>2. Organization Isolation &amp; Credentials</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            Customers must safeguard organization API keys (<code>vlr_sk_...</code>) and enforce appropriate Admin, Operator, and Viewer role assignments across team members.
          </p>
        </section>

        <section className="card" style={{ padding: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>3. Compliance Assessments</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.7 }}>
            In-app regulatory dashboards summarize telemetry and configured platform controls in your workspace and do not substitute for independent third-party SOC 2, HIPAA, GDPR, or EU AI Act legal attestation.
          </p>
        </section>
      </div>

      <div style={{ display: "flex", gap: 16, fontSize: 13, marginTop: 24 }}>
        <Link href="/privacy" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Privacy &amp; Retention Matrix →</Link>
        <Link href="/security" style={{ color: "var(--accent-cyan)", textDecoration: "underline" }}>Security &amp; SLA Scope →</Link>
      </div>
    </main>
  );
}
