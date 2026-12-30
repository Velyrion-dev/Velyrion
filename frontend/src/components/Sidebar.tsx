"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import UserMenu from "./UserMenu";
import ThemeToggle from "./ThemeToggle";
import {
  LayoutDashboard,
  Radio,
  Activity,
  BarChart3,
  Bot,
  Cpu,
  Network,
  GitFork,
  ShieldCheck,
  CheckCircle2,
  ShieldAlert,
  AlertOctagon,
  HeartPulse,
  Award,
  FileCheck,
  History,
  FlaskConical,
  Sparkles,
  Building2,
  Webhook,
  Settings,
  ChevronDown,
  ChevronRight,
  Shield,
  Dna,
  Zap,
  SearchCode,
  Coins,
  Crosshair,
  Trophy,
  SlidersHorizontal,
  Grid,
  Lock,
  FileText,
  X,
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const PRIMARY_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/events", label: "Event Stream", icon: Activity },
      { href: "/live", label: "Live Telemetry", icon: Radio },
    ],
  },
  {
    title: "Fleet & Proxy",
    items: [
      { href: "/agents", label: "Agent Fleet", icon: Bot },
      { href: "/connect", label: "Connect Agent", icon: Cpu },
      { href: "/mcp-gateway", label: "MCP Gateway", icon: Shield },
    ],
  },
  {
    title: "Governance",
    items: [
      { href: "/policies", label: "Policies", icon: ShieldCheck },
      { href: "/approvals", label: "HITL Approvals", icon: CheckCircle2 },
      { href: "/violations", label: "Violations", icon: ShieldAlert },
      { href: "/incidents", label: "Incidents", icon: AlertOctagon },
      { href: "/replay", label: "Audit Replay", icon: History },
    ],
  },
  {
    title: "Workspace",
    items: [
      { href: "/org", label: "Organization", icon: Building2 },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const LABS_MODULES: NavItem[] = [
  { href: "/analytics", label: "Analytics & Trends", icon: BarChart3 },
  { href: "/webhooks", label: "Webhooks & Alerts", icon: Webhook },
  { href: "/graph", label: "Topology Graph", icon: Network },
  { href: "/multi-agent", label: "Multi-Agent Mesh", icon: GitFork },
  { href: "/governance-score", label: "Governance Score", icon: Award },
  { href: "/regulatory", label: "Regulatory (Beta)", icon: FileCheck },
  { href: "/sandbox", label: "Sandbox Simulation", icon: FlaskConical },
  { href: "/copilot", label: "Query Assistant", icon: Sparkles },
  { href: "/behavioral-dna", label: "Behavioral DNA", icon: Dna },
  { href: "/threat-intel", label: "Threat Intel", icon: Zap },
  { href: "/forensics", label: "Trace Forensics", icon: SearchCode },
  { href: "/cost-optimizer", label: "Cost Optimizer", icon: Coins },
  { href: "/compare", label: "Agent Comparator", icon: SlidersHorizontal },
  { href: "/heatmap", label: "Activity Heatmap", icon: Grid },
  { href: "/mission-control", label: "Mission Control", icon: Crosshair },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/insurance-scoring", label: "Insurance (Preview)", icon: Shield },
  { href: "/trust-registry", label: "Trust Registry (Preview)", icon: ShieldCheck },
  { href: "/trust-mesh", label: "Trust Mesh (Preview)", icon: Network },
  { href: "/oags", label: "OAGS Spec (Preview)", icon: FileText },
  { href: "/status", label: "System Health", icon: HeartPulse },
  { href: "/docs", label: "API Docs", icon: FileText },
];

export default function Sidebar({ className = "", onClose }: { className?: string; onClose?: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const isPlatformAdmin = user?.role === "ADMIN";

  // Auto-expand Labs drawer if currently on one of its pages
  const isLabsActive = LABS_MODULES.some(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/")
  );
  const [extendedOpen, setExtendedOpen] = useState(isLabsActive);
  const [nodeHealth, setNodeHealth] = useState<{
    state: "checking" | "operational" | "degraded" | "down";
    label: string;
    checkedAt: string;
  }>({ state: "checking", label: "Checking Gateway & Registry...", checkedAt: "" });

  useEffect(() => {
    let active = true;
    const apiBase = typeof window !== "undefined" ? "/backend-api" : (process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com");

    const probe = async () => {
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      try {
        const gwRes = await fetch(`${apiBase}/health`, { signal: AbortSignal.timeout(8000) });
        if (!gwRes.ok) {
          if (active) setNodeHealth({ state: "degraded", label: "Gateway Degraded", checkedAt: nowLabel });
          return;
        }
        const agStart = Date.now();
        const agRes = await fetch(`${apiBase}/api/agents`, {
          credentials: "include",
          signal: AbortSignal.timeout(8000),
        });
        const agMs = Date.now() - agStart;
        if (agRes.status === 401) {
          if (active) setNodeHealth({ state: "operational", label: "Core Gateway OK", checkedAt: nowLabel });
          return;
        }
        if (!agRes.ok) {
          if (active) setNodeHealth({ state: "degraded", label: "Registry Dependency Error", checkedAt: nowLabel });
          return;
        }
        if (agMs > 3000) {
          if (active) setNodeHealth({ state: "degraded", label: `Registry Slow (${(agMs / 1000).toFixed(1)}s)`, checkedAt: nowLabel });
          return;
        }
        if (active) {
          setNodeHealth({
            state: "operational",
            label: "Gateway & Registry OK",
            checkedAt: nowLabel,
          });
        }
      } catch {
        if (active) setNodeHealth({ state: "down", label: "Gateway Unreachable", checkedAt: nowLabel });
      }
    };

    probe();
    const timer = setInterval(probe, 60000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  return (
    <aside className={`sidebar ${className}`}>
      {/* Brand Header */}
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">
          <Shield style={{ width: 18, height: 18 }} />
        </div>
        <div className="sidebar-logo-text">
          <h1>
            VELYRION
            <span
              className="sidebar-logo-badge"
              style={
                process.env.NEXT_PUBLIC_APP_ENV === "uat"
                  ? { background: "rgba(245, 158, 11, 0.18)", color: "#f59e0b", borderColor: "rgba(245, 158, 11, 0.35)" }
                  : process.env.NEXT_PUBLIC_APP_ENV === "dev"
                  ? { background: "rgba(59, 130, 246, 0.18)", color: "#60a5fa", borderColor: "rgba(59, 130, 246, 0.35)" }
                  : undefined
              }
            >
              {process.env.NEXT_PUBLIC_APP_ENV === "uat"
                ? "UAT"
                : process.env.NEXT_PUBLIC_APP_ENV === "dev"
                ? "DEV"
                : (user?.org?.plan
                    ? user.org.plan.charAt(0).toUpperCase() + user.org.plan.slice(1)
                    : "Starter")}
            </span>
          </h1>
          <p>Agent Governance Layer</p>
        </div>
        {onClose && (
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Main Nav */}
      <nav className="sidebar-nav">
        {PRIMARY_SECTIONS.map((section) => (
          <div key={section.title}>
            <div className="nav-section-label">{section.title}</div>
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${isActive ? "active" : ""}`}
                >
                  <Icon className="nav-icon" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}

        {isPlatformAdmin && (
          <div>
            <div className="nav-section-label">Internal Staff</div>
            <Link
              href="/admin"
              className={`nav-link ${pathname.startsWith("/admin") ? "active" : ""}`}
            >
              <Lock className="nav-icon" />
              <span>Platform Admin</span>
            </Link>
          </div>
        )}

        {/* Collapsible Beta & Labs Drawer */}
        <button
          type="button"
          onClick={() => setExtendedOpen(!extendedOpen)}
          className="nav-special-toggle"
          aria-expanded={extendedOpen}
        >
          <span>Beta &amp; Labs ({LABS_MODULES.length})</span>
          {extendedOpen ? (
            <ChevronDown style={{ width: 14, height: 14, opacity: 0.7 }} />
          ) : (
            <ChevronRight style={{ width: 14, height: 14, opacity: 0.7 }} />
          )}
        </button>

        {extendedOpen && (
          <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 1 }}>
            {LABS_MODULES.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${isActive ? "active" : ""}`}
                  style={{ paddingLeft: 12 }}
                >
                  <Icon className="nav-icon" />
                  <span style={{ fontSize: 12.5 }}>{item.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </nav>

      {/* Footer controls */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", padding: "8px 0 0" }}>
        <UserMenu />
        <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
          <ThemeToggle />
          <Link
            href="/"
            className="btn btn-ghost btn-sm"
            style={{ width: "100%", justifyContent: "center", fontSize: 11 }}
          >
            ← Marketing Site
          </Link>
          <Link
            href="/status"
            title={nodeHealth.checkedAt ? `Last probed at ${nodeHealth.checkedAt} — click for System Health` : "View System Health"}
            style={{
              fontSize: 10,
              color:
                nodeHealth.state === "down"
                  ? "#ef4444"
                  : nodeHealth.state === "degraded"
                  ? "#f59e0b"
                  : "var(--text-muted)",
              display: "flex",
              alignItems: "center",
              gap: 6,
              justifyContent: "center",
              textDecoration: "none",
            }}
          >
            <span
              className={`pulse-dot ${
                nodeHealth.state === "operational"
                  ? "pulse-green"
                  : nodeHealth.state === "down"
                  ? "pulse-red"
                  : "pulse-yellow"
              }`}
              style={
                nodeHealth.state === "down"
                  ? { background: "#ef4444" }
                  : nodeHealth.state === "degraded" || nodeHealth.state === "checking"
                  ? { background: "#f59e0b" }
                  : undefined
              }
            />
            <span>
              {nodeHealth.label}
              {nodeHealth.checkedAt ? ` · ${nodeHealth.checkedAt}` : ""}
            </span>
          </Link>
        </div>
      </div>
    </aside>
  );
}
