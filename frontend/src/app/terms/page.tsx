import Link from "next/link";
import PublicShell from "@/components/PublicShell";

export default function TermsPage() {
  return (
    <PublicShell>
      <main className="legal-main">
        <div className="legal-header">
          <div>
            <p className="legal-eyebrow" style={{ color: "var(--accent-purple)" }}>
              Velyrion Legal
            </p>
            <h1>Terms of Service</h1>
            <p className="legal-subtitle">Last updated: December 2026</p>
          </div>
          <Link href="/" className="btn btn-secondary btn-sm legal-back-btn">
            ← Back to Home
          </Link>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>1. Service Scope &amp; Integration Responsibility</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Velyrion provides pre-execution policy evaluation, audit logging, anomaly monitoring, and human-in-the-loop approval workflows. Customers remain responsible for configuring fail-closed vs. fail-open handling in downstream orchestrators and agents for unreachable gateway conditions.
            </p>
          </section>

          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>2. Organization Isolation &amp; Credentials</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              Customers must safeguard organization API keys (<code>vlr_sk_...</code>) and enforce appropriate Admin, Operator, and Viewer role assignments across team members.
            </p>
          </section>

          <section className="card" style={{ padding: 24 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>3. Compliance Assessments</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14, lineHeight: 1.75 }}>
              In-app regulatory dashboards summarize telemetry and configured platform controls in your workspace and do not substitute for independent third-party SOC 2, HIPAA, GDPR, or EU AI Act legal attestation.
            </p>
          </section>
        </div>

        <div className="legal-crosslinks">
          <Link href="/privacy" className="legal-crosslink-card">
            Privacy &amp; Retention Matrix →
          </Link>
          <Link href="/security" className="legal-crosslink-card">
            Security &amp; SLA Scope →
          </Link>
          <Link href="/docs" className="legal-crosslink-card">
            API Reference →
          </Link>
        </div>
      </main>
    </PublicShell>
  );
}
