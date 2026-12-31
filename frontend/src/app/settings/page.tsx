"use client";
import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAuth, usePermissions } from "@/lib/auth";
import { getInitials } from "@/lib/format";
import {
  orgApi,
  type OrgMember,
  apiKeysApi,
  type ApiKeyItem,
  authProfileApi,
  mfaApi,
  workloadApi,
  type WorkloadProviderItem,
  billingApi,
  type BillingStatus,
} from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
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

type SettingsTab = "general" | "security" | "api" | "billing" | "notifications" | "team";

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

  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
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

  const [name, setName] = useState(user?.name || "");
  const [theme, setTheme] = useState("dark");
  const [timezone, setTimezone] = useState("UTC");
  const [notifications, setNotifications] = useState<NotifSetting[]>(DEFAULT_NOTIFICATIONS);

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(["*"]);
  const [newKeyExpiryDays, setNewKeyExpiryDays] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const [mfaSetupSecret, setMfaSetupSecret] = useState<string | null>(null);
  const [mfaSetupUri, setMfaSetupUri] = useState<string | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState("");
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[]>([]);
  const [mfaDisablePassword, setMfaDisablePassword] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  const [providers, setProviders] = useState<WorkloadProviderItem[]>([]);
  const [wpName, setWpName] = useState("");
  const [wpCloud, setWpCloud] = useState("aws");
  const [wpIssuer, setWpIssuer] = useState("");
  const [wpJwksUrl, setWpJwksUrl] = useState("");
  const [wpSubject, setWpSubject] = useState("*");
  const [creatingWp, setCreatingWp] = useState(false);

  useEffect(() => {
    if (user?.name) setName(user.name);
    const prefs = (user?.preferences || {}) as Record<string, unknown>;
    if (typeof prefs.theme === "string") setTheme(prefs.theme);
    else if (typeof window !== "undefined") setTheme(localStorage.getItem("velyrion_theme") || "dark");
    if (typeof prefs.timezone === "string") setTimezone(prefs.timezone);
    else if (typeof window !== "undefined") setTimezone(localStorage.getItem("velyrion_timezone") || "UTC");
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
    if (activeTab === "api" && !isViewer) loadApiKeys();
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
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)));
  };

  const savePreferences = async () => {
    setSaving(true);
    try {
      const notifMap: Record<string, boolean> = {};
      notifications.forEach((n) => {
        notifMap[n.id] = n.enabled;
      });
      await authProfileApi.updateProfile({
        name: name.trim() || undefined,
        preferences: { theme, timezone, notifications: notifMap },
      });
      if (typeof window !== "undefined") {
        localStorage.setItem("velyrion_theme", theme);
        localStorage.setItem("velyrion_timezone", timezone);
        const appliedTheme =
          theme === "system"
            ? window.matchMedia("(prefers-color-scheme: light)").matches
              ? "light"
              : "dark"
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

  const TABS: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "general", label: "General & Profile", icon: Settings },
    { id: "security", label: "Security & MFA", icon: Shield },
    { id: "api", label: "API Keys & Access", icon: Key },
    { id: "billing", label: "Billing & Plans", icon: CreditCard },
    { id: "notifications", label: "Notification Routing", icon: Bell },
    { id: "team", label: "Team & Organization", icon: Users },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Settings"
        description="Organization boundaries, credentials, MFA, billing, and operator preferences"
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
        {/* Tab Sidebar */}
        <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  "flex items-center gap-2.5 whitespace-nowrap rounded-lg border px-3.5 py-2.5 text-left text-[13px] transition-colors cursor-pointer",
                  active
                    ? "border-blue-500/35 bg-blue-500/10 font-semibold text-blue-400"
                    : "border-transparent font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab Content */}
        <Card>
          <CardContent className="p-6">
            {activeTab === "general" && (
              <div className="space-y-5">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Identity &amp; Workstation Profile
                </h2>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-500/15 text-base font-bold text-blue-400">
                      {getInitials(user?.name)}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {user?.name || "Authenticated Operator"}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">{user?.email}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusBadgeVariant(displayRole)}>Role: {displayRole}</Badge>
                    {user?.org && <Badge variant="secondary">Org: {user.org.name}</Badge>}
                  </div>
                </div>

                <div className="max-w-lg space-y-4">
                  <div>
                    <Label htmlFor="set-name">Display Name</Label>
                    <Input
                      id="set-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your Name"
                    />
                  </div>
                  <div>
                    <Label htmlFor="set-email">Registered Email</Label>
                    <Input id="set-email" value={user?.email || ""} disabled />
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Managed via organization identity provider
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="set-api">Gateway Endpoint (API Base URL)</Label>
                    <Input id="set-api" defaultValue={API_BASE} disabled />
                  </div>
                  <div>
                    <Label>Interface Theme</Label>
                    <div className="flex gap-2">
                      {["dark", "light", "system"].map((t) => (
                        <Button
                          key={t}
                          type="button"
                          size="sm"
                          variant={theme === t ? "default" : "secondary"}
                          className="capitalize"
                          onClick={() => setTheme(t)}
                        >
                          {t}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="set-tz">Telemetry Timezone</Label>
                    <Select id="set-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                      <option value="UTC">UTC (Coordinated Universal Time)</option>
                      <option value="America/New_York">Eastern Time (ET)</option>
                      <option value="America/Los_Angeles">Pacific Time (PT)</option>
                      <option value="Europe/London">London (GMT / BST)</option>
                      <option value="Asia/Kolkata">India Standard Time (IST)</option>
                      <option value="Asia/Tokyo">Japan Standard Time (JST)</option>
                    </Select>
                  </div>
                </div>

                <Button onClick={savePreferences} disabled={saving}>
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Saving..." : "Save Preferences"}
                </Button>
              </div>
            )}

            {activeTab === "security" && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Two-Factor Authentication (TOTP MFA)
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Protect your account with a 6-digit authenticator app (Google Authenticator, 1Password, Authy). Secrets are encrypted at rest with Fernet and backup codes are SHA-256 hashed.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4">
                  <div>
                    <div className="text-sm font-semibold">
                      Status:{" "}
                      <span className={user?.mfa_enabled ? "text-emerald-400" : "text-amber-400"}>
                        {user?.mfa_enabled ? "Enabled" : "Not Enabled"}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Email verification: {user?.email_verified ? "Verified" : "Unverified"}
                    </div>
                  </div>
                  {!user?.mfa_enabled && !mfaSetupSecret && (
                    <Button
                      size="sm"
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
                    </Button>
                  )}
                </div>

                {mfaSetupSecret && !user?.mfa_enabled && (
                  <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4">
                    <div className="text-[13px] font-semibold">Step 1 — Add to Authenticator App</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs text-cyan-400">
                        {mfaSetupSecret}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => copyValue(mfaSetupSecret, "mfa-secret")}
                      >
                        {copiedId === "mfa-secret" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        Copy Key
                      </Button>
                    </div>
                    {mfaSetupUri && (
                      <div className="break-all text-[11px] text-[var(--text-muted)]">
                        URI: <code>{mfaSetupUri}</code>
                      </div>
                    )}
                    <div className="pt-1 text-[13px] font-semibold">Step 2 — Verify 6-Digit Code</div>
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
                      className="flex flex-wrap gap-2"
                    >
                      <Input
                        placeholder="6-digit code"
                        value={mfaCodeInput}
                        onChange={(e) => setMfaCodeInput(e.target.value)}
                        required
                        className="max-w-[180px]"
                      />
                      <Button type="submit" size="sm" disabled={mfaBusy}>
                        {mfaBusy ? "Verifying..." : "Enable MFA"}
                      </Button>
                    </form>
                  </div>
                )}

                {mfaBackupCodes.length > 0 && (
                  <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] p-4">
                    <div className="text-xs font-bold text-emerald-400">
                      Save these 8 one-time recovery codes now — they will never be shown again:
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {mfaBackupCodes.map((c) => (
                        <code
                          key={c}
                          className="rounded-md bg-[var(--bg-primary)] px-2 py-1 text-center text-xs"
                        >
                          {c}
                        </code>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => copyValue(mfaBackupCodes.join("\n"), "mfa-backup")}
                    >
                      Copy All Backup Codes
                    </Button>
                  </div>
                )}

                {user?.mfa_enabled && (
                  <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4">
                    <div className="text-[13px] font-semibold">Disable Two-Factor Authentication</div>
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
                      className="flex flex-wrap gap-2"
                    >
                      <Input
                        type="password"
                        placeholder="Current password"
                        value={mfaDisablePassword}
                        onChange={(e) => setMfaDisablePassword(e.target.value)}
                        className="max-w-[200px]"
                      />
                      <Input
                        placeholder="6-digit or backup code"
                        value={mfaCodeInput}
                        onChange={(e) => setMfaCodeInput(e.target.value)}
                        required
                        className="max-w-[190px]"
                      />
                      <Button type="submit" variant="destructive" size="sm" disabled={mfaBusy}>
                        {mfaBusy ? "Disabling..." : "Disable MFA"}
                      </Button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {activeTab === "api" && (
              <div className="space-y-5">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Organization API Keys (<code className="text-sm">vlr_sk_...</code>)
                </h2>

                {isViewer ? (
                  <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-7 text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-400">
                      <Lock className="h-6 w-6" />
                    </div>
                    <h3 className="mb-2 text-base font-bold text-red-400">Credential Access Restricted</h3>
                    <p className="mx-auto mb-3 max-w-md text-[13px] text-[var(--text-secondary)]">
                      You are signed in with the <strong>Viewer</strong> role. Organization API keys and agent deployment secrets are only accessible to Administrators and Operators.
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Contact your organization administrator to request elevated permissions.
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-[var(--text-muted)]">
                      Create scoped <code>vlr_sk_</code> keys for your organization&apos;s agents and SDK clients. Keys are hashed with SHA-256 and never stored in plaintext.
                    </p>

                    <form onSubmit={handleCreateKey} className="space-y-2.5">
                      <div className="flex flex-wrap gap-2.5">
                        <Input
                          value={newKeyName}
                          onChange={(e) => setNewKeyName(e.target.value)}
                          placeholder="e.g. Production LangChain Fleet"
                          className="min-w-[200px] flex-1"
                          required
                        />
                        <Select
                          value={newKeyExpiryDays}
                          onChange={(e) => setNewKeyExpiryDays(e.target.value)}
                          className="w-44"
                          aria-label="API key expiration"
                        >
                          <option value="">No expiration</option>
                          <option value="7">Expires in 7 days</option>
                          <option value="30">Expires in 30 days</option>
                          <option value="90">Expires in 90 days</option>
                          <option value="365">Expires in 1 year</option>
                        </Select>
                        <Button type="submit" disabled={creatingKey || !newKeyName.trim()}>
                          <Plus className="h-3.5 w-3.5" />
                          {creatingKey ? "Generating..." : "Create API Key"}
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-[var(--text-muted)]">Scopes:</span>
                        {["*", "events:write", "agents:read", "mcp:invoke", "approvals:read"].map((scope) => (
                          <label
                            key={scope}
                            className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]"
                          >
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

                    {revealedSecret && (
                      <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] p-4">
                        <div className="text-xs font-bold text-emerald-400">
                          Copy your new API key now — for security, it will never be displayed again:
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="flex-1 break-all rounded bg-[var(--bg-primary)] px-3 py-1.5 text-xs text-cyan-400">
                            {revealedSecret}
                          </code>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => copyValue(revealedSecret, "new-secret")}
                          >
                            {copiedId === "new-secret" ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedId === "new-secret" ? "Copied" : "Copy Key"}
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {loadingKeys ? (
                        <div className="py-5 text-center text-xs text-[var(--text-muted)]">
                          Loading organization API keys...
                        </div>
                      ) : apiKeys.length === 0 ? (
                        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-6 text-center text-xs text-[var(--text-muted)]">
                          No organization API keys yet. Create one above to authenticate your SDK agents.
                        </div>
                      ) : (
                        apiKeys.map((k) => (
                          <div
                            key={k.key_id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5"
                          >
                            <div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">{k.name}</div>
                              <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                                {k.key_prefix} · Created {new Date(k.created_at).toLocaleDateString()}
                                {k.last_used_at
                                  ? ` · Last used ${new Date(k.last_used_at).toLocaleDateString()}`
                                  : " · Never used"}
                                {k.expires_at
                                  ? ` · Expires ${new Date(k.expires_at).toLocaleDateString()}`
                                  : " · No expiry"}
                              </div>
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {(k.scopes && k.scopes.length > 0 ? k.scopes : ["*"]).map((sc) => (
                                  <Badge key={sc}>{sc}</Badge>
                                ))}
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-red-400 hover:text-red-300"
                              onClick={() => handleRevokeKey(k.key_id, k.name)}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Revoke
                            </Button>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4">
                      <div className="mb-1.5 text-[13px] font-semibold">SDK Agent Integration</div>
                      <p className="mb-2.5 text-xs text-[var(--text-muted)]">
                        Pass your organization key into the Python SDK or environment variables:
                      </p>
                      <pre className="overflow-x-auto rounded-md bg-[var(--bg-primary)] px-3.5 py-2.5 text-xs text-cyan-400">
                        {`export VELYRION_API_URL="${API_BASE}"\nexport VELYRION_API_KEY="${revealedSecret || "vlr_sk_your_org_key"}"`}
                      </pre>
                    </div>

                    <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                      <div>
                        <h3 className="text-sm font-bold">
                          Workload Identity Federation (AWS / Azure / GCP / K8s OIDC)
                        </h3>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">
                          Allow cloud workloads to exchange signed OIDC tokens via{" "}
                          <code>POST /api/auth/workload</code> instead of static <code>vlr_sk_...</code> secrets.
                        </p>
                      </div>

                      {isAdmin && (
                        <form
                          onSubmit={handleCreateProvider}
                          className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                        >
                          <Input
                            placeholder="Name (e.g. Prod EKS)"
                            value={wpName}
                            onChange={(e) => setWpName(e.target.value)}
                            required
                          />
                          <Select value={wpCloud} onChange={(e) => setWpCloud(e.target.value)}>
                            <option value="aws">AWS</option>
                            <option value="azure">Azure</option>
                            <option value="gcp">GCP</option>
                            <option value="kubernetes">Kubernetes</option>
                            <option value="custom">Custom OIDC</option>
                          </Select>
                          <Input
                            placeholder="Issuer URL (https://...)"
                            value={wpIssuer}
                            onChange={(e) => setWpIssuer(e.target.value)}
                            required
                          />
                          <Input
                            placeholder="JWKS URL (https://...)"
                            value={wpJwksUrl}
                            onChange={(e) => setWpJwksUrl(e.target.value)}
                            required
                          />
                          <Input
                            placeholder="Subject pattern (*)"
                            value={wpSubject}
                            onChange={(e) => setWpSubject(e.target.value)}
                          />
                          <Button type="submit" size="sm" disabled={creatingWp}>
                            <Plus className="h-3.5 w-3.5" />
                            {creatingWp ? "Adding..." : "Add OIDC Provider"}
                          </Button>
                        </form>
                      )}

                      {providers.length === 0 ? (
                        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4 text-xs text-[var(--text-muted)]">
                          No federated cloud OIDC providers configured yet.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {providers.map((p) => (
                            <div
                              key={p.provider_id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-sm font-semibold">
                                  {p.name} <Badge variant="success">{p.cloud}</Badge>
                                </div>
                                <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-muted)]">
                                  iss: {p.issuer} · sub: {p.subject_pattern}
                                </div>
                              </div>
                              {isAdmin && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-red-400 hover:text-red-300"
                                  onClick={() => handleDeleteProvider(p.provider_id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Remove
                                </Button>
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

            {activeTab === "billing" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Billing &amp; Subscription Plans
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Manage your organization&apos;s plan, agent/member quotas, and Stripe subscription. Plan upgrades apply strictly after verified Stripe webhook confirmation.
                  </p>
                </div>

                {loadingBilling ? (
                  <div className="py-8 text-center text-sm text-[var(--text-muted)]">
                    Loading billing status...
                  </div>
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
                            <Badge
                              variant={statusBadgeVariant(
                                billing.billing_status === "none" ? billing.plan : billing.billing_status
                              )}
                            >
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
                                        toast(
                                          err instanceof Error ? err.message : "Failed to open billing portal",
                                          "error"
                                        );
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

            {activeTab === "notifications" && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">Notification Routing</h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Configure threshold alerts and operational digest triggers (persisted to your profile).
                  </p>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
                  {notifications.map((n) => (
                    <div key={n.id} className="flex items-center justify-between gap-4 p-4">
                      <div>
                        <div className="text-[13px] font-semibold text-[var(--text-primary)]">{n.label}</div>
                        <div className="mt-0.5 text-xs text-[var(--text-muted)]">{n.description}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={n.enabled}
                        aria-label={n.label}
                        className={cn(
                          "relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer",
                          n.enabled ? "bg-emerald-500" : "bg-slate-600"
                        )}
                        onClick={() => toggleNotif(n.id)}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform",
                            n.enabled && "translate-x-5"
                          )}
                        />
                      </button>
                    </div>
                  ))}
                </div>

                <Button onClick={savePreferences} disabled={saving}>
                  {saving ? "Saving..." : "Save Notification Preferences"}
                </Button>
              </div>
            )}

            {activeTab === "team" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text-primary)]">Organization Roster</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Active members with access to {user?.org?.name || "this workspace"}.
                    </p>
                  </div>
                  <Link href="/org">
                    <Button size="sm">
                      <Building2 className="h-3.5 w-3.5" />
                      Full Org Console <ExternalLink className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] uppercase text-[var(--text-muted)]">Active Plan</div>
                    <div className="mt-0.5 text-sm font-bold capitalize text-cyan-400">
                      {user?.org?.plan || "starter"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--text-muted)]">Workspace Scope</div>
                    <div className="mt-0.5 text-sm font-semibold">
                      {user?.org?.name || "Personal Workspace"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-[var(--text-muted)]">Your Role</div>
                    <div className="mt-0.5 text-sm font-semibold">{displayRole}</div>
                  </div>
                  <div className="flex items-center sm:justify-end">
                    <Link href="/org">
                      <Button variant="ghost" size="sm">
                        View Quota &amp; Members →
                      </Button>
                    </Link>
                  </div>
                </div>

                {isViewer && (
                  <div className="flex items-center gap-2 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-cyan-400">
                    <Shield className="h-3.5 w-3.5 shrink-0" />
                    Viewing organization in audit mode. Membership modifications require Administrator privileges.
                  </div>
                )}

                {loadingMembers ? (
                  <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                    Loading organization members...
                  </div>
                ) : members.length === 0 ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-8 text-center">
                    <User className="mx-auto mb-3 h-8 w-8 opacity-40" />
                    <div className="mb-1 text-sm font-semibold">
                      {user?.name || "Current Operator"} ({user?.email})
                    </div>
                    <div className="mb-4 text-xs text-[var(--text-muted)]">
                      Role: {displayRole} · Organization: {user?.org?.name || "No Organization Assigned"}
                    </div>
                    <Link href="/org">
                      <Button variant="secondary" size="sm">
                        Manage Members in Organization Console →
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
                    {members.map((m) => (
                      <div key={m.user_id} className="flex items-center gap-3 p-3.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-xs font-bold text-blue-400">
                          {getInitials(m.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[var(--text-primary)]">{m.name}</div>
                          <div className="truncate text-xs text-[var(--text-muted)]">{m.email}</div>
                        </div>
                        <Badge variant={statusBadgeVariant(m.role)}>{m.role}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
