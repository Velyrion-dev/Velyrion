"use client";
import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/lib/auth";
import {
  Building2,
  Users,
  Bot,
  Crown,
  Shield,
  Settings,
  Eye,
  Gem,
  Folder,
  Mail,
  Trash2,
  ArrowRightLeft,
  FileText,
  AlertCircle,
  Check,
  X,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  orgApi,
  groupApi,
  OrgMember,
  OrgInvitation,
  AgentGroupSummary,
  AgentGroupDetail,
  api,
} from "@/lib/api";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDate, formatDateTime, getInitials } from "@/lib/format";

const ORG_ROLES = ["SUPER_ADMIN", "ADMIN", "OPERATOR", "VIEWER"];

const ROLE_COLORS: Record<string, string> = {
  SUPER_ADMIN: "#f59e0b",
  ADMIN: "#8b5cf6",
  OPERATOR: "#3b82f6",
  VIEWER: "#64748b",
};

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  OPERATOR: "Operator",
  VIEWER: "Viewer",
};

const ROLE_ICON_COMPONENTS: Record<string, React.ComponentType<{ style?: React.CSSProperties }>> = {
  SUPER_ADMIN: Crown,
  ADMIN: Shield,
  OPERATOR: Settings,
  VIEWER: Eye,
};

export default function OrgPage() {
  const { user } = useAuth();
  const [org, setOrg] = useState<any>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [invitations, setInvitations] = useState<OrgInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("VIEWER");
  const [inviting, setInviting] = useState(false);
  const [changingRole, setChangingRole] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState("");
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    action: () => Promise<void>;
  } | null>(null);

  const orgRole = user?.org?.role || "";
  const isSuperAdmin = orgRole === "SUPER_ADMIN";
  const isAdmin = isSuperAdmin || orgRole === "ADMIN";

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const orgData = await orgApi.getOrg();
      setOrg(orgData);

      if (orgData.org_id) {
        const memberData = await orgApi.getMembers();
        setMembers(memberData);
        if (isAdmin) {
          try {
            setInvitations(await orgApi.getInvitations());
          } catch {
            setInvitations([]);
          }
        }
      }
    } catch (e: any) {
      setError(e.message || "Failed to load organization");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setError("");
    setSuccess("");
    try {
      const res = await orgApi.inviteMember(inviteEmail.trim(), inviteRole);
      const link = `${window.location.origin}/accept-invite?token=${res.token}`;
      setSuccess(`Invitation sent to ${inviteEmail}! Share link: ${link}`);
      setInviteEmail("");
      loadData();
    } catch (e: any) {
      setError(e.message || "Failed to send invitation");
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    setChangingRole(userId);
    setError("");
    setSuccess("");
    try {
      await orgApi.changeMemberRole(userId, newRole);
      setSuccess("Role updated successfully");
      loadData();
    } catch (e: any) {
      setError(e.message || "Failed to change role");
    } finally {
      setChangingRole(null);
    }
  };

  const handleRemove = (userId: string, name: string) => {
    setConfirmState({
      title: "Remove Team Member",
      message: `Remove ${name} from ${org?.name || "this organization"}? They will lose access immediately.`,
      confirmLabel: "Remove Member",
      action: async () => {
        setError("");
        try {
          await orgApi.removeMember(userId);
          setSuccess(`${name} has been removed`);
          loadData();
        } catch (e: any) {
          setError(e.message || "Failed to remove member");
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="console-page" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <div style={{ textAlign: "center" }}>
          <Building2 style={{ width: 38, height: 38, color: "var(--accent-blue)", marginBottom: 12 }} />
          <div style={{ color: "var(--text-muted)", fontSize: 14 }}>Loading organization...</div>
        </div>
      </div>
    );
  }

  if (!org?.org_id) {
    return (
      <div className="console-page" style={{ maxWidth: 600, margin: "4rem auto", textAlign: "center" }}>
        <Building2 style={{ width: 56, height: 56, color: "var(--accent-blue)", marginBottom: 16 }} />
        <h2 style={{ fontSize: 22, marginBottom: 10, color: "var(--text-primary)" }}>No Organization Yet</h2>
        <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
          Create or join an organization to start managing your agents collaboratively.
        </p>
      </div>
    );
  }

  const RoleIcon = ROLE_ICON_COMPONENTS[orgRole] || Shield;

  return (
    <div className="console-page">
      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 6 }}>
          <h1 style={{ fontSize: 26, fontWeight: 700, color: "var(--text-primary)", margin: 0, display: "inline-flex", alignItems: "center", gap: 10 }}>
            <Building2 style={{ width: 22, height: 22, color: "var(--accent-blue)" }} />
            {org.name}
          </h1>
          <span
            className="role-chip"
            style={{
              textTransform: "uppercase",
              background: org.plan === "enterprise" ? "rgba(245,158,11,0.14)" : org.plan === "pro" ? "rgba(59,130,246,0.14)" : "var(--bg-secondary)",
              color: org.plan === "enterprise" ? "var(--accent-yellow)" : org.plan === "pro" ? "var(--accent-blue)" : "var(--text-secondary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            {org.plan}
          </span>
        </div>
        <p style={{ color: "var(--text-secondary)", fontSize: 13.5, margin: 0 }}>
          /{org.slug} · {org.member_count} members · {org.agent_count} agents · Your role:{" "}
          <strong style={{ color: "var(--text-primary)" }}>{ROLE_LABELS[orgRole] || orgRole}</strong>
        </p>
      </div>

      {/* Alerts */}
      {error && (
        <div
          style={{
            padding: "10px 14px",
            marginBottom: 16,
            borderRadius: 8,
            background: "rgba(239,68,68,0.1)",
            border: "1px solid rgba(239,68,68,0.3)",
            color: "var(--accent-red)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            fontSize: 13,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <AlertCircle size={14} /> {error}
          </span>
          <button onClick={() => setError("")} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
      {success && (
        <div
          style={{
            padding: "10px 14px",
            marginBottom: 16,
            borderRadius: 8,
            background: "rgba(16,185,129,0.1)",
            border: "1px solid rgba(16,185,129,0.3)",
            color: "var(--accent-green)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            fontSize: 13,
            wordBreak: "break-word",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Check size={14} style={{ flexShrink: 0 }} /> {success}
          </span>
          <button onClick={() => setSuccess("")} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Balanced 4-col KPI row */}
      <div className="console-kpi-grid-4">
        {[
          { label: "Members", value: org.member_count, sub: `of ${org.max_members} max`, icon: Users, color: "var(--accent-purple)" },
          { label: "Agents", value: org.agent_count, sub: `of ${org.max_agents} max`, icon: Bot, color: "var(--accent-blue)" },
          { label: "Plan", value: org.plan.charAt(0).toUpperCase() + org.plan.slice(1), sub: "Workspace tier", icon: Gem, color: "var(--accent-yellow)" },
          { label: "Your Role", value: ROLE_LABELS[orgRole] || orgRole, sub: "Active access level", icon: RoleIcon, color: ROLE_COLORS[orgRole] || "var(--text-secondary)" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="console-card" style={{ marginBottom: 0 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ color: "var(--text-secondary)", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  {card.label}
                </span>
                <Icon style={{ width: 18, height: 18, color: card.color }} />
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: card.color }}>{card.value}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Members Table */}
      <div className="console-card">
        <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 14px", display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Users size={18} /> Team Members ({members.length})
        </h2>

        <div className="data-table-wrapper">
          <table className="data-table" style={{ width: "100%", minWidth: 560 }}>
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Joined</th>
                {isAdmin && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: "50%",
                          background: ROLE_COLORS[m.role] || "var(--accent-blue)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#fff",
                          flexShrink: 0,
                        }}
                      >
                        {m.avatar_url ? (
                          <img src={m.avatar_url} alt="" style={{ width: 34, height: 34, borderRadius: "50%" }} />
                        ) : (
                          getInitials(m.name)
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 500, color: "var(--text-primary)", fontSize: 13.5 }}>
                          {m.name}{" "}
                          {m.user_id === user?.user_id && (
                            <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(you)</span>
                          )}
                        </div>
                        <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{m.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {isSuperAdmin && m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" ? (
                      <select
                        className="console-select"
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                        disabled={changingRole === m.user_id}
                        style={{ padding: "5px 10px", fontSize: 12.5, color: ROLE_COLORS[m.role] }}
                      >
                        {ORG_ROLES.filter((r) => r !== "SUPER_ADMIN").map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span
                        className="role-chip"
                        style={{
                          background: `${ROLE_COLORS[m.role]}1f`,
                          color: ROLE_COLORS[m.role],
                        }}
                      >
                        {ROLE_LABELS[m.role] || m.role}
                      </span>
                    )}
                  </td>
                  <td style={{ color: "var(--text-secondary)", fontSize: 12.5, whiteSpace: "nowrap" }}>
                    {formatDate(m.joined_at)}
                  </td>
                  {isAdmin && (
                    <td>
                      {m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" ? (
                        <button
                          onClick={() => handleRemove(m.user_id, m.name)}
                          className="btn btn-danger btn-sm"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                        >
                          Remove
                        </button>
                      ) : (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>—</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invite Section */}
      {isAdmin && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 14px", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Mail size={18} /> Invite Member
          </h2>
          <div className="console-form-row">
            <input
              type="email"
              className="console-input"
              placeholder="teammate@company.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              style={{ flex: "1 1 200px" }}
              onKeyDown={(e) => e.key === "Enter" && handleInvite()}
            />
            <select
              className="console-select"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              style={{ flex: "0 0 auto" }}
            >
              {ORG_ROLES.filter((r) => r !== "SUPER_ADMIN").map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <button
              onClick={handleInvite}
              disabled={inviting || !inviteEmail.trim()}
              className="btn btn-primary"
              style={{ whiteSpace: "nowrap" }}
            >
              {inviting ? "Sending..." : "Send Invite"}
            </button>
          </div>

          {invitations.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3 style={{ fontSize: 13, color: "var(--text-secondary)", margin: "0 0 10px" }}>
                Pending Invitations ({invitations.length})
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {invitations.map((inv) => (
                  <div
                    key={inv.invite_id}
                    className="console-subcard"
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ color: "var(--text-primary)", fontSize: 13.5 }}>{inv.email}</span>
                      <span
                        className="role-chip"
                        style={{ background: `${ROLE_COLORS[inv.role]}1f`, color: ROLE_COLORS[inv.role], fontSize: 11 }}
                      >
                        {ROLE_LABELS[inv.role] || inv.role}
                      </span>
                    </div>
                    <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                      Expires {formatDate(inv.expires_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Agent Groups Section */}
      <div className="console-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Folder size={18} /> Agent Groups
          </h2>
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
            {isAdmin ? "Admins see all agents · Operators & Viewers see assigned groups" : "Showing agents from your assigned groups"}
          </span>
        </div>

        <GroupsManager
          isAdmin={isAdmin}
          isSuperAdmin={isSuperAdmin}
          members={members}
          onSuccess={(msg) => {
            setSuccess(msg);
            loadData();
          }}
          onError={(msg) => setError(msg)}
          requestConfirm={setConfirmState}
        />
      </div>

      {/* Ownership Transfer */}
      {isSuperAdmin && members.length > 1 && (
        <div className="console-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 8px", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Crown size={18} style={{ color: "var(--accent-yellow)" }} /> Transfer Ownership
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "0 0 14px" }}>
            Transfer the Super Admin role to another member. You will become an Admin.
          </p>
          <div className="console-form-row">
            <select
              className="console-select"
              value={transferTarget}
              onChange={(e) => setTransferTarget(e.target.value)}
              style={{ flex: "1 1 220px", maxWidth: 340 }}
            >
              <option value="">Select new owner...</option>
              {members
                .filter((m) => m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN")
                .map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name} ({ROLE_LABELS[m.role] || m.role})
                  </option>
                ))}
            </select>
            <button
              disabled={!transferTarget}
              onClick={() => {
                const target = members.find((m) => m.user_id === transferTarget);
                if (!target) return;
                setConfirmState({
                  title: "Transfer Ownership",
                  message: `Transfer Super Admin ownership to ${target.name}? You will be demoted to Admin.`,
                  confirmLabel: "Transfer Ownership",
                  action: async () => {
                    try {
                      await orgApi.transferOwnership(transferTarget);
                      setSuccess("Ownership transferred successfully");
                      setTransferTarget("");
                      loadData();
                    } catch (e: any) {
                      setError(e.message);
                    }
                  },
                });
              }}
              className="btn btn-secondary"
              style={{ borderColor: "rgba(245,158,11,0.45)", color: "var(--accent-yellow)" }}
            >
              Transfer
            </button>
          </div>
        </div>
      )}

      <OrgSwitcher
        onSwitch={() => {
          loadData();
          window.location.reload();
        }}
        onError={(msg) => setError(msg)}
      />

      {isAdmin && <AuditLogViewer />}

      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger ?? true}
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

function OrgSwitcher({ onSwitch, onError }: { onSwitch: () => void; onError: (msg: string) => void }) {
  const [orgs, setOrgs] = useState<{ org_id: string; name: string; slug: string; plan: string; role: string; is_active: boolean }[]>([]);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    orgApi.listMyOrgs().then(setOrgs).catch(() => {});
  }, []);

  if (orgs.length <= 1) return null;

  const handleSwitch = async (orgId: string) => {
    setSwitching(true);
    try {
      await orgApi.switchOrg(orgId);
      onSwitch();
    } catch (e: any) {
      onError(e.message || "Failed to switch");
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="console-card">
      <h2 style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", margin: "0 0 14px", display: "inline-flex", alignItems: "center", gap: 8 }}>
        <ArrowRightLeft size={18} /> Switch Organization
      </h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {orgs.map((o) => (
          <button
            key={o.org_id}
            onClick={() => !o.is_active && handleSwitch(o.org_id)}
            disabled={switching || o.is_active}
            className="console-subcard"
            style={{
              cursor: o.is_active ? "default" : "pointer",
              borderColor: o.is_active ? "var(--accent-blue)" : "var(--border-subtle)",
              color: o.is_active ? "var(--accent-blue)" : "var(--text-primary)",
              fontWeight: o.is_active ? 600 : 500,
              fontSize: 13,
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Building2 size={14} />
            <span>{o.name}</span>
            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
              {ROLE_LABELS[o.role] || o.role}
            </span>
            {o.is_active && <Check size={13} />}
          </button>
        ))}
      </div>
    </div>
  );
}

function AuditLogViewer() {
  const [logs, setLogs] = useState<{ log_id: string; action: string; actor_email: string; target_email: string; details: string; created_at: string }[]>([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    orgApi.getAuditLog(30).then(setLogs).catch(() => {});
  }, []);

  const ACTION_ICONS: Record<string, React.ComponentType<{ style?: React.CSSProperties }>> = {
    INVITE_SENT: Mail,
    ROLE_CHANGE: RefreshCw,
    MEMBER_REMOVED: AlertCircle,
    TRANSFER_OWNERSHIP: Crown,
    GROUP_CREATED: Folder,
    GROUP_DELETED: Trash2,
  };

  if (logs.length === 0) return null;

  return (
    <div className="console-card">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        style={{
          width: "100%",
          background: "none",
          border: "none",
          padding: 0,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: "pointer",
          color: "var(--text-primary)",
        }}
      >
        <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
          <FileText size={18} /> Audit Log ({logs.length})
        </h2>
        {expanded ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
      </button>

      {expanded && (
        <div style={{ marginTop: 14, maxHeight: 400, overflowY: "auto" }}>
          {logs.map((l) => {
            const Icon = ACTION_ICONS[l.action] || FileText;
            return (
              <div
                key={l.log_id}
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                  padding: "10px 0",
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                <Icon style={{ width: 15, height: 15, color: "var(--text-muted)", flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: "var(--text-primary)" }}>
                    <strong>{l.actor_email}</strong> — {l.details || l.action}
                  </div>
                  {l.target_email && (
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Target: {l.target_email}</div>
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
  );
}

function GroupsManager({
  isAdmin,
  isSuperAdmin,
  members,
  onSuccess,
  onError,
  requestConfirm,
}: {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  members: OrgMember[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  requestConfirm: (state: {
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
  }) => void;
}) {
  const [groups, setGroups] = useState<AgentGroupSummary[]>([]);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [groupDetail, setGroupDetail] = useState<AgentGroupDetail | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [allAgents, setAllAgents] = useState<{ agent_id: string; agent_name: string }[]>([]);

  const loadGroups = useCallback(async () => {
    try {
      setGroups(await groupApi.listGroups());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (isAdmin) {
      api
        .getAgents()
        .then((agents) => setAllAgents(agents.map((a) => ({ agent_id: a.agent_id, agent_name: a.agent_name }))))
        .catch(() => {});
    }
  }, [isAdmin]);

  const handleCreate = async () => {
    if (!newGroupName.trim()) return;
    setCreating(true);
    try {
      await groupApi.createGroup(newGroupName.trim(), newGroupDesc.trim());
      setNewGroupName("");
      setNewGroupDesc("");
      onSuccess("Group created");
      loadGroups();
    } catch (e: any) {
      onError(e.message || "Failed to create group");
    } finally {
      setCreating(false);
    }
  };

  const toggleExpand = async (groupId: string) => {
    if (expandedGroup === groupId) {
      setExpandedGroup(null);
      setGroupDetail(null);
      return;
    }
    try {
      setGroupDetail(await groupApi.getGroup(groupId));
      setExpandedGroup(groupId);
    } catch (e: any) {
      onError(e.message || "Failed to load group");
    }
  };

  return (
    <div>
      {isAdmin && (
        <div className="console-form-row" style={{ marginBottom: 16 }}>
          <input
            className="console-input"
            placeholder="Group name"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            style={{ flex: "1 1 180px" }}
          />
          <input
            className="console-input"
            placeholder="Description (optional)"
            value={newGroupDesc}
            onChange={(e) => setNewGroupDesc(e.target.value)}
            style={{ flex: "2 1 220px" }}
          />
          <button
            onClick={handleCreate}
            disabled={creating || !newGroupName.trim()}
            className="btn btn-primary"
            style={{ whiteSpace: "nowrap" }}
          >
            {creating ? "Creating..." : "+ Create Group"}
          </button>
        </div>
      )}

      {groups.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem", fontSize: 13.5 }}>
          No groups yet. {isAdmin ? "Create one to control agent visibility." : "Ask an admin to add you to a group."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {groups.map((g) => (
            <div key={g.group_id}>
              <div
                onClick={() => toggleExpand(g.group_id)}
                className="console-subcard"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  cursor: "pointer",
                  borderColor: expandedGroup === g.group_id ? "rgba(59,130,246,0.45)" : "var(--border-subtle)",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Folder size={14} /> {g.name}
                  </div>
                  {g.description && (
                    <div style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 2 }}>{g.description}</div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                  <span style={{ fontSize: 12, color: "var(--accent-blue)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Bot size={13} /> {g.agent_count}
                  </span>
                  <span style={{ fontSize: 12, color: "var(--accent-purple)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Users size={13} /> {g.member_count}
                  </span>
                  {expandedGroup === g.group_id ? (
                    <ChevronUp size={14} color="var(--text-muted)" />
                  ) : (
                    <ChevronDown size={14} color="var(--text-muted)" />
                  )}
                </div>
              </div>

              {expandedGroup === g.group_id && groupDetail && (
                <div
                  className="console-subcard"
                  style={{ borderTop: "none", borderRadius: "0 0 10px 10px", marginTop: -2 }}
                >
                  <div style={{ marginBottom: 14 }}>
                    <h4 style={{ fontSize: 12.5, color: "var(--accent-blue)", margin: "0 0 8px", display: "flex", alignItems: "center", gap: 6 }}>
                      <Bot size={14} /> Agents ({groupDetail.agents.length})
                    </h4>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                      {groupDetail.agents.length === 0 ? (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>No agents assigned</span>
                      ) : (
                        groupDetail.agents.map((a) => (
                          <span
                            key={a.agent_id}
                            className="role-chip"
                            style={{ background: "rgba(59,130,246,0.12)", color: "var(--accent-blue)" }}
                          >
                            {a.agent_name}
                            {isAdmin && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await groupApi.removeAgent(g.group_id, a.agent_id);
                                  setGroupDetail(await groupApi.getGroup(g.group_id));
                                  loadGroups();
                                }}
                                style={{ background: "none", border: "none", color: "var(--accent-red)", cursor: "pointer", padding: 0, display: "inline-flex" }}
                                title="Remove agent from group"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))
                      )}
                    </div>
                    {isAdmin && (
                      <select
                        className="console-select"
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          try {
                            await groupApi.assignAgent(g.group_id, e.target.value);
                            setGroupDetail(await groupApi.getGroup(g.group_id));
                            loadGroups();
                          } catch (err: any) {
                            onError(err.message || "Failed to add agent");
                          }
                          e.target.value = "";
                        }}
                        style={{ padding: "5px 8px", fontSize: 12 }}
                      >
                        <option value="">+ Add agent...</option>
                        {allAgents
                          .filter((a) => !groupDetail.agents.find((ga) => ga.agent_id === a.agent_id))
                          .map((a) => (
                            <option key={a.agent_id} value={a.agent_id}>
                              {a.agent_name}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>

                  <div style={{ marginBottom: 14 }}>
                    <h4 style={{ fontSize: 12.5, color: "var(--accent-purple)", margin: "0 0 8px", display: "flex", alignItems: "center", gap: 6 }}>
                      <Users size={14} /> Members ({groupDetail.members.length})
                    </h4>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                      {groupDetail.members.length === 0 ? (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>No members — only Admins can see these agents</span>
                      ) : (
                        groupDetail.members.map((m) => (
                          <span
                            key={m.user_id}
                            className="role-chip"
                            style={{ background: "rgba(139,92,246,0.12)", color: "var(--accent-purple)" }}
                          >
                            {m.name}
                            {isAdmin && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await groupApi.removeMember(g.group_id, m.user_id);
                                  setGroupDetail(await groupApi.getGroup(g.group_id));
                                  loadGroups();
                                }}
                                style={{ background: "none", border: "none", color: "var(--accent-red)", cursor: "pointer", padding: 0, display: "inline-flex" }}
                                title="Remove member from group"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))
                      )}
                    </div>
                    {isAdmin && (
                      <select
                        className="console-select"
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          await groupApi.addMember(g.group_id, e.target.value);
                          setGroupDetail(await groupApi.getGroup(g.group_id));
                          loadGroups();
                          e.target.value = "";
                        }}
                        style={{ padding: "5px 8px", fontSize: 12 }}
                      >
                        <option value="">+ Add member...</option>
                        {members
                          .filter((m) => !groupDetail.members.find((gm) => gm.user_id === m.user_id))
                          .map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.name} ({ROLE_LABELS[m.role] || m.role})
                            </option>
                          ))}
                      </select>
                    )}
                  </div>

                  {isSuperAdmin && (
                    <button
                      onClick={() =>
                        requestConfirm({
                          title: "Delete Group",
                          message: `Delete group "${g.name}"? Agents won't be deleted, just unlinked.`,
                          confirmLabel: "Delete Group",
                          action: async () => {
                            try {
                              await groupApi.deleteGroup(g.group_id);
                              onSuccess(`Group "${g.name}" deleted`);
                              setExpandedGroup(null);
                              loadGroups();
                            } catch (e: any) {
                              onError(e.message || "Failed to delete group");
                            }
                          },
                        })
                      }
                      className="btn btn-danger btn-sm"
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <Trash2 size={13} /> Delete Group
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
