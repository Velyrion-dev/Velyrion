"use client";
import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/lib/auth";
import {
  Building2, Users, Bot, Crown, Shield, Settings, Eye, Gem,
  Folder, Mail, Trash2, ArrowRightLeft, FileText, AlertCircle, Check, X, RefreshCw
} from 'lucide-react';
import { orgApi, groupApi, OrgMember, OrgInvitation, AgentGroupSummary, AgentGroupDetail, api } from "@/lib/api";

const ORG_ROLES = ["SUPER_ADMIN", "ADMIN", "OPERATOR", "VIEWER"];

const ROLE_COLORS: Record<string, string> = {
  SUPER_ADMIN: "#f59e0b",
  ADMIN: "#8b5cf6",
  OPERATOR: "#3b82f6",
  VIEWER: "#6b7280",
};

const ROLE_ICONS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  OPERATOR: "Operator",
  VIEWER: "Viewer",
};
const ROLE_ICON_COMPONENTS: Record<string, any> = {
  SUPER_ADMIN: Crown,
  ADMIN: Shield,
  OPERATOR: Settings,
  VIEWER: Eye,
};

const PLAN_BADGES: Record<string, { bg: string; text: string }> = {
  free: { bg: "rgba(107,114,128,0.15)", text: "#9ca3af" },
  pro: { bg: "rgba(59,130,246,0.15)", text: "#60a5fa" },
  enterprise: { bg: "rgba(245,158,11,0.15)", text: "#f59e0b" },
};

