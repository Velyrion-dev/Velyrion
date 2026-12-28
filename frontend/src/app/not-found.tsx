import Link from "next/link";
import PublicShell from "@/components/PublicShell";

export default function NotFound() {
  return (
    <PublicShell>
      <main
        style={{
          maxWidth: 640,
          margin: "0 auto",
          padding: "96px 24px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "inline-block",
            padding: "4px 12px",
            borderRadius: 999,
            background: "rgba(59, 130, 246, 0.12)",
            border: "1px solid rgba(59, 130, 246, 0.25)",
            color: "#60a5fa",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.08em",
            marginBottom: 20,
          }}
        >
          ERROR 404
        </div>
        <h1 style={{ fontSize: 36, fontWeight: 800, margin: "0 0 14px", letterSpacing: "-0.5px" }}>
          Page not found
        </h1>
        <p style={{ fontSize: 15, color: "var(--text-secondary)", lineHeight: 1.65, margin: "0 0 32px" }}>
          The route you requested does not exist or may have moved. Head back to the overview or jump straight into the API reference.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <Link href="/" className="btn btn-primary btn-lg">
            ← Back to Home
          </Link>
          <Link href="/docs" className="btn btn-ghost btn-lg">
            Explore API Docs
          </Link>
        </div>
      </main>
    </PublicShell>
  );
}
