"use client";
import { useEffect, useState, useCallback } from "react";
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
  Shield,
  Bot,
  Mail,
  RefreshCw,
  Crown,
  Folder,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { platformAdmin } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDate, formatDateTime, getInitials } from "@/lib/format";

type Tab = "overview" | "users" | "orgs" | "audit";

export default function PlatformAdminPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  const isAdmin = user?.role === "ADMIN";

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const s = await platformAdmin.getStats();
      setStats(s);
      if (tab === "users") {
        setUsers(await platformAdmin.getUsers());
      } else if (tab === "orgs") {
        setOrgs(await platformAdmin.getOrgs());
      } else if (tab === "audit") {
        setAuditLogs(await platformAdmin.getAuditLog(100));
      }
    } catch (e: any) {
      setError(e.message || "Access denied");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(""), 4000);
      return () => clearTimeout(t);
    }
  }, [success]);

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

  const TABS = [
    { key: "overview" as Tab, label: "Overview", icon: BarChart3 },
    { key: "users" as Tab, label: "Users", icon: Users },
    { key: "orgs" as Tab, label: "Organizations", icon: Building2 },
    { key: "audit" as Tab, label: "Audit Log", icon: FileText },
  ];

  const STAT_CARDS = stats
    ? [
        { label: "Total Users", value: stats.total_users, icon: Users, color: "var(--accent-blue)" },
        { label: "Organizations", value: stats.total_orgs, icon: Building2, color: "var(--accent-purple)" },
        { label: "Total Agents", value: stats.total_agents, icon: Bot, color: "var(--accent-green)" },
        { label: "Active Agents", value: stats.active_agents, icon: CheckCircle2, color: "var(--accent-green)" },
        { label: "Locked Agents", value: stats.locked_agents, icon: Lock, color: "var(--accent-red)" },
        { label: "Agent Groups", value: stats.total_groups, icon: Shield, color: "var(--accent-yellow)" },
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
          Platform-wide administration across users, organizations, groups, and agents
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
                transition: "all 0.15s",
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
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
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
              style={{
                marginBottom: 0,
                cursor: "pointer",
                color: "var(--accent-blue)",
                fontSize: 14.5,
                fontWeight: 600,
                textAlign: "center",
                borderColor: "rgba(59,130,246,0.3)",
              }}
            >
              Manage Users →
            </button>
            <button
              onClick={() => setTab("orgs")}
              className="console-card"
              style={{
                marginBottom: 0,
                cursor: "pointer",
                color: "var(--accent-purple)",
                fontSize: 14.5,
                fontWeight: 600,
                textAlign: "center",
                borderColor: "rgba(139,92,246,0.3)",
              }}
            >
              Manage Organizations →
            </button>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {!loading && tab === "users" && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 16px" }}>
            All Platform Users ({users.length})
          </h2>
          <div className="data-table-wrapper">
            <table className="data-table" style={{ width: "100%", minWidth: 680 }}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Orgs</th>
                  <th>Google</th>
                  <th>Verified</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.user_id}>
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
                        <span style={{ color: "var(--text-primary)", fontWeight: 500, fontSize: 13 }}>
                          {u.name}
                        </span>
                      </div>
                    </td>
                    <td style={{ color: "var(--text-secondary)", fontSize: 12.5 }}>{u.email}</td>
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
                      {u.orgs?.length > 0 ? (
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          {u.orgs.map((o: any) => (
                            <span
                              key={o.org_id}
                              style={{
                                padding: "2px 7px",
                                borderRadius: 4,
                                background: "rgba(139,92,246,0.12)",
                                color: "var(--accent-purple)",
                                fontSize: 11,
                                fontWeight: 500,
                              }}
                            >
                              {o.name} ({o.role})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>None</span>
                      )}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      {u.google_id ? (
                        <Check size={15} style={{ color: "var(--accent-green)" }} aria-label="Google linked" />
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>—</span>
                      )}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      {u.email_verified ? (
                        <CheckCircle2 size={15} style={{ color: "var(--accent-green)" }} aria-label="Verified" />
                      ) : (
                        <XCircle size={15} style={{ color: "var(--text-muted)" }} aria-label="Unverified" />
                      )}
                    </td>
                    <td style={{ color: "var(--text-secondary)", fontSize: 12, whiteSpace: "nowrap" }}>
                      {formatDate(u.created_at)}
                    </td>
                    <td>
                      {u.user_id !== user?.user_id ? (
                        <button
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
                          style={{ padding: "4px 10px", fontSize: 12 }}
                        >
                          Delete
                        </button>
                      ) : (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>You</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Orgs Tab */}
      {!loading && tab === "orgs" && (
        <div>
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 16px" }}>
            All Organizations ({orgs.length})
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {orgs.map((o) => (
              <div key={o.org_id} className="console-card" style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <h3 style={{ fontSize: 16, fontWeight: 600, color: "var(--text-primary)", margin: 0 }}>
                      {o.name}
                    </h3>
                    <div style={{ color: "var(--text-secondary)", fontSize: 12.5, marginTop: 4 }}>
                      Slug: <code>{o.slug}</code> · Owner: {o.owner_email} · Created: {formatDate(o.created_at)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span
                      className="role-chip"
                      style={{
                        background:
                          o.plan === "enterprise"
                            ? "rgba(245,158,11,0.14)"
                            : o.plan === "pro"
                            ? "rgba(59,130,246,0.14)"
                            : "var(--bg-secondary)",
                        color:
                          o.plan === "enterprise"
                            ? "var(--accent-yellow)"
                            : o.plan === "pro"
                            ? "var(--accent-blue)"
                            : "var(--text-secondary)",
                        border: "1px solid var(--border-subtle)",
                        textTransform: "uppercase",
                      }}
                    >
                      {o.plan}
                    </span>
                    <button
                      onClick={() =>
                        setConfirmState({
                          title: "Delete Organization",
                          message: `Delete organization "${o.name}"? This removes all members, groups, and unlinks its agents.`,
                          confirmLabel: "Delete Organization",
                          action: async () => {
                            try {
                              await platformAdmin.deleteOrg(o.org_id);
                              setSuccess(`Org "${o.name}" deleted`);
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
                      Delete
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 20, marginTop: 12, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, color: "var(--accent-blue)", fontWeight: 500 }}>
                    {o.member_count}/{o.max_members} members
                  </span>
                  <span style={{ fontSize: 12.5, color: "var(--accent-green)", fontWeight: 500 }}>
                    {o.agent_count}/{o.max_agents} agents
                  </span>
                  <span style={{ fontSize: 12.5, color: "var(--accent-yellow)", fontWeight: 500 }}>
                    {o.group_count} groups
                  </span>
                </div>

                <div style={{ display: "flex", gap: 6, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ color: "var(--text-muted)", fontSize: 12, marginRight: 4 }}>Plan:</span>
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Audit Tab */}
      {!loading && tab === "audit" && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 16px" }}>
            Platform-Wide Audit Log ({auditLogs.length})
          </h2>
          {auditLogs.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "2rem", fontSize: 13.5 }}>
              No platform administration events recorded yet.
            </div>
          ) : (
            <div style={{ maxHeight: 500, overflowY: "auto" }}>
              {auditLogs.map((l) => {
                const Icon = ACTION_ICONS[l.action] || FileText;
                return (
                  <div
                    key={l.log_id}
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "flex-start",
                      padding: "12px 0",
                      borderBottom: "1px solid var(--border-subtle)",
                    }}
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
