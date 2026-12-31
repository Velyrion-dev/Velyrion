"use client";
import React, { useEffect, useState, useCallback } from "react";
import {
  Lock,
  BarChart3,
  Users,
  Building2,
  FileText,
  AlertCircle,
  Check,
  CheckCircle2,
  XCircle,
  Bot,
  Mail,
  RefreshCw,
  Crown,
  Folder,
  Trash2,
  Ban,
  LogOut,
  KeyRound,
  ShieldCheck,
  Plus,
  Search,
  RotateCcw,
  Archive,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { platformAdmin } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDate, formatDateTime, getInitials } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, statusBadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Tab = "overview" | "users" | "orgs" | "platform_audit" | "org_audit";

interface UserSessionRow {
  token_id: string;
  created_at: string;
  expires_at: string;
}

interface OrgApiKeyRow {
  key_id: string;
  name: string;
  key_prefix: string;
  active: boolean;
  last_used_at: string;
  created_at: string;
}

export default function PlatformAdminPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [users, setUsers] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [orgs, setOrgs] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [platformLogs, setPlatformLogs] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [orgAuditLogs, setOrgAuditLogs] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [assignDraft, setAssignDraft] = useState<Record<string, { orgId: string; role: string }>>({});
  const [userSearch, setUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<"all" | "active" | "suspended" | "orphan">("all");
  const [orgSearch, setOrgSearch] = useState("");
  const [orgFilter, setOrgFilter] = useState<"all" | "active" | "suspended" | "archived">("all");
  const [showArchivedOrgs, setShowArchivedOrgs] = useState(false);

  const [expandedUserSessions, setExpandedUserSessions] = useState<Record<string, UserSessionRow[] | null>>({});
  const [expandedOrgKeys, setExpandedOrgKeys] = useState<Record<string, OrgApiKeyRow[] | null>>({});

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);
  const [reasonModal, setReasonModal] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    placeholder: string;
    onSubmit: (reason: string) => Promise<void>;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState("");

  const isAdmin = user?.role === "ADMIN";

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const s = await platformAdmin.getStats();
      setStats(s as Record<string, number>);
      if (tab === "users") {
        const [uList, oList] = await Promise.all([platformAdmin.getUsers(), platformAdmin.getOrgs(false)]);
        setUsers(uList);
        setOrgs(oList);
      } else if (tab === "orgs") {
        setOrgs(await platformAdmin.getOrgs(showArchivedOrgs || orgFilter === "archived"));
      } else if (tab === "platform_audit") {
        setPlatformLogs(await platformAdmin.getPlatformAuditLog(100));
      } else if (tab === "org_audit") {
        setOrgAuditLogs(await platformAdmin.getAuditLog(100));
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Access denied");
    } finally {
      setLoading(false);
    }
  }, [tab, showArchivedOrgs, orgFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(""), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

  const toggleUserSessions = async (userId: string) => {
    if (userId in expandedUserSessions) {
      setExpandedUserSessions((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      return;
    }
    setExpandedUserSessions((prev) => ({ ...prev, [userId]: null }));
    try {
      const rows = await platformAdmin.getUserSessions(userId);
      setExpandedUserSessions((prev) => ({ ...prev, [userId]: rows }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
      setExpandedUserSessions((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
    }
  };

  const toggleOrgKeys = async (orgId: string) => {
    if (orgId in expandedOrgKeys) {
      setExpandedOrgKeys((prev) => {
        const next = { ...prev };
        delete next[orgId];
        return next;
      });
      return;
    }
    setExpandedOrgKeys((prev) => ({ ...prev, [orgId]: null }));
    try {
      const rows = await platformAdmin.getOrgApiKeys(orgId);
      setExpandedOrgKeys((prev) => ({ ...prev, [orgId]: rows }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load API keys");
      setExpandedOrgKeys((prev) => {
        const next = { ...prev };
        delete next[orgId];
        return next;
      });
    }
  };

  if (!isAdmin) {
    return (
      <div className="console-page py-12 text-center">
        <h1 className="mb-3 text-2xl font-bold text-red-400">Access Denied</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Platform admin privileges required. Your role: <strong>{user?.role}</strong>
        </p>
      </div>
    );
  }

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchText = !q || u.email.toLowerCase().includes(q) || (u.name || "").toLowerCase().includes(q);
    if (!matchText) return false;
    if (userFilter === "active") return !u.is_suspended;
    if (userFilter === "suspended") return !!u.is_suspended;
    if (userFilter === "orphan") return !u.orgs || u.orgs.length === 0;
    return true;
  });

  const filteredOrgs = orgs.filter((o) => {
    const q = orgSearch.trim().toLowerCase();
    const matchText =
      !q ||
      o.name.toLowerCase().includes(q) ||
      o.slug.toLowerCase().includes(q) ||
      (o.owner_email || "").toLowerCase().includes(q);
    if (!matchText) return false;
    if (orgFilter === "archived") return !!o.deleted_at;
    if (orgFilter === "suspended") return !!o.is_suspended && !o.deleted_at;
    if (orgFilter === "active") return !o.is_suspended && !o.deleted_at;
    return true;
  });

  const TABS = [
    { key: "overview" as Tab, label: "Overview", icon: BarChart3 },
    { key: "users" as Tab, label: "Users", icon: Users },
    { key: "orgs" as Tab, label: "Organizations", icon: Building2 },
    { key: "platform_audit" as Tab, label: "Admin Audit", icon: ShieldCheck },
    { key: "org_audit" as Tab, label: "Tenant Audit", icon: FileText },
  ];

  const STAT_CARDS: { label: string; value: number; icon: React.ComponentType<{ className?: string }>; accent: "blue" | "red" | "purple" | "yellow" | "green" | "cyan" }[] = stats
    ? [
        { label: "Total Users", value: stats.total_users, icon: Users, accent: "blue" },
        { label: "Suspended Users", value: stats.suspended_users || 0, icon: Ban, accent: "red" },
        { label: "Active Orgs", value: stats.total_orgs, icon: Building2, accent: "purple" },
        { label: "Suspended Orgs", value: stats.suspended_orgs || 0, icon: Lock, accent: "red" },
        { label: "Archived Orgs", value: stats.archived_orgs || 0, icon: Archive, accent: "yellow" },
        { label: "Total Agents", value: stats.total_agents, icon: Bot, accent: "green" },
        { label: "Locked Agents", value: stats.locked_agents, icon: Lock, accent: "yellow" },
        { label: "Pending Invites", value: stats.pending_invitations, icon: AlertCircle, accent: "cyan" },
      ]
    : [];

  const ACTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
    INVITE_SENT: Mail,
    ROLE_CHANGE: RefreshCw,
    MEMBER_REMOVED: AlertCircle,
    TRANSFER_OWNERSHIP: Crown,
    GROUP_CREATED: Folder,
    GROUP_DELETED: Trash2,
  };

  return (
    <div className="console-page space-y-5">
      <PageHeader
        title="Platform Admin Console"
        description="Account lifecycle, soft-delete archives, per-session & per-key revocation, role assignment, and immutable admin audit trail"
      />

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-400">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            className="cursor-pointer rounded p-0.5 hover:bg-red-500/15"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[13px] text-emerald-400">
          {success}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] pb-2.5">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-2 text-[13px] transition-colors cursor-pointer",
                active
                  ? "border-blue-500/35 bg-blue-500/12 font-semibold text-blue-400"
                  : "border-transparent font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {loading && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[var(--text-muted)]">
            Loading platform metrics...
          </CardContent>
        </Card>
      )}

      {/* Overview Tab */}
      {!loading && tab === "overview" && stats && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {STAT_CARDS.map((s) => {
              const Icon = s.icon;
              return (
                <StatCard
                  key={s.label}
                  label={s.label}
                  value={s.value}
                  accent={s.accent}
                  icon={<Icon className="h-4 w-4" />}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setTab("users")}
              className="rounded-xl border border-blue-500/30 bg-[var(--bg-card)] p-5 text-center text-sm font-semibold text-blue-400 transition-colors hover:bg-blue-500/10 cursor-pointer"
            >
              Manage Users &amp; Sessions →
            </button>
            <button
              type="button"
              onClick={() => setTab("orgs")}
              className="rounded-xl border border-violet-500/30 bg-[var(--bg-card)] p-5 text-center text-sm font-semibold text-violet-400 transition-colors hover:bg-violet-500/10 cursor-pointer"
            >
              Manage Organizations &amp; Keys →
            </button>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {!loading && tab === "users" && (
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Platform Users ({filteredUsers.length}/{users.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <Input
                    placeholder="Search email or name..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    className="w-52 pl-8"
                  />
                </div>
                <Select
                  className="w-44"
                  value={userFilter}
                  onChange={(e) => setUserFilter(e.target.value as "all" | "active" | "suspended" | "orphan")}
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="orphan">Orphans (No Org)</option>
                </Select>
              </div>
            </div>

            <Table className="min-w-[920px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Platform Role</TableHead>
                  <TableHead>Sessions</TableHead>
                  <TableHead>Organizations &amp; Assignment</TableHead>
                  <TableHead>Verified</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Controls</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="py-8 text-center text-[var(--text-muted)]">
                      No users match the current filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredUsers.map((u) => {
                    const draft = assignDraft[u.user_id] || { orgId: orgs[0]?.org_id || "", role: "VIEWER" };
                    const isExpanded = u.user_id in expandedUserSessions;
                    const sessionRows = expandedUserSessions[u.user_id];
                    return (
                      <React.Fragment key={u.user_id}>
                        <TableRow>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {u.avatar_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={u.avatar_url} alt="" className="h-6 w-6 rounded-full" />
                              ) : (
                                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[11px] font-semibold text-white">
                                  {getInitials(u.name)}
                                </span>
                              )}
                              <div>
                                <div className="text-[13px] font-medium text-[var(--text-primary)]">{u.name}</div>
                                <div className="text-[11.5px] text-[var(--text-muted)]">{u.email}</div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={u.is_suspended ? "destructive" : "success"} title={u.suspended_reason || undefined}>
                              {u.is_suspended ? "SUSPENDED" : "ACTIVE"}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Select
                              className="h-7 w-28 px-2 text-xs"
                              value={u.role}
                              onChange={async (e) => {
                                if (u.user_id === user?.user_id) {
                                  toast("Cannot change your own platform role", "error");
                                  return;
                                }
                                try {
                                  await platformAdmin.changeUserRole(u.user_id, e.target.value);
                                  setSuccess(`Role updated for ${u.email}`);
                                  loadData();
                                } catch (err: unknown) {
                                  setError(err instanceof Error ? err.message : "Failed to update role");
                                }
                              }}
                            >
                              <option value="ADMIN">ADMIN</option>
                              <option value="OPERATOR">OPERATOR</option>
                              <option value="VIEWER">VIEWER</option>
                            </Select>
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleUserSessions(u.user_id)}
                            >
                              <span>{u.active_sessions ?? 0}</span>
                              {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            </Button>
                          </TableCell>
                          <TableCell>
                            <div className="mb-1.5 flex flex-wrap gap-1">
                              {u.orgs?.length > 0 ? (
                                u.orgs.map((o: { org_id: string; name: string; role: string }) => (
                                  <span
                                    key={o.org_id}
                                    className="inline-flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-400"
                                  >
                                    {o.name} ({o.role})
                                    <button
                                      type="button"
                                      title="Remove from org"
                                      className="cursor-pointer leading-none hover:text-white"
                                      onClick={() =>
                                        setConfirmState({
                                          title: "Remove Org Membership",
                                          message: `Remove ${u.email} from "${o.name}"?`,
                                          confirmLabel: "Remove",
                                          action: async () => {
                                            try {
                                              await platformAdmin.removeOrgMember(o.org_id, u.user_id);
                                              setSuccess(`Removed ${u.email} from ${o.name}`);
                                              loadData();
                                            } catch (err: unknown) {
                                              setError(err instanceof Error ? err.message : "Failed to remove member");
                                            }
                                          },
                                        })
                                      }
                                    >
                                      &times;
                                    </button>
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11.5px] text-amber-400">Orphan (no org)</span>
                              )}
                            </div>
                            {orgs.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                <Select
                                  className="h-6 max-w-[130px] px-1.5 text-[11px]"
                                  value={draft.orgId}
                                  onChange={(e) =>
                                    setAssignDraft((prev) => ({
                                      ...prev,
                                      [u.user_id]: { ...draft, orgId: e.target.value },
                                    }))
                                  }
                                >
                                  {orgs.map((o) => (
                                    <option key={o.org_id} value={o.org_id}>
                                      {o.name}
                                    </option>
                                  ))}
                                </Select>
                                <Select
                                  className="h-6 w-28 px-1.5 text-[11px]"
                                  value={draft.role}
                                  onChange={(e) =>
                                    setAssignDraft((prev) => ({
                                      ...prev,
                                      [u.user_id]: { ...draft, role: e.target.value },
                                    }))
                                  }
                                >
                                  <option value="VIEWER">VIEWER</option>
                                  <option value="OPERATOR">OPERATOR</option>
                                  <option value="ADMIN">ADMIN</option>
                                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                                </Select>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="h-6 px-2 text-[11px]"
                                  onClick={async () => {
                                    if (!draft.orgId) return;
                                    try {
                                      await platformAdmin.assignOrgMemberRole(draft.orgId, u.user_id, draft.role);
                                      setSuccess(`Assigned ${u.email} as ${draft.role}`);
                                      loadData();
                                    } catch (err: unknown) {
                                      setError(err instanceof Error ? err.message : "Failed to assign member");
                                    }
                                  }}
                                >
                                  <Plus className="h-3 w-3" /> Assign
                                </Button>
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <span className="inline-flex items-center gap-1">
                              {u.email_verified ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-label="Verified" />
                              ) : (
                                <XCircle className="h-4 w-4 text-[var(--text-muted)]" aria-label="Unverified" />
                              )}
                              {u.google_id && <Check className="h-3 w-3 text-cyan-400" aria-label="Google linked" />}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{formatDate(u.created_at)}</TableCell>
                          <TableCell>
                            {u.user_id !== user?.user_id ? (
                              <div className="flex flex-wrap gap-1.5">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    setConfirmState({
                                      title: "Force Logout",
                                      message: `Revoke all active refresh tokens for ${u.email}?`,
                                      confirmLabel: "Revoke All",
                                      action: async () => {
                                        try {
                                          const res = await platformAdmin.revokeUserSessions(u.user_id);
                                          setSuccess(res.message);
                                          setExpandedUserSessions((prev) => {
                                            const next = { ...prev };
                                            delete next[u.user_id];
                                            return next;
                                          });
                                          loadData();
                                        } catch (err: unknown) {
                                          setError(err instanceof Error ? err.message : "Failed to revoke sessions");
                                        }
                                      },
                                    })
                                  }
                                >
                                  <LogOut className="h-3 w-3" /> Logout All
                                </Button>
                                {u.is_suspended ? (
                                  <Button
                                    type="button"
                                    variant="success"
                                    size="sm"
                                    onClick={async () => {
                                      try {
                                        await platformAdmin.unsuspendUser(u.user_id);
                                        setSuccess(`Reactivated ${u.email}`);
                                        loadData();
                                      } catch (err: unknown) {
                                        setError(err instanceof Error ? err.message : "Failed to reactivate user");
                                      }
                                    }}
                                  >
                                    Reactivate
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="warning"
                                    size="sm"
                                    onClick={() => {
                                      setReasonInput("");
                                      setReasonModal({
                                        title: "Suspend User",
                                        message: `Suspend ${u.email} and revoke all active sessions immediately.`,
                                        confirmLabel: "Suspend User",
                                        placeholder: "Reason shown to the user (e.g. Policy violation, compromised account)",
                                        onSubmit: async (reason) => {
                                          const res = await platformAdmin.suspendUser(u.user_id, reason);
                                          setSuccess(res.message);
                                          loadData();
                                        },
                                      });
                                    }}
                                  >
                                    Suspend
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() =>
                                    setConfirmState({
                                      title: "Delete User",
                                      message: `Permanently delete ${u.email}? This action cannot be undone.`,
                                      confirmLabel: "Delete User",
                                      action: async () => {
                                        try {
                                          await platformAdmin.deleteUser(u.user_id);
                                          setSuccess(`User ${u.email} deleted`);
                                          loadData();
                                        } catch (err: unknown) {
                                          setError(err instanceof Error ? err.message : "Failed to delete user");
                                        }
                                      },
                                    })
                                  }
                                >
                                  Delete
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">You</span>
                            )}
                          </TableCell>
                        </TableRow>
                        {isExpanded && (
                          <TableRow key={`${u.user_id}-sessions`} className="hover:bg-transparent">
                            <TableCell colSpan={8} className="bg-[var(--bg-secondary)] px-4 py-3">
                              <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                                Active Refresh Sessions for {u.email}
                              </div>
                              {sessionRows === null ? (
                                <div className="text-xs text-[var(--text-muted)]">Loading sessions...</div>
                              ) : sessionRows.length === 0 ? (
                                <div className="text-xs text-[var(--text-muted)]">No active refresh sessions.</div>
                              ) : (
                                <div className="flex flex-col gap-1.5">
                                  {sessionRows.map((s) => (
                                    <div key={s.token_id} className="flex items-center justify-between gap-2 text-xs">
                                      <span>
                                        <code>{s.token_id.slice(0, 12)}…</code> · Issued {formatDateTime(s.created_at)} ·
                                        Expires {formatDate(s.expires_at)}
                                      </span>
                                      <Button
                                        type="button"
                                        variant="destructive"
                                        size="sm"
                                        className="h-6 px-2 text-[11px]"
                                        onClick={async () => {
                                          try {
                                            await platformAdmin.revokeUserSession(u.user_id, s.token_id);
                                            setSuccess(`Session ${s.token_id.slice(0, 8)} revoked`);
                                            setExpandedUserSessions((prev) => ({
                                              ...prev,
                                              [u.user_id]: (prev[u.user_id] || []).filter(
                                                (x) => x.token_id !== s.token_id
                                              ),
                                            }));
                                            loadData();
                                          } catch (err: unknown) {
                                            setError(err instanceof Error ? err.message : "Failed to revoke session");
                                          }
                                        }}
                                      >
                                        Revoke
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Orgs Tab */}
      {!loading && tab === "orgs" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Organizations ({filteredOrgs.length}/{orgs.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  placeholder="Search org, slug, or owner..."
                  value={orgSearch}
                  onChange={(e) => setOrgSearch(e.target.value)}
                  className="w-56 pl-8"
                />
              </div>
              <Select
                className="w-36"
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value as "all" | "active" | "suspended" | "archived")}
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="archived">Archived</option>
              </Select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={showArchivedOrgs || orgFilter === "archived"}
                  onChange={(e) => setShowArchivedOrgs(e.target.checked)}
                />
                Show Archived
              </label>
            </div>
          </div>

          <div className="space-y-3.5">
            {filteredOrgs.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-[var(--text-muted)]">
                  No organizations match the current filter.
                </CardContent>
              </Card>
            ) : (
              filteredOrgs.map((o) => {
                const isArchived = !!o.deleted_at;
                const keysExpanded = o.org_id in expandedOrgKeys;
                const keyRows = expandedOrgKeys[o.org_id];
                return (
                  <Card key={o.org_id} className={isArchived ? "opacity-85" : undefined}>
                    <CardContent className="space-y-3 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-[var(--text-primary)]">{o.name}</h3>
                            <Badge
                              variant={isArchived ? "warning" : o.is_suspended ? "destructive" : "success"}
                              title={o.suspended_reason || undefined}
                            >
                              {isArchived ? "ARCHIVED" : o.is_suspended ? "SUSPENDED" : "ACTIVE"}
                            </Badge>
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-secondary)]">
                            Slug: <code>{o.slug}</code> · Owner: {o.owner_email} · Created: {formatDate(o.created_at)}
                            {isArchived && <> · Archived: {formatDate(o.deleted_at)}</>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={statusBadgeVariant(o.plan)}>{o.plan}</Badge>
                          <Button type="button" variant="secondary" size="sm" onClick={() => toggleOrgKeys(o.org_id)}>
                            <KeyRound className="h-3 w-3" /> Keys ({o.active_api_keys ?? 0})
                            {keysExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          </Button>
                          {isArchived ? (
                            <>
                              <Button
                                type="button"
                                variant="success"
                                size="sm"
                                onClick={async () => {
                                  try {
                                    await platformAdmin.restoreOrg(o.org_id);
                                    setSuccess(`Org "${o.name}" restored`);
                                    loadData();
                                  } catch (err: unknown) {
                                    setError(err instanceof Error ? err.message : "Failed to restore org");
                                  }
                                }}
                              >
                                <RotateCcw className="h-3 w-3" /> Restore
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() =>
                                  setConfirmState({
                                    title: "Permanent Delete",
                                    message: `IRREVERSIBLY purge "${o.name}" and unlink its agents? This cannot be undone.`,
                                    confirmLabel: "Purge Permanently",
                                    action: async () => {
                                      try {
                                        await platformAdmin.deleteOrg(o.org_id, true);
                                        setSuccess(`Org "${o.name}" permanently deleted`);
                                        loadData();
                                      } catch (err: unknown) {
                                        setError(err instanceof Error ? err.message : "Failed to purge org");
                                      }
                                    },
                                  })
                                }
                              >
                                Purge
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  setConfirmState({
                                    title: "Revoke All API Keys",
                                    message: `Disable all ${o.active_api_keys ?? 0} active API key(s) for "${o.name}" immediately?`,
                                    confirmLabel: "Revoke All Keys",
                                    action: async () => {
                                      try {
                                        const res = await platformAdmin.revokeOrgApiKeys(o.org_id);
                                        setSuccess(res.message);
                                        setExpandedOrgKeys((prev) => {
                                          const next = { ...prev };
                                          delete next[o.org_id];
                                          return next;
                                        });
                                        loadData();
                                      } catch (err: unknown) {
                                        setError(err instanceof Error ? err.message : "Failed to revoke keys");
                                      }
                                    },
                                  })
                                }
                              >
                                Revoke All Keys
                              </Button>
                              {o.is_suspended ? (
                                <Button
                                  type="button"
                                  variant="success"
                                  size="sm"
                                  onClick={async () => {
                                    try {
                                      await platformAdmin.unsuspendOrg(o.org_id);
                                      setSuccess(`Org "${o.name}" reactivated`);
                                      loadData();
                                    } catch (err: unknown) {
                                      setError(err instanceof Error ? err.message : "Failed to reactivate org");
                                    }
                                  }}
                                >
                                  Reactivate
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  variant="warning"
                                  size="sm"
                                  onClick={() => {
                                    setReasonInput("");
                                    setReasonModal({
                                      title: "Suspend Organization",
                                      message: `Suspend "${o.name}" — immediately blocks non-admin JWT sessions and SDK API keys.`,
                                      confirmLabel: "Suspend Org",
                                      placeholder: "Reason shown to org members (e.g. Billing hold, security incident)",
                                      onSubmit: async (reason) => {
                                        await platformAdmin.suspendOrg(o.org_id, reason);
                                        setSuccess(`Org "${o.name}" suspended`);
                                        loadData();
                                      },
                                    });
                                  }}
                                >
                                  Suspend
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() =>
                                  setConfirmState({
                                    title: "Archive Organization",
                                    message: `Soft-delete "${o.name}"? Active API keys, webhooks, and MCP servers will be disabled immediately. You can restore it later from Show Archived.`,
                                    confirmLabel: "Archive Org",
                                    action: async () => {
                                      try {
                                        await platformAdmin.deleteOrg(o.org_id, false);
                                        setSuccess(`Org "${o.name}" archived`);
                                        loadData();
                                      } catch (err: unknown) {
                                        setError(err instanceof Error ? err.message : "Failed to archive org");
                                      }
                                    },
                                  })
                                }
                              >
                                Archive
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-5 text-xs font-medium">
                        <span className="text-blue-400">{o.member_count}/{o.max_members} members</span>
                        <span className="text-emerald-400">{o.agent_count}/{o.max_agents} agents</span>
                        <span className="text-amber-400">{o.group_count} groups</span>
                      </div>

                      {!isArchived && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-xs text-[var(--text-muted)]">Plan (Staff Only):</span>
                          {["free", "pro", "enterprise"].map((p) => (
                            <Button
                              key={p}
                              type="button"
                              variant={o.plan === p ? "default" : "secondary"}
                              size="sm"
                              className="capitalize"
                              onClick={async () => {
                                try {
                                  await platformAdmin.updateOrg(o.org_id, { plan: p });
                                  setSuccess(`${o.name} plan updated to ${p}`);
                                  loadData();
                                } catch (err: unknown) {
                                  setError(err instanceof Error ? err.message : "Failed to update plan");
                                }
                              }}
                            >
                              {p}
                            </Button>
                          ))}
                        </div>
                      )}

                      {keysExpanded && (
                        <div className="rounded-lg bg-[var(--bg-secondary)] p-3.5">
                          <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                            API Keys for {o.name}
                          </div>
                          {keyRows === null ? (
                            <div className="text-xs text-[var(--text-muted)]">Loading keys...</div>
                          ) : keyRows.length === 0 ? (
                            <div className="text-xs text-[var(--text-muted)]">No API keys created for this org.</div>
                          ) : (
                            <div className="flex flex-col gap-1.5">
                              {keyRows.map((k) => (
                                <div key={k.key_id} className="flex items-center justify-between gap-2 text-xs">
                                  <span>
                                    <strong>{k.name}</strong> · <code>{k.key_prefix}</code> ·{" "}
                                    <span className={k.active ? "text-emerald-400" : "text-[var(--text-muted)]"}>
                                      {k.active ? "Active" : "Revoked"}
                                    </span>
                                    {k.last_used_at && <> · Last used {formatDateTime(k.last_used_at)}</>}
                                  </span>
                                  {k.active && (
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="sm"
                                      className="h-6 px-2 text-[11px]"
                                      onClick={async () => {
                                        try {
                                          await platformAdmin.revokeOrgApiKey(o.org_id, k.key_id);
                                          setSuccess(`Revoked key '${k.name}'`);
                                          setExpandedOrgKeys((prev) => ({
                                            ...prev,
                                            [o.org_id]: (prev[o.org_id] || []).map((x) =>
                                              x.key_id === k.key_id ? { ...x, active: false } : x
                                            ),
                                          }));
                                          loadData();
                                        } catch (err: unknown) {
                                          setError(err instanceof Error ? err.message : "Failed to revoke key");
                                        }
                                      }}
                                    >
                                      Revoke
                                    </Button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Internal Platform Admin Audit Tab */}
      {!loading && tab === "platform_audit" && (
        <Card>
          <CardContent className="p-5">
            <h2 className="mb-4 text-base font-semibold text-[var(--text-primary)]">
              Internal Admin Audit Trail ({platformLogs.length})
            </h2>
            {platformLogs.length === 0 ? (
              <div className="py-8 text-center text-sm text-[var(--text-muted)]">
                No platform-admin mutations recorded yet.
              </div>
            ) : (
              <div className="max-h-[520px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
                {platformLogs.map((l) => (
                  <div key={l.log_id} className="flex items-start gap-3 py-3">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-[var(--text-primary)]">
                        <Badge className="mr-2">{l.action}</Badge>
                        <strong>{l.actor_email}</strong> — {l.details || l.action}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Target ({l.target_type}): {l.target_label || l.target_id}
                      </div>
                    </div>
                    <span className="whitespace-nowrap text-[11.5px] text-[var(--text-muted)]">
                      {formatDateTime(l.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tenant Org Audit Tab */}
      {!loading && tab === "org_audit" && (
        <Card>
          <CardContent className="p-5">
            <h2 className="mb-4 text-base font-semibold text-[var(--text-primary)]">
              Tenant Organization Audit Log ({orgAuditLogs.length})
            </h2>
            {orgAuditLogs.length === 0 ? (
              <div className="py-8 text-center text-sm text-[var(--text-muted)]">
                No tenant organization events recorded yet.
              </div>
            ) : (
              <div className="max-h-[500px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
                {orgAuditLogs.map((l) => {
                  const Icon = ACTION_ICONS[l.action] || FileText;
                  return (
                    <div key={l.log_id} className="flex items-start gap-3 py-3">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] text-[var(--text-primary)]">
                          <Badge variant="purple" className="mr-2">{l.org_name}</Badge>
                          <strong>{l.actor_email}</strong> — {l.details || l.action}
                        </div>
                        {l.target_email && (
                          <div className="mt-0.5 text-xs text-[var(--text-muted)]">Target: {l.target_email}</div>
                        )}
                      </div>
                      <span className="whitespace-nowrap text-[11.5px] text-[var(--text-muted)]">
                        {formatDateTime(l.created_at)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Custom Suspension Reason Dialog */}
      <Dialog open={!!reasonModal} onOpenChange={(open) => !open && setReasonModal(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{reasonModal?.title}</DialogTitle>
            <DialogDescription>{reasonModal?.message}</DialogDescription>
          </DialogHeader>
          <Input
            placeholder={reasonModal?.placeholder}
            value={reasonInput}
            onChange={(e) => setReasonInput(e.target.value)}
            maxLength={250}
            autoFocus
          />
          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={() => setReasonModal(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={async () => {
                if (!reasonModal) return;
                const fn = reasonModal.onSubmit;
                const reason = reasonInput.trim();
                setReasonModal(null);
                try {
                  await fn(reason);
                } catch (err: unknown) {
                  setError(err instanceof Error ? err.message : "Operation failed");
                }
              }}
            >
              {reasonModal?.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          const fn = confirmState?.action;
          setConfirmState(null);
          if (fn) await fn();
        }}
      />
    </div>
  );
}
