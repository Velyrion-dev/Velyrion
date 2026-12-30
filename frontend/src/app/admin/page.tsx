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
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { platformAdmin } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDate, formatDateTime, getInitials } from "@/lib/format";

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
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [platformLogs, setPlatformLogs] = useState<any[]>([]);
  const [orgAuditLogs, setOrgAuditLogs] = useState<any[]>([]);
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
      setStats(s);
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
    } catch (e: any) {
      setError(e.message || "Access denied");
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
    } catch (err: any) {
      setError(err.message);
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
    } catch (err: any) {
      setError(err.message);
      setExpandedOrgKeys((prev) => {
        const next = { ...prev };
        delete next[orgId];
        return next;
      });
    }
  };

  if (!isAdmin) {
    return (
      <div className="console-page" style={{ padding: "3rem", textAlign: "center" }}>
        <h1 style={{ color: "var(--accent-red)", fontSize: "1.5rem", marginBottom: "0.75rem" }}>
          Access Denied
        </h1>
        <p style={{ color: "var(--text-secondary)" }}>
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

  const STAT_CARDS = stats
    ? [
        { label: "Total Users", value: stats.total_users, icon: Users, color: "var(--accent-blue)" },
        { label: "Suspended Users", value: stats.suspended_users || 0, icon: Ban, color: "var(--accent-red)" },
        { label: "Active Orgs", value: stats.total_orgs, icon: Building2, color: "var(--accent-purple)" },
        { label: "Suspended Orgs", value: stats.suspended_orgs || 0, icon: Lock, color: "var(--accent-red)" },
        { label: "Archived Orgs", value: stats.archived_orgs || 0, icon: Archive, color: "var(--accent-yellow)" },
        { label: "Total Agents", value: stats.total_agents, icon: Bot, color: "var(--accent-green)" },
        { label: "Locked Agents", value: stats.locked_agents, icon: Lock, color: "var(--accent-yellow)" },
        { label: "Pending Invites", value: stats.pending_invitations, icon: AlertCircle, color: "var(--accent-cyan)" },
      ]
    : [];

  const ACTION_ICONS: Record<string, React.ComponentType<{ size?: number; style?: React.CSSProperties }>> = {
    INVITE_SENT: Mail,
    ROLE_CHANGE: RefreshCw,
    MEMBER_REMOVED: AlertCircle,
    TRANSFER_OWNERSHIP: Crown,
    GROUP_CREATED: Folder,
    GROUP_DELETED: Trash2,
  };

  return (
    <div className="console-page">
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 26, fontWeight: 700, color: "var(--text-primary)", margin: "0 0 6px" }}>
          Platform Admin Console
        </h1>
        <p style={{ color: "var(--text-secondary)", fontSize: 13.5, margin: 0 }}>
          Account lifecycle, soft-delete archives, per-session &amp; per-key revocation, role assignment, and immutable admin audit trail
        </p>
      </div>

      {error && (
        <div
          style={{
            background: "rgba(239,68,68,0.1)",
            border: "1px solid rgba(239,68,68,0.3)",
            borderRadius: 8,
            padding: "10px 14px",
            color: "var(--accent-red)",
            marginBottom: 16,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 13,
          }}
        >
          <span>{error}</span>
          <button
            onClick={() => setError("")}
            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 18, lineHeight: 1 }}
            aria-label="Dismiss error"
          >
            &times;
          </button>
        </div>
      )}
      {success && (
        <div
          style={{
            background: "rgba(16,185,129,0.1)",
            border: "1px solid rgba(16,185,129,0.3)",
            borderRadius: 8,
            padding: "10px 14px",
            color: "var(--accent-green)",
            marginBottom: 16,
            fontSize: 13,
          }}
        >
          {success}
        </div>
      )}

      {/* Tabs */}
      <div
        className="set-tabs"
        style={{
          display: "flex",
          gap: 6,
          marginBottom: 24,
          borderBottom: "1px solid var(--border-subtle)",
          paddingBottom: 10,
          overflowX: "auto",
        }}
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "8px 16px",
                borderRadius: 8,
                border: active ? "1px solid rgba(59,130,246,0.35)" : "1px solid transparent",
                background: active ? "rgba(59,130,246,0.12)" : "transparent",
                color: active ? "var(--accent-blue)" : "var(--text-secondary)",
                fontWeight: active ? 600 : 500,
                cursor: "pointer",
                fontSize: 13.5,
                whiteSpace: "nowrap",
              }}
            >
              <Icon style={{ width: 15, height: 15 }} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="console-card" style={{ textAlign: "center", color: "var(--text-muted)", padding: "2.5rem" }}>
          Loading platform metrics...
        </div>
      )}

      {/* Overview Tab */}
      {!loading && tab === "overview" && stats && (
        <div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
              gap: 14,
              marginBottom: 20,
            }}
          >
            {STAT_CARDS.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.label} className="console-card" style={{ marginBottom: 0, textAlign: "center" }}>
                  <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                    <Icon style={{ width: 22, height: 22, color: s.color }} />
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 700, color: "var(--text-primary)", fontVariantNumeric: "tabular-nums" }}>
                    {s.value}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>{s.label}</div>
                </div>
              );
            })}
          </div>

          <div className="responsive-grid-2" style={{ gap: 14 }}>
            <button
              onClick={() => setTab("users")}
              className="console-card"
              style={{ marginBottom: 0, cursor: "pointer", color: "var(--accent-blue)", fontSize: 14.5, fontWeight: 600, textAlign: "center", borderColor: "rgba(59,130,246,0.3)" }}
            >
              Manage Users &amp; Sessions →
            </button>
            <button
              onClick={() => setTab("orgs")}
              className="console-card"
              style={{ marginBottom: 0, cursor: "pointer", color: "var(--accent-purple)", fontSize: 14.5, fontWeight: 600, textAlign: "center", borderColor: "rgba(139,92,246,0.3)" }}
            >
              Manage Organizations &amp; Keys →
            </button>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {!loading && tab === "users" && (
        <div className="console-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
            <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: 0 }}>
              Platform Users ({filteredUsers.length}/{users.length})
            </h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ position: "relative" }}>
                <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
                <input
                  className="search-input"
                  placeholder="Search email or name..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  style={{ paddingLeft: 30, minWidth: 200 }}
                />
              </div>
              <select className="filter-select" value={userFilter} onChange={(e) => setUserFilter(e.target.value as any)}>
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="orphan">Orphans (No Org)</option>
              </select>
            </div>
          </div>

          <div className="data-table-wrapper">
            <table className="data-table" style={{ width: "100%", minWidth: 960 }}>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Status</th>
                  <th>Platform Role</th>
                  <th>Sessions</th>
                  <th>Organizations &amp; Assignment</th>
                  <th>Verified</th>
                  <th>Created</th>
                  <th>Controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>
                      No users match the current filter.
                    </td>
                  </tr>
                ) : filteredUsers.map((u) => {
                  const draft = assignDraft[u.user_id] || { orgId: orgs[0]?.org_id || "", role: "VIEWER" };
                  const isExpanded = u.user_id in expandedUserSessions;
                  const sessionRows = expandedUserSessions[u.user_id];
                  return (
                    <React.Fragment key={u.user_id}>
                      <tr>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            {u.avatar_url ? (
                              <img src={u.avatar_url} alt="" style={{ width: 26, height: 26, borderRadius: "50%" }} />
                            ) : (
                              <span
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: "50%",
                                  background: "var(--accent-blue)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: "#fff",
                                  flexShrink: 0,
                                }}
                              >
                                {getInitials(u.name)}
                              </span>
                            )}
                            <div>
                              <div style={{ color: "var(--text-primary)", fontWeight: 500, fontSize: 13 }}>{u.name}</div>
                              <div style={{ color: "var(--text-muted)", fontSize: 11.5 }}>{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span
                            className="role-chip"
                            title={u.suspended_reason || undefined}
                            style={{
                              background: u.is_suspended ? "rgba(239,68,68,0.14)" : "rgba(16,185,129,0.14)",
                              color: u.is_suspended ? "var(--accent-red)" : "var(--accent-green)",
                              fontSize: 11,
                            }}
                          >
                            {u.is_suspended ? "SUSPENDED" : "ACTIVE"}
                          </span>
                        </td>
                        <td>
                          <select
                            className="console-select"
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
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                            style={{ padding: "4px 8px", fontSize: 12 }}
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="OPERATOR">OPERATOR</option>
                            <option value="VIEWER">VIEWER</option>
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "2px 6px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                            onClick={() => toggleUserSessions(u.user_id)}
                          >
                            <span>{u.active_sessions ?? 0}</span>
                            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>
                            {u.orgs?.length > 0 ? u.orgs.map((o: any) => (
                              <span
                                key={o.org_id}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "2px 7px",
                                  borderRadius: 4,
                                  background: "rgba(139,92,246,0.12)",
                                  color: "var(--accent-purple)",
                                  fontSize: 11,
                                  fontWeight: 500,
                                }}
                              >
                                {o.name} ({o.role})
                                <button
                                  type="button"
                                  title="Remove from org"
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
                                        } catch (err: any) {
                                          setError(err.message);
                                        }
                                      },
                                    })
                                  }
                                  style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, lineHeight: 1 }}
                                >
                                  &times;
                                </button>
                              </span>
                            )) : (
                              <span style={{ color: "var(--accent-yellow)", fontSize: 11.5 }}>Orphan (no org)</span>
                            )}
                          </div>
                          {orgs.length > 0 && (
                            <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
                              <select
                                className="console-select"
                                value={draft.orgId}
                                onChange={(e) => setAssignDraft((prev) => ({ ...prev, [u.user_id]: { ...draft, orgId: e.target.value } }))}
                                style={{ padding: "2px 6px", fontSize: 11, maxWidth: 130 }}
                              >
                                {orgs.map((o) => <option key={o.org_id} value={o.org_id}>{o.name}</option>)}
                              </select>
                              <select
                                className="console-select"
                                value={draft.role}
                                onChange={(e) => setAssignDraft((prev) => ({ ...prev, [u.user_id]: { ...draft, role: e.target.value } }))}
                                style={{ padding: "2px 6px", fontSize: 11 }}
                              >
                                <option value="VIEWER">VIEWER</option>
                                <option value="OPERATOR">OPERATOR</option>
                                <option value="ADMIN">ADMIN</option>
                                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                              </select>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "2px 7px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}
                                onClick={async () => {
                                  if (!draft.orgId) return;
                                  try {
                                    await platformAdmin.assignOrgMemberRole(draft.orgId, u.user_id, draft.role);
                                    setSuccess(`Assigned ${u.email} as ${draft.role}`);
                                    loadData();
                                  } catch (err: any) {
                                    setError(err.message);
                                  }
                                }}
                              >
                                <Plus size={11} /> Assign
                              </button>
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {u.email_verified ? (
                            <CheckCircle2 size={15} style={{ color: "var(--accent-green)" }} aria-label="Verified" />
                          ) : (
                            <XCircle size={15} style={{ color: "var(--text-muted)" }} aria-label="Unverified" />
                          )}
                          {u.google_id && <Check size={12} style={{ color: "var(--accent-cyan)", marginLeft: 4 }} aria-label="Google linked" />}
                        </td>
                        <td style={{ color: "var(--text-secondary)", fontSize: 12, whiteSpace: "nowrap" }}>
                          {formatDate(u.created_at)}
                        </td>
                        <td>
                          {u.user_id !== user?.user_id ? (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: "4px 8px", fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}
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
                                      } catch (err: any) {
                                        setError(err.message);
                                      }
                                    },
                                  })
                                }
                              >
                                <LogOut size={12} /> Logout All
                              </button>
                              {u.is_suspended ? (
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  style={{ padding: "4px 8px", fontSize: 11.5 }}
                                  onClick={async () => {
                                    try {
                                      await platformAdmin.unsuspendUser(u.user_id);
                                      setSuccess(`Reactivated ${u.email}`);
                                      loadData();
                                    } catch (err: any) {
                                      setError(err.message);
                                    }
                                  }}
                                >
                                  Reactivate
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  style={{ padding: "4px 8px", fontSize: 11.5, color: "var(--accent-yellow)" }}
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
                                </button>
                              )}
                              <button
                                type="button"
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
                                      } catch (err: any) {
                                        setError(err.message);
                                      }
                                    },
                                  })
                                }
                                className="btn btn-danger btn-sm"
                                style={{ padding: "4px 8px", fontSize: 11.5 }}
                              >
                                Delete
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>You</span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${u.user_id}-sessions`}>
                          <td colSpan={8} style={{ background: "var(--bg-secondary)", padding: "12px 16px" }}>
                            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: "var(--text-primary)" }}>
                              Active Refresh Sessions for {u.email}
                            </div>
                            {sessionRows === null ? (
                              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Loading sessions...</div>
                            ) : sessionRows.length === 0 ? (
                              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No active refresh sessions.</div>
                            ) : (
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                {sessionRows.map((s) => (
                                  <div key={s.token_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12 }}>
                                    <span>
                                      <code>{s.token_id.slice(0, 12)}…</code> · Issued {formatDateTime(s.created_at)} · Expires {formatDate(s.expires_at)}
                                    </span>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      style={{ padding: "2px 8px", fontSize: 11 }}
                                      onClick={async () => {
                                        try {
                                          await platformAdmin.revokeUserSession(u.user_id, s.token_id);
                                          setSuccess(`Session ${s.token_id.slice(0, 8)} revoked`);
                                          setExpandedUserSessions((prev) => ({
                                            ...prev,
                                            [u.user_id]: (prev[u.user_id] || []).filter((x) => x.token_id !== s.token_id),
                                          }));
                                          loadData();
                                        } catch (err: any) {
                                          setError(err.message);
                                        }
                                      }}
                                    >
                                      Revoke
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Orgs Tab */}
      {!loading && tab === "orgs" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
            <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: 0 }}>
              Organizations ({filteredOrgs.length}/{orgs.length})
            </h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ position: "relative" }}>
                <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
                <input
                  className="search-input"
                  placeholder="Search org, slug, or owner..."
                  value={orgSearch}
                  onChange={(e) => setOrgSearch(e.target.value)}
                  style={{ paddingLeft: 30, minWidth: 210 }}
                />
              </div>
              <select className="filter-select" value={orgFilter} onChange={(e) => setOrgFilter(e.target.value as any)}>
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="archived">Archived</option>
              </select>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--text-secondary)", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={showArchivedOrgs || orgFilter === "archived"}
                  onChange={(e) => setShowArchivedOrgs(e.target.checked)}
                />
                Show Archived
              </label>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {filteredOrgs.length === 0 ? (
              <div className="console-card" style={{ textAlign: "center", color: "var(--text-muted)", padding: 32 }}>
                No organizations match the current filter.
              </div>
            ) : filteredOrgs.map((o) => {
              const isArchived = !!o.deleted_at;
              const keysExpanded = o.org_id in expandedOrgKeys;
              const keyRows = expandedOrgKeys[o.org_id];
              return (
                <div key={o.org_id} className="console-card" style={{ marginBottom: 0, opacity: isArchived ? 0.85 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <h3 style={{ fontSize: 16, fontWeight: 600, color: "var(--text-primary)", margin: 0 }}>{o.name}</h3>
                        <span
                          className="role-chip"
                          title={o.suspended_reason || undefined}
                          style={{
                            background: isArchived ? "rgba(245,158,11,0.14)" : o.is_suspended ? "rgba(239,68,68,0.14)" : "rgba(16,185,129,0.14)",
                            color: isArchived ? "var(--accent-yellow)" : o.is_suspended ? "var(--accent-red)" : "var(--accent-green)",
                            fontSize: 10.5,
                          }}
                        >
                          {isArchived ? "ARCHIVED" : o.is_suspended ? "SUSPENDED" : "ACTIVE"}
                        </span>
                      </div>
                      <div style={{ color: "var(--text-secondary)", fontSize: 12.5, marginTop: 4 }}>
                        Slug: <code>{o.slug}</code> · Owner: {o.owner_email} · Created: {formatDate(o.created_at)}
                        {isArchived && <> · Archived: {formatDate(o.deleted_at)}</>}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span
                        className="role-chip"
                        style={{
                          background: o.plan === "enterprise" ? "rgba(245,158,11,0.14)" : o.plan === "pro" ? "rgba(59,130,246,0.14)" : "var(--bg-secondary)",
                          color: o.plan === "enterprise" ? "var(--accent-yellow)" : o.plan === "pro" ? "var(--accent-blue)" : "var(--text-secondary)",
                          border: "1px solid var(--border-subtle)",
                          textTransform: "uppercase",
                        }}
                      >
                        {o.plan}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: "4px 10px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                        onClick={() => toggleOrgKeys(o.org_id)}
                      >
                        <KeyRound size={12} /> Keys ({o.active_api_keys ?? 0})
                        {keysExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                      </button>
                      {isArchived ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            style={{ padding: "4px 10px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                            onClick={async () => {
                              try {
                                await platformAdmin.restoreOrg(o.org_id);
                                setSuccess(`Org "${o.name}" restored`);
                                loadData();
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                          >
                            <RotateCcw size={12} /> Restore
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{ padding: "4px 10px", fontSize: 12 }}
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
                                  } catch (err: any) {
                                    setError(err.message);
                                  }
                                },
                              })
                            }
                          >
                            Purge
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: "4px 10px", fontSize: 12 }}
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
                                  } catch (err: any) {
                                    setError(err.message);
                                  }
                                },
                              })
                            }
                          >
                            Revoke All Keys
                          </button>
                          {o.is_suspended ? (
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              style={{ padding: "4px 10px", fontSize: 12 }}
                              onClick={async () => {
                                try {
                                  await platformAdmin.unsuspendOrg(o.org_id);
                                  setSuccess(`Org "${o.name}" reactivated`);
                                  loadData();
                                } catch (err: any) {
                                  setError(err.message);
                                }
                              }}
                            >
                              Reactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: "4px 10px", fontSize: 12, color: "var(--accent-yellow)" }}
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
                            </button>
                          )}
                          <button
                            type="button"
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
                                  } catch (err: any) {
                                    setError(err.message);
                                  }
                                },
                              })
                            }
                            className="btn btn-danger btn-sm"
                            style={{ padding: "4px 10px", fontSize: 12 }}
                          >
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 20, marginTop: 12, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12.5, color: "var(--accent-blue)", fontWeight: 500 }}>{o.member_count}/{o.max_members} members</span>
                    <span style={{ fontSize: 12.5, color: "var(--accent-green)", fontWeight: 500 }}>{o.agent_count}/{o.max_agents} agents</span>
                    <span style={{ fontSize: 12.5, color: "var(--accent-yellow)", fontWeight: 500 }}>{o.group_count} groups</span>
                  </div>

                  {!isArchived && (
                    <div style={{ display: "flex", gap: 6, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ color: "var(--text-muted)", fontSize: 12, marginRight: 4 }}>Plan (Staff Only):</span>
                      {["free", "pro", "enterprise"].map((p) => (
                        <button
                          key={p}
                          onClick={async () => {
                            try {
                              await platformAdmin.updateOrg(o.org_id, { plan: p });
                              setSuccess(`${o.name} plan updated to ${p}`);
                              loadData();
                            } catch (err: any) {
                              setError(err.message);
                            }
                          }}
                          className={`btn btn-sm ${o.plan === p ? "btn-primary" : "btn-secondary"}`}
                          style={{ padding: "4px 10px", fontSize: 12, textTransform: "capitalize" }}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}

                  {keysExpanded && (
                    <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 8, background: "var(--bg-secondary)" }}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: "var(--text-primary)" }}>
                        API Keys for {o.name}
                      </div>
                      {keyRows === null ? (
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Loading keys...</div>
                      ) : keyRows.length === 0 ? (
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No API keys created for this org.</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {keyRows.map((k) => (
                            <div key={k.key_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12 }}>
                              <span>
                                <strong>{k.name}</strong> · <code>{k.key_prefix}</code> ·{" "}
                                <span style={{ color: k.active ? "var(--accent-green)" : "var(--text-muted)" }}>
                                  {k.active ? "Active" : "Revoked"}
                                </span>
                                {k.last_used_at && <> · Last used {formatDateTime(k.last_used_at)}</>}
                              </span>
                              {k.active && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  style={{ padding: "2px 8px", fontSize: 11 }}
                                  onClick={async () => {
                                    try {
                                      await platformAdmin.revokeOrgApiKey(o.org_id, k.key_id);
                                      setSuccess(`Revoked key '${k.name}'`);
                                      setExpandedOrgKeys((prev) => ({
                                        ...prev,
                                        [o.org_id]: (prev[o.org_id] || []).map((x) => (x.key_id === k.key_id ? { ...x, active: false } : x)),
                                      }));
                                      loadData();
                                    } catch (err: any) {
                                      setError(err.message);
                                    }
                                  }}
                                >
                                  Revoke
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Internal Platform Admin Audit Tab */}
      {!loading && tab === "platform_audit" && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 16px" }}>
            Internal Admin Audit Trail ({platformLogs.length})
          </h2>
          {platformLogs.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "2rem", fontSize: 13.5 }}>
              No platform-admin mutations recorded yet.
            </div>
          ) : (
            <div style={{ maxHeight: 520, overflowY: "auto" }}>
              {platformLogs.map((l) => (
                <div
                  key={l.log_id}
                  style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 0", borderBottom: "1px solid var(--border-subtle)" }}
                >
                  <ShieldCheck size={15} style={{ color: "var(--accent-blue)", flexShrink: 0, marginTop: 2 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, color: "var(--text-primary)" }}>
                      <span
                        style={{
                          padding: "2px 6px",
                          borderRadius: 4,
                          background: "rgba(59,130,246,0.12)",
                          color: "var(--accent-blue)",
                          fontSize: 11,
                          marginRight: 8,
                          fontWeight: 600,
                        }}
                      >
                        {l.action}
                      </span>
                      <strong>{l.actor_email}</strong> — {l.details || l.action}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                      Target ({l.target_type}): {l.target_label || l.target_id}
                    </div>
                  </div>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                    {formatDateTime(l.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tenant Org Audit Tab */}
      {!loading && tab === "org_audit" && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 16px" }}>
            Tenant Organization Audit Log ({orgAuditLogs.length})
          </h2>
          {orgAuditLogs.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "2rem", fontSize: 13.5 }}>
              No tenant organization events recorded yet.
            </div>
          ) : (
            <div style={{ maxHeight: 500, overflowY: "auto" }}>
              {orgAuditLogs.map((l) => {
                const Icon = ACTION_ICONS[l.action] || FileText;
                return (
                  <div
                    key={l.log_id}
                    style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 0", borderBottom: "1px solid var(--border-subtle)" }}
                  >
                    <Icon size={15} style={{ color: "var(--text-muted)", flexShrink: 0, marginTop: 2 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: "var(--text-primary)" }}>
                        <span
                          style={{
                            padding: "2px 6px",
                            borderRadius: 4,
                            background: "rgba(139,92,246,0.12)",
                            color: "var(--accent-purple)",
                            fontSize: 11,
                            marginRight: 8,
                          }}
                        >
                          {l.org_name}
                        </span>
                        <strong>{l.actor_email}</strong> — {l.details || l.action}
                      </div>
                      {l.target_email && (
                        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                          Target: {l.target_email}
                        </div>
                      )}
                    </div>
                    <span style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {formatDateTime(l.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Custom Suspension Reason Modal */}
      {reasonModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div className="console-card" style={{ maxWidth: 440, width: "100%", marginBottom: 0 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 17, fontWeight: 700, color: "var(--text-primary)" }}>
              {reasonModal.title}
            </h3>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {reasonModal.message}
            </p>
            <input
              className="console-input"
              placeholder={reasonModal.placeholder}
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              maxLength={250}
              style={{ width: "100%", marginBottom: 16 }}
              autoFocus
            />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReasonModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  const fn = reasonModal.onSubmit;
                  const reason = reasonInput.trim();
                  setReasonModal(null);
                  try {
                    await fn(reason);
                  } catch (err: any) {
                    setError(err.message);
                  }
                }}
              >
                {reasonModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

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