export default function OrgPage() {
  const { user } = useAuth();
  const [org, setOrg] = useState<any>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [invitations, setInvitations] = useState<OrgInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("VIEWER");
  const [inviting, setInviting] = useState(false);

  // Role change
  const [changingRole, setChangingRole] = useState<string | null>(null);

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
            const invData = await orgApi.getInvitations();
            setInvitations(invData);
          } catch { setInvitations([]); }
        }
      }
    } catch (e: any) {
      setError(e.message || "Failed to load organization");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { loadData(); }, [loadData]);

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

  const handleRemove = async (userId: string, name: string) => {
    if (!confirm(`Remove ${name} from the organization?`)) return;
    setError("");
    try {
      await orgApi.removeMember(userId);
      setSuccess(`${name} has been removed`);
      loadData();
    } catch (e: any) {
      setError(e.message || "Failed to remove member");
    }
  };

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "1rem" }}><Building2 style={{ width: 40, height: 40, color: "var(--accent-blue)" }} /></div>
          <div style={{ color: "#9ca3af" }}>Loading organization...</div>
        </div>
      </div>
    );
  }

  if (!org?.org_id) {
    return (
      <div style={{ maxWidth: 600, margin: "4rem auto", textAlign: "center", padding: "2rem" }}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: "1.5rem" }}><Building2 style={{ width: 64, height: 64, color: "var(--accent-blue)" }} /></div>
        <h2 style={{ fontSize: "1.5rem", marginBottom: "1rem", color: "#e5e7eb" }}>No Organization Yet</h2>
        <p style={{ color: "#9ca3af", marginBottom: "2rem" }}>Create or join an organization to start managing your agents collaboratively.</p>
      </div>
    );
  }

  const planBadge = PLAN_BADGES[org.plan] || PLAN_BADGES.free;

  return (
    <div style={{ padding: "2rem", maxWidth: 1200, margin: "0 auto" }}>
      {/* Header */}
      <div style={{ marginBottom: "2rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "0.5rem" }}>
          <h1 style={{ fontSize: "1.75rem", fontWeight: 700, color: "#f3f4f6", margin: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Building2 style={{ width: 22, height: 22 }} /> {org.name}</span>
          </h1>
          <span style={{
            padding: "0.25rem 0.75rem",
            borderRadius: "9999px",
            fontSize: "0.75rem",
            fontWeight: 600,
            textTransform: "uppercase",
            background: planBadge.bg,
            color: planBadge.text,
          }}>
            {org.plan}
          </span>
        </div>
        <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>
          /{org.slug} · {org.member_count} members · {org.agent_count} agents · Your role: {orgRole}
        </p>
      </div>

      {/* Alerts */}
      {error && (
        <div style={{
          padding: "0.75rem 1rem", marginBottom: "1rem", borderRadius: 8,
          background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171",
        }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><AlertCircle style={{ width: 14, height: 14 }} /> {error}</span>
          <button onClick={() => setError("")} style={{ float: "right", background: "none", border: "none", color: "#f87171", cursor: "pointer", display: "inline-flex", alignItems: "center" }}><X style={{ width: 14, height: 14 }} /></button>
        </div>
      )}
      {success && (
        <div style={{
          padding: "0.75rem 1rem", marginBottom: "1rem", borderRadius: 8,
          background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.3)", color: "#4ade80",
        }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Check style={{ width: 14, height: 14 }} /> {success}</span>
          <button onClick={() => setSuccess("")} style={{ float: "right", background: "none", border: "none", color: "#4ade80", cursor: "pointer", display: "inline-flex", alignItems: "center" }}><X style={{ width: 14, height: 14 }} /></button>
        </div>
      )}

      {/* Stats Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
        {[
          { label: "Members", value: org.member_count, max: org.max_members, icon: Users, color: "#8b5cf6" },
          { label: "Agents", value: org.agent_count, max: org.max_agents, icon: Bot, color: "#3b82f6" },
          { label: "Plan", value: org.plan.charAt(0).toUpperCase() + org.plan.slice(1), icon: Gem, color: "#f59e0b" },
          { label: "Your Role", value: orgRole, icon: ROLE_ICON_COMPONENTS[orgRole] || Shield, color: ROLE_COLORS[orgRole] || "#6b7280" },
        ].map((card) => (
          <div key={card.label} style={{
            background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12, padding: "1.25rem",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
              <span style={{ color: "#9ca3af", fontSize: "0.8rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>{card.label}</span>
              <span style={{ display: "flex", alignItems: "center" }}>{typeof card.icon === "function" ? <card.icon style={{ width: 20, height: 20, color: card.color }} /> : null}</span>
            </div>
            <div style={{ fontSize: "1.5rem", fontWeight: 700, color: card.color }}>{card.value}</div>
            {card.max && <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>of {card.max} max</div>}
          </div>
        ))}
      </div>

      {/* Members Table */}
      <div style={{
        background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
      }}>
        <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", marginBottom: "1rem" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Users style={{ width: 18, height: 18 }} /> Team Members ({members.length})</span>
        </h2>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                {["Member", "Role", "Joined", ...(isAdmin ? ["Actions"] : [])].map((h) => (
                  <th key={h} style={{ padding: "0.75rem", textAlign: "left", fontSize: "0.75rem", color: "#9ca3af", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                  <td style={{ padding: "0.75rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                      <div style={{
                        width: 36, height: 36, borderRadius: "50%",
                        background: `linear-gradient(135deg, ${ROLE_COLORS[m.role] || "#6b7280"}, #1f2937)`,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: "0.875rem", fontWeight: 600, color: "#fff",
                      }}>
                        {m.avatar_url ? <img src={m.avatar_url} alt="" style={{ width: 36, height: 36, borderRadius: "50%" }} /> : m.name[0]?.toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontWeight: 500, color: "#e5e7eb", fontSize: "0.875rem" }}>
                          {m.name} {m.user_id === user?.user_id && <span style={{ color: "#6b7280" }}>(you)</span>}
                        </div>
                        <div style={{ color: "#6b7280", fontSize: "0.75rem" }}>{m.email}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: "0.75rem" }}>
                    {isSuperAdmin && m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" ? (
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                        disabled={changingRole === m.user_id}
                        style={{
                          background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: 6, padding: "0.375rem 0.5rem", color: ROLE_COLORS[m.role],
                          fontSize: "0.8rem", cursor: "pointer",
                        }}
                      >
                        {ORG_ROLES.filter(r => r !== "SUPER_ADMIN").map(r => (
                          <option key={r} value={r}>{ROLE_ICONS[r]} {r}</option>
                        ))}
                      </select>
                    ) : (
                      <span style={{
                        display: "inline-flex", alignItems: "center", gap: "0.35rem",
                        padding: "0.25rem 0.625rem", borderRadius: 6,
                        background: `${ROLE_COLORS[m.role]}22`,
                        color: ROLE_COLORS[m.role],
                        fontSize: "0.8rem", fontWeight: 500,
                      }}>
                        {ROLE_ICONS[m.role]} {m.role}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: "0.75rem", color: "#9ca3af", fontSize: "0.8rem" }}>
                    {m.joined_at ? new Date(m.joined_at).toLocaleDateString() : "—"}
                  </td>
                  {isAdmin && (
                    <td style={{ padding: "0.75rem" }}>
                      {m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" && (
                        <button
                          onClick={() => handleRemove(m.user_id, m.name)}
                          style={{
                            background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)",
                            color: "#f87171", borderRadius: 6, padding: "0.35rem 0.75rem",
                            fontSize: "0.75rem", cursor: "pointer", transition: "all 0.2s",
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.2)"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.1)"; }}
                        >
                          Remove
                        </button>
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
        <div style={{
          background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
        }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", marginBottom: "1rem" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Mail style={{ width: 18, height: 18 }} /> Invite Member</span>
          </h2>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <input
              type="email"
              placeholder="Email address"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              style={{
                flex: "1 1 250px", padding: "0.625rem 1rem", borderRadius: 8,
                background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                color: "#e5e7eb", fontSize: "0.875rem", outline: "none",
              }}
              onKeyDown={(e) => e.key === "Enter" && handleInvite()}
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              style={{
                padding: "0.625rem 0.75rem", borderRadius: 8,
                background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                color: "#e5e7eb", fontSize: "0.875rem", cursor: "pointer",
              }}
            >
              {ORG_ROLES.filter(r => r !== "SUPER_ADMIN").map(r => (
                <option key={r} value={r}>{ROLE_ICONS[r]} {r}</option>
              ))}
            </select>
            <button
              onClick={handleInvite}
              disabled={inviting || !inviteEmail.trim()}
              style={{
                padding: "0.625rem 1.5rem", borderRadius: 8, border: "none",
                background: inviting ? "#4b5563" : "linear-gradient(135deg, #8b5cf6, #6366f1)",
                color: "#fff", fontWeight: 600, cursor: inviting ? "default" : "pointer",
                fontSize: "0.875rem", transition: "all 0.2s",
              }}
            >
              {inviting ? "Sending..." : "Send Invite"}
            </button>
          </div>

          {/* Pending Invitations */}
          {invitations.length > 0 && (
            <div style={{ marginTop: "1.25rem" }}>
              <h3 style={{ fontSize: "0.875rem", color: "#9ca3af", marginBottom: "0.75rem" }}>
                Pending Invitations ({invitations.length})
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {invitations.map((inv) => (
                  <div key={inv.invite_id} style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                    padding: "0.625rem 0.875rem", borderRadius: 8,
                    background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)",
                  }}>
                    <div>
                      <span style={{ color: "#e5e7eb", fontSize: "0.875rem" }}>{inv.email}</span>
                      <span style={{
                        marginLeft: "0.5rem", padding: "0.125rem 0.5rem", borderRadius: 4,
                        background: `${ROLE_COLORS[inv.role]}22`, color: ROLE_COLORS[inv.role],
                        fontSize: "0.7rem",
                      }}>
                        {inv.role}
                      </span>
                    </div>
                    <span style={{ color: "#6b7280", fontSize: "0.75rem" }}>
                      Expires {new Date(inv.expires_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ Agent Groups Section ═══ */}
      <div style={{
        background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", margin: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Folder style={{ width: 18, height: 18 }} /> Agent Groups</span>
          </h2>
          <span style={{ color: "#6b7280", fontSize: "0.8rem" }}>
            {isSuperAdmin || isAdmin ? "ADMIN+ sees all agents • OPERATOR/VIEWER see only their groups" : "You see agents from your assigned groups only"}
          </span>
        </div>

        <GroupsManager
          isAdmin={isAdmin}
          isSuperAdmin={isSuperAdmin}
          members={members}
          onSuccess={(msg: string) => { setSuccess(msg); loadData(); }}
          onError={(msg: string) => setError(msg)}
        />
      </div>

      {/* ═══ Ownership Transfer (SUPER_ADMIN only) ═══ */}
      {isSuperAdmin && members.length > 1 && (
        <div style={{
          background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
        }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", marginBottom: "1rem" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Crown style={{ width: 18, height: 18 }} /> Transfer Ownership</span>
          </h2>
          <p style={{ color: "#9ca3af", fontSize: "0.85rem", marginBottom: "1rem" }}>
            Transfer the SUPER_ADMIN role to another member. You will be demoted to ADMIN.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <select
              id="transfer-select"
              defaultValue=""
              style={{
                padding: "0.5rem 0.75rem", borderRadius: 8,
                background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                color: "#e5e7eb", fontSize: "0.85rem", cursor: "pointer",
              }}
            >
              <option value="">Select new owner...</option>
              {members
                .filter((m) => m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN")
                .map((m) => (
                  <option key={m.user_id} value={m.user_id}>{m.name} ({m.role})</option>
                ))}
            </select>
            <button
              onClick={async () => {
                const sel = (document.getElementById("transfer-select") as HTMLSelectElement)?.value;
                if (!sel) return;
                const target = members.find(m => m.user_id === sel);
                if (!confirm(`Transfer ownership to ${target?.name}? You will become ADMIN.`)) return;
                try {
                  await orgApi.transferOwnership(sel);
                  setSuccess("Ownership transferred successfully");
                  loadData();
                } catch (e: any) { setError(e.message); }
              }}
              style={{
                padding: "0.5rem 1.25rem", borderRadius: 8, border: "none",
                background: "linear-gradient(135deg, #f59e0b, #d97706)",
                color: "#fff", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem",
              }}
            >
              Transfer
            </button>
          </div>
        </div>
      )}

      {/* ═══ Multi-Org Switcher ═══ */}
      <OrgSwitcher onSwitch={() => { loadData(); window.location.reload(); }} onError={(msg: string) => setError(msg)} />

      {/* ═══ Audit Log (ADMIN+ only) ═══ */}
      {isAdmin && <AuditLogViewer />}
    </div>
  );
}

/* ── Org Switcher Component ── */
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
    <div style={{
      background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
    }}>
      <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", marginBottom: "1rem" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><ArrowRightLeft style={{ width: 18, height: 18 }} /> Switch Organization</span>
      </h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
        {orgs.map((o) => (
          <button
            key={o.org_id}
            onClick={() => !o.is_active && handleSwitch(o.org_id)}
            disabled={switching || o.is_active}
            style={{
              padding: "0.75rem 1.25rem", borderRadius: 10,
              border: o.is_active ? "2px solid #3b82f6" : "1px solid rgba(255,255,255,0.1)",
              background: o.is_active ? "rgba(59,130,246,0.1)" : "rgba(255,255,255,0.02)",
              color: o.is_active ? "#60a5fa" : "#e5e7eb",
              cursor: o.is_active ? "default" : "pointer",
              fontSize: "0.85rem", fontWeight: o.is_active ? 600 : 400,
              transition: "all 0.2s",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Building2 style={{ width: 14, height: 14 }} /> {o.name}</span>
            <span style={{ marginLeft: "0.5rem", fontSize: "0.7rem", color: "#9ca3af" }}>
              {o.role} {o.is_active && <Check style={{ width: 12, height: 12, display: "inline" }} />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── Audit Log Viewer Component ── */
function AuditLogViewer() {
  const [logs, setLogs] = useState<{ log_id: string; action: string; actor_email: string; target_email: string; details: string; created_at: string }[]>([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    orgApi.getAuditLog(30).then(setLogs).catch(() => {});
  }, []);

  const ACTION_ICONS: Record<string, any> = {
    INVITE_SENT: Mail,
    ROLE_CHANGE: RefreshCw,
    MEMBER_REMOVED: AlertCircle,
    TRANSFER_OWNERSHIP: Crown,
    GROUP_CREATED: Folder,
    GROUP_DELETED: Trash2,
  };

  if (logs.length === 0) return null;

  return (
    <div style={{
      background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: 12, padding: "1.5rem", marginBottom: "2rem",
    }}>
      <div
        onClick={() => setExpanded(!expanded)}
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
      >
        <h2 style={{ fontSize: "1.125rem", fontWeight: 600, color: "#e5e7eb", margin: 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><FileText style={{ width: 18, height: 18 }} /> Audit Log ({logs.length})</span>
        </h2>
        <span style={{ color: "#6b7280" }}>{expanded ? "▲" : "▼"}</span>
      </div>

      {expanded && (
        <div style={{ marginTop: "1rem", maxHeight: 400, overflowY: "auto" }}>
          {logs.map((l) => (
            <div key={l.log_id} style={{
              display: "flex", gap: "0.75rem", alignItems: "flex-start",
              padding: "0.6rem 0", borderBottom: "1px solid rgba(255,255,255,0.04)",
            }}>
              <span style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
      {(() => {
        const Icon = ACTION_ICONS[l.action] || FileText;
        return <Icon style={{ width: 15, height: 15, color: "var(--text-muted)" }} />;
      })()}
    </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.85rem", color: "#e5e7eb" }}>
                  <strong>{l.actor_email}</strong> — {l.details || l.action}
                </div>
                {l.target_email && (
                  <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>Target: {l.target_email}</div>
                )}
              </div>
              <span style={{ fontSize: "0.7rem", color: "#6b7280", whiteSpace: "nowrap" }}>
                {l.created_at ? new Date(l.created_at).toLocaleString() : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Groups Manager Component ── */
function GroupsManager({ isAdmin, isSuperAdmin, members, onSuccess, onError }: {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  members: OrgMember[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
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
      const data = await groupApi.listGroups();
      setGroups(data);
    } catch { /* ignore if no groups */ }
  }, []);

  useEffect(() => { loadGroups(); }, [loadGroups]);

  useEffect(() => {
    if (isAdmin) {
      api.getAgents().then((agents) => setAllAgents(agents.map(a => ({ agent_id: a.agent_id, agent_name: a.agent_name })))).catch(() => {});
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
      const detail = await groupApi.getGroup(groupId);
      setGroupDetail(detail);
      setExpandedGroup(groupId);
    } catch (e: any) {
      onError(e.message || "Failed to load group");
    }
  };

  const handleDeleteGroup = async (groupId: string, name: string) => {
    if (!confirm(`Delete group "${name}"? Agents won't be deleted, just unlinked.`)) return;
    try {
      await groupApi.deleteGroup(groupId);
      onSuccess(`Group "${name}" deleted`);
      setExpandedGroup(null);
      loadGroups();
    } catch (e: any) {
      onError(e.message || "Failed to delete group");
    }
  };

  const handleRemoveAgent = async (groupId: string, agentId: string) => {
    try {
      await groupApi.removeAgent(groupId, agentId);
      const detail = await groupApi.getGroup(groupId);
      setGroupDetail(detail);
      loadGroups();
    } catch (e: any) {
      onError(e.message || "Failed to remove agent");
    }
  };

  const handleAddMember = async (groupId: string, userId: string) => {
    try {
      await groupApi.addMember(groupId, userId);
      const detail = await groupApi.getGroup(groupId);
      setGroupDetail(detail);
      loadGroups();
    } catch (e: any) {
      onError(e.message || "Failed to add member");
    }
  };

  const handleRemoveMember = async (groupId: string, userId: string) => {
    try {
      await groupApi.removeMember(groupId, userId);
      const detail = await groupApi.getGroup(groupId);
      setGroupDetail(detail);
      loadGroups();
    } catch (e: any) {
      onError(e.message || "Failed to remove member");
    }
  };

  const ROLE_COLORS: Record<string, string> = {
    SUPER_ADMIN: "#f59e0b", ADMIN: "#8b5cf6", OPERATOR: "#3b82f6", VIEWER: "#6b7280",
  };

  return (
    <div>
      {/* Create Group Form */}
      {isAdmin && (
        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem", flexWrap: "wrap" }}>
          <input
            placeholder="Group name"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            style={{
              flex: "1 1 200px", padding: "0.5rem 0.75rem", borderRadius: 8,
              background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
              color: "#e5e7eb", fontSize: "0.85rem", outline: "none",
            }}
          />
          <input
            placeholder="Description (optional)"
            value={newGroupDesc}
            onChange={(e) => setNewGroupDesc(e.target.value)}
            style={{
              flex: "2 1 250px", padding: "0.5rem 0.75rem", borderRadius: 8,
              background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
              color: "#e5e7eb", fontSize: "0.85rem", outline: "none",
            }}
          />
          <button
            onClick={handleCreate}
            disabled={creating || !newGroupName.trim()}
            style={{
              padding: "0.5rem 1.25rem", borderRadius: 8, border: "none",
              background: creating ? "#4b5563" : "linear-gradient(135deg, #3b82f6, #6366f1)",
              color: "#fff", fontWeight: 600, cursor: creating ? "default" : "pointer",
              fontSize: "0.85rem",
            }}
          >
            {creating ? "Creating..." : "+ Create Group"}
          </button>
        </div>
      )}

      {/* Groups List */}
      {groups.length === 0 ? (
        <div style={{ textAlign: "center", color: "#6b7280", padding: "2rem", fontSize: "0.9rem" }}>
          No groups yet. {isAdmin ? "Create one to control agent visibility." : "Ask an admin to add you to a group."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {groups.map((g) => (
            <div key={g.group_id}>
              {/* Group Card */}
              <div
                onClick={() => toggleExpand(g.group_id)}
                style={{
                  display: "flex", justifyContent: "space-between", alignItems: "center",
                  padding: "1rem 1.25rem", borderRadius: 10, cursor: "pointer",
                  background: expandedGroup === g.group_id ? "rgba(59,130,246,0.08)" : "rgba(255,255,255,0.02)",
                  border: expandedGroup === g.group_id ? "1px solid rgba(59,130,246,0.3)" : "1px solid rgba(255,255,255,0.06)",
                  transition: "all 0.2s",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, color: "#e5e7eb", fontSize: "0.95rem" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Folder style={{ width: 14, height: 14 }} /> {g.name}</span>
                  </div>
                  {g.description && (
                    <div style={{ color: "#6b7280", fontSize: "0.8rem", marginTop: "0.2rem" }}>{g.description}</div>
                  )}
                </div>
                <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "#3b82f6", display: "inline-flex", alignItems: "center", gap: 4 }}><Bot style={{ width: 12, height: 12 }} /> {g.agent_count}</span>
                  <span style={{ fontSize: "0.8rem", color: "#8b5cf6", display: "inline-flex", alignItems: "center", gap: 4 }}><Users style={{ width: 12, height: 12 }} /> {g.member_count}</span>
                  <span style={{ color: "#6b7280", fontSize: "0.8rem" }}>{expandedGroup === g.group_id ? "▲" : "▼"}</span>
                </div>
              </div>

              {/* Expanded Detail */}
              {expandedGroup === g.group_id && groupDetail && (
                <div style={{
                  padding: "1rem 1.25rem", borderRadius: "0 0 10px 10px",
                  background: "rgba(255,255,255,0.015)", borderTop: "none",
                  border: "1px solid rgba(59,130,246,0.15)", borderTopWidth: 0,
                }}>
                  {/* Agents in Group */}
                  <div style={{ marginBottom: "1rem" }}>
                    <h4 style={{ fontSize: "0.85rem", color: "#3b82f6", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: 6 }}><Bot style={{ width: 14, height: 14 }} /> Agents ({groupDetail.agents.length})</h4>
                    {groupDetail.agents.length === 0 ? (
                      <div style={{ color: "#6b7280", fontSize: "0.8rem" }}>No agents assigned</div>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                        {groupDetail.agents.map((a) => (
                          <span key={a.agent_id} style={{
                            display: "inline-flex", alignItems: "center", gap: "0.4rem",
                            padding: "0.35rem 0.75rem", borderRadius: 6,
                            background: "rgba(59,130,246,0.1)", border: "1px solid rgba(59,130,246,0.2)",
                            color: "#60a5fa", fontSize: "0.8rem",
                          }}>
                            {a.agent_name}
                            {isAdmin && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleRemoveAgent(g.group_id, a.agent_id); }}
                                style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer", fontSize: "0.85rem", padding: 0, display: "inline-flex", alignItems: "center" }}
                                title="Remove agent from group"
                              >
                                <X style={{ width: 12, height: 12 }} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Add agent dropdown */}
                    {isAdmin && (
                      <div style={{ marginTop: "0.75rem" }}>
                        <select
                          onChange={async (e) => {
                            if (e.target.value) {
                              try {
                                await groupApi.assignAgent(g.group_id, e.target.value);
                                const detail = await groupApi.getGroup(g.group_id);
                                setGroupDetail(detail);
                                loadGroups();
                              } catch (err: any) {
                                onError(err.message || "Failed to add agent");
                              }
                              e.target.value = "";
                            }
                          }}
                          style={{
                            padding: "0.35rem 0.5rem", borderRadius: 6,
                            background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                            color: "#e5e7eb", fontSize: "0.8rem", cursor: "pointer",
                          }}
                        >
                          <option value="">+ Add agent...</option>
                          {allAgents
                            .filter((a) => !groupDetail.agents.find((ga) => ga.agent_id === a.agent_id))
                            .map((a) => (
                              <option key={a.agent_id} value={a.agent_id}>{a.agent_name}</option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Members in Group */}
                  <div style={{ marginBottom: "1rem" }}>
                    <h4 style={{ fontSize: "0.85rem", color: "#8b5cf6", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: 6 }}><Users style={{ width: 14, height: 14 }} /> Members ({groupDetail.members.length})</h4>
                    {groupDetail.members.length === 0 ? (
                      <div style={{ color: "#6b7280", fontSize: "0.8rem" }}>No members — only ADMIN+ can see these agents</div>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                        {groupDetail.members.map((m) => (
                          <span key={m.user_id} style={{
                            display: "inline-flex", alignItems: "center", gap: "0.4rem",
                            padding: "0.35rem 0.75rem", borderRadius: 6,
                            background: "rgba(139,92,246,0.1)", border: "1px solid rgba(139,92,246,0.2)",
                            color: "#a78bfa", fontSize: "0.8rem",
                          }}>
                            {m.name}
                            {isAdmin && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleRemoveMember(g.group_id, m.user_id); }}
                                style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer", fontSize: "0.85rem", padding: 0, display: "inline-flex", alignItems: "center" }}
                                title="Remove member from group"
                              >
                                <X style={{ width: 12, height: 12 }} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Quick add member */}
                    {isAdmin && (
                      <div style={{ marginTop: "0.75rem" }}>
                        <select
                          onChange={(e) => {
                            if (e.target.value) {
                              handleAddMember(g.group_id, e.target.value);
                              e.target.value = "";
                            }
                          }}
                          style={{
                            padding: "0.35rem 0.5rem", borderRadius: 6,
                            background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.15)",
                            color: "#e5e7eb", fontSize: "0.8rem", cursor: "pointer",
                          }}
                        >
                          <option value="">+ Add member...</option>
                          {members
                            .filter((m) => !groupDetail.members.find((gm) => gm.user_id === m.user_id))
                            .map((m) => (
                              <option key={m.user_id} value={m.user_id}>{m.name} ({m.role})</option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Delete Button */}
                  {isSuperAdmin && (
                    <button
                      onClick={() => handleDeleteGroup(g.group_id, g.name)}
                      style={{
                        padding: "0.4rem 1rem", borderRadius: 6, border: "1px solid rgba(239,68,68,0.3)",
                        background: "rgba(239,68,68,0.08)", color: "#f87171",
                        fontSize: "0.8rem", cursor: "pointer",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Trash2 style={{ width: 14, height: 14 }} /> Delete Group</span>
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
