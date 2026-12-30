"use client";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import Sidebar from "./Sidebar";
import PublicShell from "./PublicShell";
import { ToastProvider } from "./ToastProvider";
import { useAuth } from "@/lib/auth";
import { useState, useEffect } from "react";
import { Menu, X, Ban, Mail } from "lucide-react";
import { authProfileApi } from "@/lib/api";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/accept-invite",
  "/privacy",
  "/security",
  "/terms",
];

// Publicly readable pages that adopt Sidebar when signed in, or PublicShell when browsing anonymously
const HYBRID_PATHS = ["/docs", "/status"];

// Valid authenticated route prefixes so unknown URLs render not-found.tsx instead of redirecting to /login
const KNOWN_PROTECTED_PREFIXES = [
  "/admin",
  "/agents",
  "/alerts",
  "/analytics",
  "/anomalies",
  "/approvals",
  "/behavioral-dna",
  "/compare",
  "/connect",
  "/copilot",
  "/cost-optimizer",
  "/dashboard",
  "/events",
  "/forensics",
  "/governance-score",
  "/graph",
  "/heatmap",
  "/incidents",
  "/insurance-scoring",
  "/leaderboard",
  "/live",
  "/mcp-gateway",
  "/mission-control",
  "/multi-agent",
  "/oags",
  "/org",
  "/policies",
  "/regulatory",
  "/replay",
  "/reports",
  "/sandbox",
  "/settings",
  "/threat-intel",
  "/trust-mesh",
  "/trust-registry",
  "/violations",
  "/war-room",
  "/webhooks",
];

