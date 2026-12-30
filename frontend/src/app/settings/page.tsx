"use client";
import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAuth, usePermissions } from "@/lib/auth";
import { getInitials } from "@/lib/format";
import { orgApi, OrgMember, apiKeysApi, ApiKeyItem, authProfileApi, mfaApi, workloadApi, WorkloadProviderItem, billingApi, type BillingStatus } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Settings,
  Key,
  Bell,
  Users,
  Shield,
  Lock,
  Copy,
  Check,
  Building2,
  ExternalLink,
  User,
  Save,
  Plus,
  Trash2,
  CreditCard,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";

interface NotifSetting {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
}

const DEFAULT_NOTIFICATIONS: NotifSetting[] = [
  { id: "violations", label: "Policy Violation Alerts", description: "Immediate notification when agents trigger boundary violations", enabled: true },
  { id: "budget", label: "Token Budget Thresholds", description: "Warning alerts when agents reach 80% and 95% of allocated compute budget", enabled: true },
  { id: "anomaly", label: "Behavioral Drift Detection", description: "Alerts when an agent deviates from its statistical behavioral baseline", enabled: true },
  { id: "kill", label: "Emergency Termination Events", description: "Broadcast alert whenever an automated or manual kill switch is executed", enabled: true },
  { id: "health", label: "Health Degradation Alerts", description: "Notification if an agent health score drops below threshold", enabled: false },
  { id: "reports", label: "Compliance & Audit Digests", description: "Periodic summary reports for SOC2 and regulatory compliance", enabled: false },
];

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const { role, isViewer, isAdmin } = usePermissions();
  const displayRole = user?.org?.role || role;
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<"general" | "security" | "api" | "billing" | "notifications" | "team">("general");
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [billingBusy, setBillingBusy] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "api" || t === "security" || t === "billing" || t === "notifications" || t === "team" || t === "general") {
      setActiveTab(t);
    }
  }, []);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Profile & Preferences Form
  const [name, setName] = useState(user?.name || "");
  const [theme, setTheme] = useState("dark");
  const [timezone, setTimezone] = useState("UTC");
  const [notifications, setNotifications] = useState<NotifSetting[]>(DEFAULT_NOTIFICATIONS);

  // Per-Org API Keys
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(["*"]);
  const [newKeyExpiryDays, setNewKeyExpiryDays] = useState<string>("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  // MFA / Two-Factor Auth State
  const [mfaSetupSecret, setMfaSetupSecret] = useState<string | null>(null);
  const [mfaSetupUri, setMfaSetupUri] = useState<string | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState("");
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[]>([]);
  const [mfaDisablePassword, setMfaDisablePassword] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  // Team Members from Organization
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Workload Identity Federation (AWS / Azure / GCP / K8s OIDC)
  const [providers, setProviders] = useState<WorkloadProviderItem[]>([]);
  const [wpName, setWpName] = useState("");
  const [wpCloud, setWpCloud] = useState("aws");
  const [wpIssuer, setWpIssuer] = useState("");
  const [wpJwksUrl, setWpJwksUrl] = useState("");
  const [wpSubject, setWpSubject] = useState("*");
  const [creatingWp, setCreatingWp] = useState(false);

  // Hydrate profile & persisted user.preferences
  useEffect(() => {
    if (user?.name) setName(user.name);
    const prefs = (user?.preferences || {}) as Record<string, unknown>;
    if (typeof prefs.theme === "string") setTheme(prefs.theme);
    else if (typeof window !== "undefined") {
      setTheme(localStorage.getItem("velyrion_theme") || "dark");
    }
    if (typeof prefs.timezone === "string") setTimezone(prefs.timezone);
    else if (typeof window !== "undefined") {
      setTimezone(localStorage.getItem("velyrion_timezone") || "UTC");
    }
    if (prefs.notifications && typeof prefs.notifications === "object") {
      const savedMap = prefs.notifications as Record<string, boolean>;
      setNotifications(
        DEFAULT_NOTIFICATIONS.map((n) =>
          typeof savedMap[n.id] === "boolean" ? { ...n, enabled: savedMap[n.id] } : n
        )
      );
    }
  }, [user]);

  const loadApiKeys = useCallback(async () => {
    if (isViewer) return;
    setLoadingKeys(true);
    try {
      const [list, wps] = await Promise.all([
        apiKeysApi.list(),
        workloadApi.listProviders().catch(() => []),
      ]);
      setApiKeys(list);
      setProviders(wps);
    } catch {
      setApiKeys([]);
    } finally {
      setLoadingKeys(false);
    }
  }, [isViewer]);

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wpName.trim() || !wpIssuer.trim() || !wpJwksUrl.trim() || creatingWp) return;
    setCreatingWp(true);
    try {
      await workloadApi.createProvider({
        name: wpName.trim(),
        cloud: wpCloud,
        issuer: wpIssuer.trim(),
        jwks_url: wpJwksUrl.trim(),
        subject_pattern: wpSubject.trim() || "*",
      });
      setWpName("");
      setWpIssuer("");
      setWpJwksUrl("");
      setWpSubject("*");
      toast("Workload OIDC provider registered", "success");
      await loadApiKeys();
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to register OIDC provider", "error");
    } finally {
      setCreatingWp(false);
    }
  };

  const handleDeleteProvider = async (providerId: string) => {
    try {
      await workloadApi.deleteProvider(providerId);
      toast("Workload provider removed", "success");
      await loadApiKeys();
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to remove provider", "error");
    }
  };

  useEffect(() => {
    if (activeTab === "api" && !isViewer) {
      loadApiKeys();
    }
    if (activeTab === "billing") {
      setLoadingBilling(true);
      billingApi
        .getStatus()
        .then(setBilling)
        .catch(() => setBilling(null))
        .finally(() => setLoadingBilling(false));
    }
    if (activeTab === "team") {
      setLoadingMembers(true);
      orgApi
        .getMembers()
        .then(setMembers)
        .catch(() => setMembers([]))
        .finally(() => setLoadingMembers(false));
    }
  }, [activeTab, isViewer, loadApiKeys]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim() || creatingKey) return;
    setCreatingKey(true);
    try {
      const expiresNum = newKeyExpiryDays ? Number(newKeyExpiryDays) : undefined;
      const scopes = newKeyScopes.length > 0 ? newKeyScopes : ["*"];
      const created = await apiKeysApi.create(newKeyName.trim(), scopes, expiresNum);
      setRevealedSecret(created.secret_key);
      setNewKeyName("");
      setNewKeyScopes(["*"]);
      setNewKeyExpiryDays("");
      toast("API key generated. Copy it now — it won't be shown again.", "success");
      await loadApiKeys();
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to create API key", "error");
    } finally {
      setCreatingKey(false);
    }
  };

  const toggleScope = (scope: string) => {
    if (scope === "*") {
      setNewKeyScopes(["*"]);
      return;
    }
    setNewKeyScopes((prev) => {
      const withoutStar = prev.filter((s) => s !== "*");
      const next = withoutStar.includes(scope)
        ? withoutStar.filter((s) => s !== scope)
        : [...withoutStar, scope];
      return next.length > 0 ? next : ["*"];
    });
  };

  const handleRevokeKey = async (keyId: string, keyName: string) => {
    try {
      await apiKeysApi.revoke(keyId);
      toast(`Revoked key '${keyName}'`, "success");
      await loadApiKeys();
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to revoke key", "error");
    }
  };

  const copyValue = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    toast("Copied to clipboard", "success");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleNotif = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n))
    );
  };

  const savePreferences = async () => {
    setSaving(true);
    try {
      const notifMap: Record<string, boolean> = {};
      notifications.forEach((n) => { notifMap[n.id] = n.enabled; });

      await authProfileApi.updateProfile({
        name: name.trim() || undefined,
        preferences: {
          theme,
          timezone,
          notifications: notifMap,
        },
      });

      if (typeof window !== "undefined") {
        localStorage.setItem("velyrion_theme", theme);
        localStorage.setItem("velyrion_timezone", timezone);
        const appliedTheme = theme === "system"
          ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
          : theme;
        document.documentElement.setAttribute("data-theme", appliedTheme);
        window.dispatchEvent(new Event("velyrion-theme-change"));
      }

      await refreshUser();
      toast("Profile and preferences saved to account", "success");
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to save preferences", "error");
    } finally {
      setSaving(false);
    }
  };

  const TABS = [
    { id: "general", label: "General & Profile", icon: Settings },
    { id: "security", label: "Security & MFA", icon: Shield },
    { id: "api", label: "API Keys & Access", icon: Key },
    { id: "billing", label: "Billing & Plans", icon: CreditCard },
    { id: "notifications", label: "Notification Routing", icon: Bell },
    { id: "team", label: "Team & Organization", icon: Users },
  ];

  return (
    <div className="set-page">
      <div className="lb-header">
        <h1 className="lb-title">Platform Settings</h1>
        <p className="lb-subtitle">Organization boundaries, credentials, and operator preferences</p>
      </div>

      <div className="set-main">
        {/* Tab Sidebar */}
        <div className="set-tabs">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                className={`set-tab ${activeTab === t.id ? "active" : ""}`}
                onClick={() => setActiveTab(t.id as "general" | "security" | "api" | "billing" | "notifications" | "team")}
                style={{ display: "flex", alignItems: "center", gap: 10 }}
              >
                <Icon style={{ width: 15, height: 15 }} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="set-content">
          {/* ── 1. General & Profile ── */}
          {activeTab === "general" && (
            <div className="set-section">
              <h2 className="set-section-title">Identity &amp; Workstation Profile</h2>

              <div
                style={{
                  padding: "16px",
                  background: "var(--bg-secondary)",
                  borderRadius: 8,
                  border: "1px solid var(--border-subtle)",
                  marginBottom: 20,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      background: "rgba(59, 130, 246, 0.15)",
                      color: "var(--accent-blue)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 700,
                      fontSize: 16,
                    }}
                  >
                    {getInitials(user?.name)}
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{user?.name || "Authenticated Operator"}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{user?.email}</div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: "4px 10px",
                      borderRadius: 4,
                      background:
                        displayRole === "SUPER_ADMIN"
                          ? "rgba(245, 158, 11, 0.15)"
                          : displayRole === "ADMIN"
                          ? "rgba(239, 68, 68, 0.15)"
                          : displayRole === "OPERATOR"
                          ? "rgba(245, 158, 11, 0.15)"
                          : "rgba(6, 182, 212, 0.15)",
                      color:
                        displayRole === "SUPER_ADMIN"
                          ? "#f59e0b"
                          : displayRole === "ADMIN"
                          ? "var(--accent-red)"
                          : displayRole === "OPERATOR"
                          ? "var(--accent-yellow)"
                          : "var(--accent-cyan)",
                      border: "1px solid currentColor",
                    }}
                  >
                    Role: {displayRole}
                  </span>
                  {user?.org && (
                    <span
                      style={{
                        fontSize: 11,
                        padding: "4px 10px",
                        borderRadius: 4,
                        background: "rgba(255, 255, 255, 0.05)",
                        color: "var(--text-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      Org: {user.org.name}
                    </span>
                  )}
                </div>
              </div>

              <div className="set-field">
                <label className="set-label">Display Name</label>
                <input
                  className="set-input"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                />
              </div>

              <div className="set-field">
                <label className="set-label">Registered Email</label>
                <input className="set-input" type="text" value={user?.email || ""} disabled />
                <span style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4, display: "block" }}>
                  Managed via organization identity provider
                </span>
              </div>

              <div className="set-field">
                <label className="set-label">Gateway Endpoint (API Base URL)</label>
                <input className="set-input" type="text" defaultValue={API_BASE} disabled />
              </div>

              <div className="set-field">
                <label className="set-label">Interface Theme</label>
                <div className="set-radio-group">
                  {["dark", "light", "system"].map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`set-radio ${theme === t ? "active" : ""}`}
                      onClick={() => setTheme(t)}
                    >
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="set-field">
                <label className="set-label">Telemetry Timezone</label>
                <select
                  className="set-input"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  <option value="UTC">UTC (Coordinated Universal Time)</option>
                  <option value="America/New_York">Eastern Time (ET)</option>
                  <option value="America/Los_Angeles">Pacific Time (PT)</option>
                  <option value="Europe/London">London (GMT / BST)</option>
                  <option value="Asia/Kolkata">India Standard Time (IST)</option>
                  <option value="Asia/Tokyo">Japan Standard Time (JST)</option>
                </select>
              </div>

              <button
                className="btn btn-primary"
                onClick={savePreferences}
                disabled={saving}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 12 }}
              >
                <Save style={{ width: 14, height: 14 }} />
                {saving ? "Saving..." : "Save Preferences"}
              </button>
            </div>
          )}

          {/* ── 1b. Security & MFA (RFC 6238 TOTP) ── */}
          {activeTab === "security" && (
            <div className="set-section">
              <h2 className="set-section-title">Two-Factor Authentication (TOTP MFA)</h2>
              <p className="set-desc">
                Protect your account with a 6-digit authenticator app (Google Authenticator, 1Password, Authy). Secrets are encrypted at rest with Fernet and backup codes are SHA-256 hashed.
              </p>

              <div className="set-api-card" style={{ marginBottom: 18 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div className="set-api-name">
                      Status:{" "}
                      <span style={{ color: user?.mfa_enabled ? "var(--accent-green)" : "var(--accent-yellow)" }}>
                        {user?.mfa_enabled ? "Enabled" : "Not Enabled"}
                      </span>
                    </div>
                    <div className="set-api-created">
                      Email verification: {user?.email_verified ? "Verified" : "Unverified"}
                    </div>
                  </div>
                  {!user?.mfa_enabled && !mfaSetupSecret && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={mfaBusy}
                      onClick={async () => {
                        setMfaBusy(true);
                        try {
                          const res = await mfaApi.setup();
                          setMfaSetupSecret(res.secret);
                          setMfaSetupUri(res.otpauth_uri);
                          toast("Add the secret to your authenticator app, then verify a 6-digit code.", "success");
                        } catch (err: unknown) {
                          toast(err instanceof Error ? err.message : "Failed to start MFA setup", "error");
                        } finally {
                          setMfaBusy(false);
                        }
                      }}
                    >
                      {mfaBusy ? "Starting..." : "Set up Authenticator"}
                    </button>
                  )}
                </div>
              </div>

              {mfaSetupSecret && !user?.mfa_enabled && (
                <div className="set-api-card" style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Step 1 — Add to Authenticator App</div>
                  <div className="set-api-key-row" style={{ marginBottom: 10 }}>
                    <code className="set-api-key">{mfaSetupSecret}</code>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyValue(mfaSetupSecret, "mfa-secret")}>
                      {copiedId === "mfa-secret" ? <Check size={12} /> : <Copy size={12} />} Copy Key
                    </button>
                  </div>
                  {mfaSetupUri && (
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", wordBreak: "break-all", marginBottom: 14 }}>
                      URI: <code>{mfaSetupUri}</code>
                    </div>
                  )}
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Step 2 — Verify 6-Digit Code</div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setMfaBusy(true);
                      try {
                        const res = await mfaApi.enable(mfaCodeInput);
                        setMfaBackupCodes(res.backup_codes || []);
                        setMfaSetupSecret(null);
                        setMfaSetupUri(null);
                        setMfaCodeInput("");
                        await refreshUser();
                        toast("MFA enabled! Save your backup codes now.", "success");
                      } catch (err: unknown) {
                        toast(err instanceof Error ? err.message : "Invalid code", "error");
                      } finally {
                        setMfaBusy(false);
                      }
                    }}
                    style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
                  >
                    <input
                      className="set-input"
                      placeholder="6-digit code"
                      value={mfaCodeInput}
                      onChange={(e) => setMfaCodeInput(e.target.value)}
                      required
                      style={{ maxWidth: 180 }}
                    />
                    <button type="submit" className="btn btn-primary btn-sm" disabled={mfaBusy}>
                      {mfaBusy ? "Verifying..." : "Enable MFA"}
                    </button>
                  </form>
                </div>
              )}

              {mfaBackupCodes.length > 0 && (
                <div
                  style={{
                    padding: 16,
                    marginBottom: 18,
                    borderRadius: 8,
                    background: "rgba(16, 185, 129, 0.08)",
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--accent-green)", marginBottom: 8 }}>
                    Save these 8 one-time recovery codes now — they will never be shown again:
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, marginBottom: 10 }}>
                    {mfaBackupCodes.map((c) => (
                      <code key={c} style={{ padding: "4px 8px", borderRadius: 6, background: "var(--bg-primary)", textAlign: "center" }}>{c}</code>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyValue(mfaBackupCodes.join("\n"), "mfa-backup")}
                  >
                    Copy All Backup Codes
                  </button>
                </div>
              )}

              {user?.mfa_enabled && (
                <div className="set-api-card">
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Disable Two-Factor Authentication</div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setMfaBusy(true);
                      try {
                        await mfaApi.disable(mfaDisablePassword, mfaCodeInput);
                        setMfaDisablePassword("");
                        setMfaCodeInput("");
                        setMfaBackupCodes([]);
                        await refreshUser();
                        toast("MFA disabled", "success");
                      } catch (err: unknown) {
                        toast(err instanceof Error ? err.message : "Failed to disable MFA", "error");
                      } finally {
                        setMfaBusy(false);
                      }
                    }}
                    style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
                  >
                    <input
                      className="set-input"
                      type="password"
                      placeholder="Current password"
                      value={mfaDisablePassword}
                      onChange={(e) => setMfaDisablePassword(e.target.value)}
                      style={{ maxWidth: 200 }}
                    />
                    <input
                      className="set-input"
                      placeholder="6-digit or backup code"
                      value={mfaCodeInput}
                      onChange={(e) => setMfaCodeInput(e.target.value)}
                      required
                      style={{ maxWidth: 190 }}
                    />
                    <button type="submit" className="btn btn-danger btn-sm" disabled={mfaBusy}>
                      {mfaBusy ? "Disabling..." : "Disable MFA"}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* ── 2. API Keys & Credentials (RBAC PROTECTED) ── */}
          {activeTab === "api" && (
            <div className="set-section">
              <h2 className="set-section-title">
                Organization API Keys (<code style={{ fontSize: 14 }}>vlr_sk_...</code>)
              </h2>

              {isViewer ? (
                <div
                  style={{
                    padding: "28px",
                    borderRadius: 12,
                    background: "rgba(239, 68, 68, 0.05)",
                    border: "1px solid rgba(239, 68, 68, 0.2)",
                    textAlign: "center",
                    marginTop: 16,
                  }}
                >
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: "50%",
                      background: "rgba(239, 68, 68, 0.15)",
                      color: "var(--accent-red)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      margin: "0 auto 16px",
                    }}
                  >
                    <Lock style={{ width: 24, height: 24 }} />
                  </div>
                  <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--accent-red)", margin: "0 0 8px" }}>
                    Credential Access Restricted
                  </h3>
                  <p
                    style={{
                      fontSize: 13,
                      color: "var(--text-secondary)",
                      maxWidth: 480,
                      margin: "0 auto 16px",
                      lineHeight: 1.5,
                    }}
                  >
                    You are signed in with the <strong>Viewer</strong> role. Organization API keys and agent deployment secrets are only accessible to Administrators and Operators.
                  </p>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Contact your organization administrator to request elevated permissions.
                  </div>
                </div>
              ) : (
                <>
                  <p className="set-desc">
                    Create scoped <code>vlr_sk_</code> keys for your organization&apos;s agents and SDK clients. Keys are hashed with SHA-256 and never stored in plaintext.
                  </p>

                  {/* Create Key Form (with least-privilege scopes & expiration) */}
                  <form onSubmit={handleCreateKey} style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20 }}>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <input
                        className="set-input"
                        type="text"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        placeholder="e.g. Production LangChain Fleet"
                        style={{ flex: 1, minWidth: 200 }}
                        required
                      />
                      <select
                        className="set-input"
                        value={newKeyExpiryDays}
                        onChange={(e) => setNewKeyExpiryDays(e.target.value)}
                        style={{ width: 170 }}
                        aria-label="API key expiration"
                      >
                        <option value="">No expiration</option>
                        <option value="7">Expires in 7 days</option>
                        <option value="30">Expires in 30 days</option>
                        <option value="90">Expires in 90 days</option>
                        <option value="365">Expires in 1 year</option>
                      </select>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={creatingKey || !newKeyName.trim()}
                        style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                      >
                        <Plus style={{ width: 14, height: 14 }} />
                        {creatingKey ? "Generating..." : "Create API Key"}
                      </button>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
                      <span style={{ color: "var(--text-muted)" }}>Scopes:</span>
                      {["*", "events:write", "agents:read", "mcp:invoke", "approvals:read"].map((scope) => (
                        <label key={scope} style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", color: "var(--text-secondary)" }}>
                          <input
                            type="checkbox"
                            checked={newKeyScopes.includes(scope)}
                            onChange={() => toggleScope(scope)}
                          />
                          <code>{scope === "*" ? "full (*)" : scope}</code>
                        </label>
                      ))}
                    </div>
                  </form>

                  {/* Newly Created Secret Banner */}
                  {revealedSecret && (
                    <div
                      style={{
                        padding: 16,
                        marginBottom: 20,
                        borderRadius: 8,
                        background: "rgba(16, 185, 129, 0.08)",
                        border: "1px solid rgba(16, 185, 129, 0.3)",
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--accent-green)", marginBottom: 6 }}>
                        Copy your new API key now — for security, it will never be displayed again:
                      </div>
                      <div className="set-api-key-row">
                        <code className="set-api-key">{revealedSecret}</code>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => copyValue(revealedSecret, "new-secret")}
                          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          {copiedId === "new-secret" ? <Check style={{ width: 12, height: 12 }} /> : <Copy style={{ width: 12, height: 12 }} />}
                          {copiedId === "new-secret" ? "Copied" : "Copy Key"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Existing Keys List */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {loadingKeys ? (
                      <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>Loading organization API keys...</div>
                    ) : apiKeys.length === 0 ? (
                      <div className="set-api-card" style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                        No organization API keys yet. Create one above to authenticate your SDK agents.
                      </div>
                    ) : (
                      apiKeys.map((k) => (
                        <div key={k.key_id} className="set-api-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                          <div>
                            <div className="set-api-name">{k.name}</div>
                            <div className="set-api-created" style={{ fontFamily: "monospace", marginTop: 2 }}>
                              {k.key_prefix} · Created {new Date(k.created_at).toLocaleDateString()}
                              {k.last_used_at ? ` · Last used ${new Date(k.last_used_at).toLocaleDateString()}` : " · Never used"}
                              {k.expires_at ? ` · Expires ${new Date(k.expires_at).toLocaleDateString()}` : " · No expiry"}
                            </div>
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                              {(k.scopes && k.scopes.length > 0 ? k.scopes : ["*"]).map((sc) => (
                                <code key={sc} style={{ fontSize: 10.5, padding: "1px 6px", borderRadius: 4, background: "rgba(59,130,246,0.12)", color: "var(--accent-blue)" }}>
                                  {sc}
                                </code>
                              ))}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleRevokeKey(k.key_id, k.name)}
                            style={{ color: "var(--accent-red)", display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            <Trash2 style={{ width: 13, height: 13 }} />
                            Revoke
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div
                    style={{
                      marginTop: 20,
                      padding: 16,
                      background: "var(--bg-secondary)",
                      borderRadius: 8,
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                      SDK Agent Integration
                    </div>
                    <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 10px" }}>
                      Pass your organization key into the Python SDK or environment variables:
                    </p>
                    <pre
                      style={{
                        padding: "10px 14px",
                        borderRadius: 6,
                        background: "var(--bg-primary)",
                        color: "var(--accent-cyan)",
                        fontSize: 12,
                        margin: 0,
                        overflowX: "auto",
                      }}
                    >
                      {`export VELYRION_API_URL="${API_BASE}"\nexport VELYRION_API_KEY="${revealedSecret || "vlr_sk_your_org_key"}"`}
                    </pre>
                  </div>

                  {/* Workload Identity Federation (Passwordless Cloud OIDC) */}
                  <div
                    style={{
                      marginTop: 24,
                      paddingTop: 20,
                      borderTop: "1px solid var(--border-subtle)",
                    }}
                  >
                    <h3 style={{ fontSize: 15, fontWeight: 700, margin: "0 0 6px" }}>
                      Workload Identity Federation (AWS / Azure / GCP / K8s OIDC)
                    </h3>
                    <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 14px" }}>
                      Allow cloud workloads to exchange signed OIDC tokens via <code>POST /api/auth/workload</code> instead of static <code>vlr_sk_...</code> secrets.
                    </p>

                    {isAdmin && (
                      <form onSubmit={handleCreateProvider} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8, marginBottom: 14 }}>
                        <input className="set-input" placeholder="Name (e.g. Prod EKS)" value={wpName} onChange={(e) => setWpName(e.target.value)} required />
                        <select className="set-input" value={wpCloud} onChange={(e) => setWpCloud(e.target.value)}>
                          <option value="aws">AWS</option>
                          <option value="azure">Azure</option>
                          <option value="gcp">GCP</option>
                          <option value="kubernetes">Kubernetes</option>
                          <option value="custom">Custom OIDC</option>
                        </select>
                        <input className="set-input" placeholder="Issuer URL (https://...)" value={wpIssuer} onChange={(e) => setWpIssuer(e.target.value)} required />
                        <input className="set-input" placeholder="JWKS URL (https://...)" value={wpJwksUrl} onChange={(e) => setWpJwksUrl(e.target.value)} required />
                        <input className="set-input" placeholder="Subject pattern (*)" value={wpSubject} onChange={(e) => setWpSubject(e.target.value)} />
                        <button type="submit" className="btn btn-primary btn-sm" disabled={creatingWp}>
                          <Plus style={{ width: 14, height: 14 }} />
                          {creatingWp ? "Adding..." : "Add OIDC Provider"}
                        </button>
                      </form>
                    )}

                    {providers.length === 0 ? (
                      <div className="set-api-card" style={{ padding: 16, fontSize: 12, color: "var(--text-muted)" }}>
                        No federated cloud OIDC providers configured yet.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {providers.map((p) => (
                          <div key={p.provider_id} className="set-api-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                            <div style={{ minWidth: 0 }}>
                              <div className="set-api-name">
                                {p.name} <span className="badge badge-active" style={{ marginLeft: 6 }}>{p.cloud}</span>
                              </div>
                              <div className="set-api-created" style={{ fontFamily: "monospace", marginTop: 2, overflowWrap: "anywhere" }}>
                                iss: {p.issuer} · sub: {p.subject_pattern}
                              </div>
                            </div>
                            {isAdmin && (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleDeleteProvider(p.provider_id)} style={{ color: "var(--accent-red)" }}>
                                <Trash2 style={{ width: 13, height: 13 }} /> Remove
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── 2b. Billing & Plans (Stripe) ── */}
          {activeTab === "billing" && (
            <div className="set-section space-y-5">
              <div>
                <h2 className="set-section-title">Billing &amp; Subscription Plans</h2>
                <p className="set-desc">
                  Manage your organization&apos;s plan, agent/member quotas, and Stripe subscription. Plan upgrades apply strictly after verified Stripe webhook confirmation.
                </p>
              </div>

              {loadingBilling ? (
                <div className="py-8 text-center text-sm text-[var(--text-muted)]">Loading billing status...</div>
              ) : !billing ? (
                <Card>
                  <CardContent className="py-6 text-sm text-[var(--text-muted)]">
                    Join or create an organization to manage billing and plan quotas.
                  </CardContent>
                </Card>
              ) : (
                <>
                  {!billing.configured && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
                      Stripe checkout is not enabled yet on this environment. Set{" "}
                      <code>STRIPE_SECRET_KEY</code>, <code>STRIPE_WEBHOOK_SECRET</code>,{" "}
                      <code>STRIPE_PRICE_PRO</code>, and <code>STRIPE_PRICE_ENTERPRISE</code> to activate live self-serve upgrades.
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Card>
                      <CardHeader>
                        <CardDescription>Current Plan</CardDescription>
                        <CardTitle className="flex items-center gap-2 text-lg capitalize">
                          {billing.plan}
                          <Badge variant={statusBadgeVariant(billing.billing_status === "none" ? billing.plan : billing.billing_status)}>
                            {billing.billing_status === "none" ? "FREE TIER" : billing.billing_status}
                          </Badge>
                        </CardTitle>
                      </CardHeader>
                    </Card>
                    <Card>
                      <CardHeader>
                        <CardDescription>Agents Used</CardDescription>
                        <CardTitle className="text-lg tabular-nums">
                          {billing.agent_count} / {billing.max_agents}
                        </CardTitle>
                      </CardHeader>
                    </Card>
                    <Card>
                      <CardHeader>
                        <CardDescription>Members Used</CardDescription>
                        <CardTitle className="text-lg tabular-nums">
                          {billing.member_count} / {billing.max_members}
                        </CardTitle>
                      </CardHeader>
                    </Card>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {(["free", "pro", "enterprise"] as const).map((tier) => {
                      const lim = billing.plans[tier] || { max_agents: 10, max_members: 5 };
                      const isCurrent = billing.plan === tier;
                      return (
                        <Card key={tier} className={isCurrent ? "border-blue-500/50" : undefined}>
                          <CardHeader>
                            <div className="flex items-center justify-between">
                              <CardTitle className="capitalize">{tier}</CardTitle>
                              {isCurrent && <Badge variant="success">Active</Badge>}
                            </div>
                            <CardDescription>
                              Up to {lim.max_agents} agents · {lim.max_members} members
                            </CardDescription>
                          </CardHeader>
                          <CardContent>
                            {isCurrent ? (
                              billing.has_customer && billing.configured && isAdmin ? (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="w-full"
                                  disabled={billingBusy}
                                  onClick={async () => {
                                    setBillingBusy(true);
                                    try {
                                      const { portal_url } = await billingApi.createPortal();
                                      if (portal_url) window.location.assign(portal_url);
                                    } catch (err: unknown) {
                                      toast(err instanceof Error ? err.message : "Failed to open billing portal", "error");
                                    } finally {
                                      setBillingBusy(false);
                                    }
                                  }}
                                >
                                  Manage in Stripe Portal
                                </Button>
                              ) : (
                                <Button variant="outline" size="sm" className="w-full" disabled>
                                  Current Plan
                                </Button>
                              )
                            ) : tier !== "free" && isAdmin ? (
                              <Button
                                size="sm"
                                className="w-full"
                                disabled={!billing.configured || !billing.prices_configured[tier] || billingBusy}
                                onClick={async () => {
                                  setBillingBusy(true);
                                  try {
                                    const { checkout_url } = await billingApi.createCheckout(tier);
                                    if (checkout_url) window.location.assign(checkout_url);
                                  } catch (err: unknown) {
                                    toast(err instanceof Error ? err.message : "Checkout failed", "error");
                                  } finally {
                                    setBillingBusy(false);
                                  }
                                }}
                              >
                                {billing.configured ? `Upgrade to ${tier}` : "Stripe Not Configured"}
                              </Button>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">
                                {tier === "free" ? "Default tier" : "Admin access required"}
                              </span>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── 3. Notification Preferences ── */}
          {activeTab === "notifications" && (
            <div className="set-section">
              <h2 className="set-section-title">Notification Routing</h2>
              <p className="set-desc">Configure threshold alerts and operational digest triggers (persisted to your profile).</p>

              <div className="set-notif-list">
                {notifications.map((n) => (
                  <div key={n.id} className="set-notif-item">
                    <div className="set-notif-info">
                      <div className="set-notif-label">{n.label}</div>
                      <div className="set-notif-desc">{n.description}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={n.enabled}
                      aria-label={n.label}
                      className={`set-toggle ${n.enabled ? "on" : "off"}`}
                      onClick={() => toggleNotif(n.id)}
                    >
                      <div className="set-toggle-knob" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                className="btn btn-primary"
                onClick={savePreferences}
                disabled={saving}
                style={{ marginTop: 16 }}
              >
                {saving ? "Saving..." : "Save Notification Preferences"}
              </button>
            </div>
          )}

          {/* ── 4. Team & Organization ── */}
          {activeTab === "team" && (
            <div className="set-section">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 16,
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <h2 className="set-section-title" style={{ margin: 0 }}>
                    Organization Roster
                  </h2>
                  <p className="set-desc" style={{ margin: "4px 0 0" }}>
                    Active members with access to {user?.org?.name || "this workspace"}.
                  </p>
                </div>

                <Link
                  href="/org"
                  className="btn btn-primary btn-sm"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Building2 style={{ width: 14, height: 14 }} />
                  Full Org Console <ExternalLink style={{ width: 12, height: 12 }} />
                </Link>
              </div>

              {/* Subscription Plan & Quota */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 12,
                  padding: 16,
                  marginBottom: 16,
                  borderRadius: 10,
                  background: "var(--bg-secondary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Active Plan</div>
                  <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, color: "var(--accent-cyan)", textTransform: "capitalize" }}>
                    {user?.org?.plan || "starter"}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Workspace Scope</div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
                    {user?.org?.name || "Personal Workspace"}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Your Role</div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{displayRole}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
                  <Link href="/org" className="btn btn-ghost btn-sm">View Quota &amp; Members →</Link>
                </div>
              </div>

              {isViewer && (
                <div
                  style={{
                    padding: "10px 14px",
                    background: "rgba(6, 182, 212, 0.08)",
                    border: "1px solid rgba(6, 182, 212, 0.2)",
                    borderRadius: 6,
                    fontSize: 12,
                    color: "var(--accent-cyan)",
                    marginBottom: 16,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Shield style={{ width: 14, height: 14 }} />
                  Viewing organization in audit mode. Membership modifications require Administrator privileges.
                </div>
              )}

              {loadingMembers ? (
                <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>
                  Loading organization members...
                </div>
              ) : members.length === 0 ? (
                <div
                  style={{
                    padding: 32,
                    textAlign: "center",
                    background: "var(--bg-secondary)",
                    borderRadius: 8,
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <User style={{ width: 32, height: 32, opacity: 0.4, margin: "0 auto 12px" }} />
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
                    {user?.name || "Current Operator"} ({user?.email})
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 16 }}>
                    Role: {displayRole} · Organization: {user?.org?.name || "No Organization Assigned"}
                  </div>
                  <Link href="/org" className="btn btn-secondary btn-sm">
                    Manage Members in Organization Console →
                  </Link>
                </div>
              ) : (
                <div className="set-team-list">
                  {members.map((m) => (
                    <div key={m.user_id} className="set-team-card">
                      <div className="set-team-avatar">
                        {getInitials(m.name)}
                      </div>
                      <div className="set-team-info">
                        <div className="set-team-name">{m.name}</div>
                        <div className="set-team-email">{m.email}</div>
                      </div>
                      <span className="set-team-role">{m.role}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