export default function ConditionalLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading, user, suspendedNotice, clearSuspension, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [resendState, setResendState] = useState<string>("");

  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isHybrid = HYBRID_PATHS.includes(pathname);
  const isKnownProtected = KNOWN_PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );

  // Close sidebar on route change (mobile UX)
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isPublic && !isHybrid && isKnownProtected) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, isPublic, isHybrid, isKnownProtected, router]);

  // Lock background body scroll while mobile drawer is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = sidebarOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [sidebarOpen]);

  // Fully public routes (landing, auth, legal)
  if (isPublic) {
    return <ToastProvider>{children}</ToastProvider>;
  }

  // Hybrid public routes (/docs, /status): immediately render in PublicShell for guests,
  // or upgrade to authenticated Sidebar workspace once session is confirmed
  if (isHybrid) {
    if (!isLoading && isAuthenticated) {
      const appEnv = process.env.NEXT_PUBLIC_APP_ENV;
      return (
        <ToastProvider>
          <header className="mobile-topbar">
            <button
              className="mobile-menu-toggle"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <div className="mobile-topbar-brand">
              <span className="mobile-topbar-title">VELYRION</span>
              {appEnv && appEnv !== "prod" && (
                <span
                  className="mobile-topbar-badge"
                  style={
                    appEnv === "uat"
                      ? { background: "rgba(245, 158, 11, 0.18)", color: "#f59e0b", borderColor: "rgba(245, 158, 11, 0.35)" }
                      : { background: "rgba(59, 130, 246, 0.18)", color: "#60a5fa", borderColor: "rgba(59, 130, 246, 0.35)" }
                  }
                >
                  {appEnv.toUpperCase()}
                </span>
              )}
            </div>
            <div style={{ width: 40 }} aria-hidden="true" />
          </header>
          <div className={sidebarOpen ? "sidebar-overlay active" : "sidebar-overlay"} onClick={() => setSidebarOpen(false)} />
          <Sidebar className={sidebarOpen ? "open" : ""} onClose={() => setSidebarOpen(false)} />
          <main className="main-content">{children}</main>
        </ToastProvider>
      );
    }
    return (
      <ToastProvider>
        <PublicShell>
          <div className="hybrid-public-wrap">{children}</div>
        </PublicShell>
      </ToastProvider>
    );
  }

  // Unknown route — let Next.js render app/not-found.tsx cleanly without redirecting to /login
  if (!isKnownProtected) {
    return <ToastProvider>{children}</ToastProvider>;
  }

  // Loading auth state for protected routes
  if (isLoading) {
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        height: "100vh", background: "var(--bg-primary)",
      }}>
        <div style={{ textAlign: "center" }}>
          <div style={{
            fontSize: 36, fontWeight: 800, letterSpacing: 3,
            background: "linear-gradient(135deg, var(--accent-cyan), var(--accent-purple))",
            WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            marginBottom: 16,
          }}>VELYRION</div>
          <div className="loading-shimmer" style={{ width: 200, height: 4, borderRadius: 4 }} />
        </div>
      </div>
    );
  }

  // Not authenticated — will redirect via useEffect
  if (!isAuthenticated) {
    return null;
  }

  // Dedicated full-screen gate if user account or active org is suspended
  if (suspendedNotice && !pathname.startsWith("/org")) {
    const isOrgSuspended = suspendedNotice.startsWith("Organization suspended");
    return (
      <ToastProvider>
        <div
          role="alert"
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            background: "var(--bg-primary)",
          }}
        >
          <div
            className="console-card"
            style={{ maxWidth: 480, width: "100%", textAlign: "center", padding: "32px 28px" }}
          >
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  background: "rgba(239,68,68,0.14)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--accent-red)",
                }}
              >
                <Ban size={24} />
              </div>
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--text-primary)", margin: "0 0 8px" }}>
              {isOrgSuspended ? "Organization Suspended" : "Account Suspended"}
            </h1>
            <p style={{ color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.6, margin: "0 0 22px" }}>
              {suspendedNotice}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              {isOrgSuspended && (
                <Link
                  href="/org"
                  className="btn btn-secondary"
                  onClick={() => clearSuspension()}
                >
                  Switch Organization
                </Link>
              )}
              <button
                type="button"
                className="btn btn-danger"
                onClick={async () => {
                  await logout();
                  router.replace("/login");
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </ToastProvider>
    );
  }

  // Authenticated — show sticky mobile header + slide-over sidebar layout
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV;
  return (
    <ToastProvider>
      <header className="mobile-topbar">
        <button
          className="mobile-menu-toggle"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={sidebarOpen}
        >
          {sidebarOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
        <div className="mobile-topbar-brand">
          <span className="mobile-topbar-title">VELYRION</span>
          {appEnv && appEnv !== "prod" && (
            <span
              className="mobile-topbar-badge"
              style={
                appEnv === "uat"
                  ? { background: "rgba(245, 158, 11, 0.18)", color: "#f59e0b", borderColor: "rgba(245, 158, 11, 0.35)" }
                  : { background: "rgba(59, 130, 246, 0.18)", color: "#60a5fa", borderColor: "rgba(59, 130, 246, 0.35)" }
              }
            >
              {appEnv.toUpperCase()}
            </span>
          )}
        </div>
        <div style={{ width: 40 }} aria-hidden="true" />
      </header>
      <div className={sidebarOpen ? "sidebar-overlay active" : "sidebar-overlay"} onClick={() => setSidebarOpen(false)} />
      <Sidebar className={sidebarOpen ? "open" : ""} onClose={() => setSidebarOpen(false)} />
      <main className="main-content">
        {user && user.email_verified === false && (
          <div
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              padding: "10px 16px",
              marginBottom: 16,
              borderRadius: 10,
              background: "rgba(245, 158, 11, 0.1)",
              border: "1px solid rgba(245, 158, 11, 0.3)",
              color: "var(--text-primary)",
              fontSize: 12.5,
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Mail size={14} style={{ color: "var(--accent-yellow)" }} />
              {resendState || "Please verify your email address to secure account recovery and notifications."}
            </span>
            {!resendState && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  try {
                    const res = await authProfileApi.sendVerification();
                    setResendState(res.message || "Verification email queued.");
                  } catch (err: unknown) {
                    setResendState(err instanceof Error ? err.message : "Could not send verification email.");
                  }
                }}
              >
                Resend Verification
              </button>
            )}
          </div>
        )}
        {!user?.org &&
          user?.role !== "ADMIN" &&
          !pathname.startsWith("/org") &&
          !pathname.startsWith("/accept-invite") &&
          !pathname.startsWith("/settings") && (
            <div
              role="status"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                padding: "12px 16px",
                marginBottom: 20,
                borderRadius: 10,
                background: "rgba(59, 130, 246, 0.1)",
                border: "1px solid rgba(59, 130, 246, 0.32)",
                color: "var(--text-primary)",
                fontSize: 13,
              }}
            >
              <span>
                <strong>Complete workspace setup:</strong> Your account isn&apos;t linked to an organization yet, so agents and events are empty. Create an organization or accept a team invite to get started.
              </span>
              <Link href="/org" className="btn btn-primary btn-sm">
                Set up Organization →
              </Link>
            </div>
          )}
        {children}
      </main>
    </ToastProvider>
  );
}
