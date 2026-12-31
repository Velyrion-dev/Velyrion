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
  type OrgMember,
  type OrgInvitation,
  type AgentGroupSummary,
  type AgentGroupDetail,
  api,
} from "@/lib/api";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDate, formatDateTime, getInitials } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { cn } from "@/lib/utils";

const ORG_ROLES = ["SUPER_ADMIN", "ADMIN", "OPERATOR", "VIEWER"];

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  OPERATOR: "Operator",
  VIEWER: "Viewer",
};

const ROLE_AVATAR_BG: Record<string, string> = {
  SUPER_ADMIN: "bg-amber-500",
  ADMIN: "bg-violet-500",
  OPERATOR: "bg-blue-500",
  VIEWER: "bg-slate-500",
};

const ROLE_ICON_COMPONENTS: Record<string, React.ComponentType<{ className?: string }>> = {
  SUPER_ADMIN: Crown,
  ADMIN: Shield,
  OPERATOR: Settings,
  VIEWER: Eye,
};

export default function OrgPage() {
  const { user } = useAuth();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load organization");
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
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to send invitation");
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
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to change role");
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
        } catch (e: unknown) {
          setError(e instanceof Error ? e.message : "Failed to remove member");
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="console-page flex min-h-[60vh] items-center justify-center">
        <div className="text-center">
          <Building2 className="mx-auto mb-3 h-9 w-9 text-blue-400" />
          <div className="text-sm text-[var(--text-muted)]">Loading organization...</div>
        </div>
      </div>
    );
  }

  if (!org?.org_id) {
    return (
      <div className="console-page mx-auto my-16 max-w-xl text-center">
        <Building2 className="mx-auto mb-4 h-14 w-14 text-blue-400" />
        <h2 className="mb-2 text-xl font-bold text-[var(--text-primary)]">No Organization Yet</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Create or join an organization to start managing your agents collaboratively.
        </p>
      </div>
    );
  }

  const RoleIcon = ROLE_ICON_COMPONENTS[orgRole] || Shield;

  return (
    <div className="console-page space-y-5">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2.5">
            <Building2 className="h-5 w-5 text-blue-400" />
            <span>{org.name}</span>
            <Badge variant={statusBadgeVariant(org.plan)}>{org.plan}</Badge>
          </span>
        }
        description={
          <>
            /{org.slug} · {org.member_count} members · {org.agent_count} agents · Your role:{" "}
            <strong className="text-[var(--text-primary)]">{ROLE_LABELS[orgRole] || orgRole}</strong>
          </>
        }
      />

      {error && (
        <div className="flex items-center justify-between gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-400">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
          </span>
          <button
            type="button"
            onClick={() => setError("")}
            className="cursor-pointer rounded p-0.5 hover:bg-red-500/15"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {success && (
        <div className="flex items-center justify-between gap-2.5 break-words rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[13px] text-emerald-400">
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0" /> {success}
          </span>
          <button
            type="button"
            onClick={() => setSuccess("")}
            className="cursor-pointer rounded p-0.5 hover:bg-emerald-500/15"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Members"
          value={org.member_count}
          subtitle={`of ${org.max_members} max`}
          accent="purple"
          icon={<Users className="h-4 w-4 text-violet-400" />}
        />
        <StatCard
          label="Agents"
          value={org.agent_count}
          subtitle={`of ${org.max_agents} max`}
          accent="blue"
          icon={<Bot className="h-4 w-4 text-blue-400" />}
        />
        <StatCard
          label="Plan"
          value={<span className="capitalize">{org.plan}</span>}
          subtitle="Workspace tier"
          accent="yellow"
          icon={<Gem className="h-4 w-4 text-amber-400" />}
        />
        <StatCard
          label="Your Role"
          value={<span className="text-xl">{ROLE_LABELS[orgRole] || orgRole}</span>}
          subtitle="Active access level"
          accent="cyan"
          icon={<RoleIcon className="h-4 w-4 text-cyan-400" />}
        />
      </div>

      {/* Members Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" /> Team Members ({members.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table className="min-w-[540px] rounded-t-none border-x-0 border-b-0">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                {isAdmin && <TableHead>Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.user_id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <div
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white overflow-hidden",
                          ROLE_AVATAR_BG[m.role] || "bg-blue-500"
                        )}
                      >
                        {m.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.avatar_url} alt="" className="h-8 w-8 rounded-full" />
                        ) : (
                          getInitials(m.name)
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                          {m.name}{" "}
                          {m.user_id === user?.user_id && (
                            <span className="font-normal text-[var(--text-muted)]">(you)</span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">{m.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {isSuperAdmin && m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" ? (
                      <Select
                        className="h-8 w-36 text-xs"
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                        disabled={changingRole === m.user_id}
                      >
                        {ORG_ROLES.filter((r) => r !== "SUPER_ADMIN").map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge variant={statusBadgeVariant(m.role)}>
                        {ROLE_LABELS[m.role] || m.role}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{formatDate(m.joined_at)}</TableCell>
                  {isAdmin && (
                    <TableCell>
                      {m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN" ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRemove(m.user_id, m.name)}
                        >
                          Remove
                        </Button>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">—</span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Invite Section */}
      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4" /> Invite Member
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <Input
                type="email"
                placeholder="teammate@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="min-w-[200px] flex-1"
                onKeyDown={(e) => e.key === "Enter" && handleInvite()}
              />
              <Select
                className="w-36"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
              >
                {ORG_ROLES.filter((r) => r !== "SUPER_ADMIN").map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
              <Button onClick={handleInvite} disabled={inviting || !inviteEmail.trim()}>
                {inviting ? "Sending..." : "Send Invite"}
              </Button>
            </div>

            {invitations.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                  Pending Invitations ({invitations.length})
                </h3>
                {invitations.map((inv) => (
                  <div
                    key={inv.invite_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] text-[var(--text-primary)]">{inv.email}</span>
                      <Badge variant={statusBadgeVariant(inv.role)}>
                        {ROLE_LABELS[inv.role] || inv.role}
                      </Badge>
                    </div>
                    <span className="text-xs text-[var(--text-muted)]">
                      Expires {formatDate(inv.expires_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Agent Groups Section */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Folder className="h-4 w-4" /> Agent Groups
          </CardTitle>
          <span className="text-xs text-[var(--text-muted)]">
            {isAdmin
              ? "Admins see all agents · Operators & Viewers see assigned groups"
              : "Showing agents from your assigned groups"}
          </span>
        </CardHeader>
        <CardContent>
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
        </CardContent>
      </Card>

      {/* Ownership Transfer */}
      {isSuperAdmin && members.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Crown className="h-4 w-4 text-amber-400" /> Transfer Ownership
            </CardTitle>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Transfer the Super Admin role to another member. You will become an Admin.
            </p>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2.5">
              <Select
                className="min-w-[220px] max-w-sm flex-1"
                value={transferTarget}
                onChange={(e) => setTransferTarget(e.target.value)}
              >
                <option value="">Select new owner...</option>
                {members
                  .filter((m) => m.user_id !== user?.user_id && m.role !== "SUPER_ADMIN")
                  .map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.name} ({ROLE_LABELS[m.role] || m.role})
                    </option>
                  ))}
              </Select>
              <Button
                variant="warning"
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
                      } catch (e: unknown) {
                        setError(e instanceof Error ? e.message : "Transfer failed");
                      }
                    },
                  });
                }}
              >
                Transfer
              </Button>
            </div>
          </CardContent>
        </Card>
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
  const [orgs, setOrgs] = useState<
    { org_id: string; name: string; slug: string; plan: string; role: string; is_active: boolean }[]
  >([]);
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
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : "Failed to switch");
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ArrowRightLeft className="h-4 w-4" /> Switch Organization
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2.5">
        {orgs.map((o) => (
          <Button
            key={o.org_id}
            variant={o.is_active ? "default" : "secondary"}
            size="sm"
            onClick={() => !o.is_active && handleSwitch(o.org_id)}
            disabled={switching || o.is_active}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>{o.name}</span>
            <span className="text-[11px] opacity-80">{ROLE_LABELS[o.role] || o.role}</span>
            {o.is_active && <Check className="h-3.5 w-3.5" />}
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}

function AuditLogViewer() {
  const [logs, setLogs] = useState<
    { log_id: string; action: string; actor_email: string; target_email: string; details: string; created_at: string }[]
  >([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    orgApi.getAuditLog(30).then(setLogs).catch(() => {});
  }, []);

  const ACTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
    INVITE_SENT: Mail,
    ROLE_CHANGE: RefreshCw,
    MEMBER_REMOVED: AlertCircle,
    TRANSFER_OWNERSHIP: Crown,
    GROUP_CREATED: Folder,
    GROUP_DELETED: Trash2,
  };

  if (logs.length === 0) return null;

  return (
    <Card>
      <CardContent className="p-5">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex w-full cursor-pointer items-center justify-between text-[var(--text-primary)]"
        >
          <span className="inline-flex items-center gap-2 text-base font-semibold">
            <FileText className="h-4 w-4" /> Audit Log ({logs.length})
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>

        {expanded && (
          <div className="mt-3.5 max-h-[400px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
            {logs.map((l) => {
              const Icon = ACTION_ICONS[l.action] || FileText;
              return (
                <div key={l.log_id} className="flex items-start gap-2.5 py-2.5">
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-[var(--text-primary)]">
                      <strong>{l.actor_email}</strong> — {l.details || l.action}
                    </div>
                    {l.target_email && (
                      <div className="text-xs text-[var(--text-muted)]">Target: {l.target_email}</div>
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
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : "Failed to create group");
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
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : "Failed to load group");
    }
  };

  return (
    <div className="space-y-4">
      {isAdmin && (
        <div className="flex flex-wrap gap-2.5">
          <Input
            placeholder="Group name"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            className="min-w-[180px] flex-1"
          />
          <Input
            placeholder="Description (optional)"
            value={newGroupDesc}
            onChange={(e) => setNewGroupDesc(e.target.value)}
            className="min-w-[220px] flex-[2]"
          />
          <Button onClick={handleCreate} disabled={creating || !newGroupName.trim()}>
            {creating ? "Creating..." : "+ Create Group"}
          </Button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="py-6 text-center text-[13.5px] text-[var(--text-muted)]">
          No groups yet.{" "}
          {isAdmin ? "Create one to control agent visibility." : "Ask an admin to add you to a group."}
        </div>
      ) : (
        <div className="space-y-2.5">
          {groups.map((g) => (
            <div key={g.group_id}>
              <button
                type="button"
                onClick={() => toggleExpand(g.group_id)}
                className={cn(
                  "flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg border bg-[var(--bg-secondary)] px-4 py-3 text-left transition-colors",
                  expandedGroup === g.group_id
                    ? "rounded-b-none border-blue-500/45"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-active)]"
                )}
              >
                <div>
                  <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    <Folder className="h-3.5 w-3.5" /> {g.name}
                  </div>
                  {g.description && <div className="mt-0.5 text-xs text-[var(--text-muted)]">{g.description}</div>}
                </div>
                <div className="flex items-center gap-3.5 text-xs">
                  <span className="inline-flex items-center gap-1 text-blue-400">
                    <Bot className="h-3.5 w-3.5" /> {g.agent_count}
                  </span>
                  <span className="inline-flex items-center gap-1 text-violet-400">
                    <Users className="h-3.5 w-3.5" /> {g.member_count}
                  </span>
                  {expandedGroup === g.group_id ? (
                    <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  )}
                </div>
              </button>

              {expandedGroup === g.group_id && groupDetail && (
                <div className="space-y-3.5 rounded-b-lg border border-t-0 border-blue-500/45 bg-[var(--bg-secondary)] px-4 py-3.5">
                  <div>
                    <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-blue-400">
                      <Bot className="h-3.5 w-3.5" /> Agents ({groupDetail.agents.length})
                    </h4>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {groupDetail.agents.length === 0 ? (
                        <span className="text-xs text-[var(--text-muted)]">No agents assigned</span>
                      ) : (
                        groupDetail.agents.map((a) => (
                          <Badge key={a.agent_id} className="gap-1.5">
                            {a.agent_name}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await groupApi.removeAgent(g.group_id, a.agent_id);
                                  setGroupDetail(await groupApi.getGroup(g.group_id));
                                  loadGroups();
                                }}
                                className="cursor-pointer text-red-400 hover:text-red-300"
                                title="Remove agent from group"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </Badge>
                        ))
                      )}
                    </div>
                    {isAdmin && (
                      <Select
                        className="h-8 max-w-xs text-xs"
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          try {
                            await groupApi.assignAgent(g.group_id, e.target.value);
                            setGroupDetail(await groupApi.getGroup(g.group_id));
                            loadGroups();
                          } catch (err: unknown) {
                            onError(err instanceof Error ? err.message : "Failed to add agent");
                          }
                          e.target.value = "";
                        }}
                      >
                        <option value="">+ Add agent...</option>
                        {allAgents
                          .filter((a) => !groupDetail.agents.find((ga) => ga.agent_id === a.agent_id))
                          .map((a) => (
                            <option key={a.agent_id} value={a.agent_id}>
                              {a.agent_name}
                            </option>
                          ))}
                      </Select>
                    )}
                  </div>

                  <div>
                    <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-violet-400">
                      <Users className="h-3.5 w-3.5" /> Members ({groupDetail.members.length})
                    </h4>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {groupDetail.members.length === 0 ? (
                        <span className="text-xs text-[var(--text-muted)]">
                          No members — only Admins can see these agents
                        </span>
                      ) : (
                        groupDetail.members.map((m) => (
                          <Badge key={m.user_id} variant="purple" className="gap-1.5">
                            {m.name}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await groupApi.removeMember(g.group_id, m.user_id);
                                  setGroupDetail(await groupApi.getGroup(g.group_id));
                                  loadGroups();
                                }}
                                className="cursor-pointer text-red-400 hover:text-red-300"
                                title="Remove member from group"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </Badge>
                        ))
                      )}
                    </div>
                    {isAdmin && (
                      <Select
                        className="h-8 max-w-xs text-xs"
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          await groupApi.addMember(g.group_id, e.target.value);
                          setGroupDetail(await groupApi.getGroup(g.group_id));
                          loadGroups();
                          e.target.value = "";
                        }}
                      >
                        <option value="">+ Add member...</option>
                        {members
                          .filter((m) => !groupDetail.members.find((gm) => gm.user_id === m.user_id))
                          .map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.name} ({ROLE_LABELS[m.role] || m.role})
                            </option>
                          ))}
                      </Select>
                    )}
                  </div>

                  {isSuperAdmin && (
                    <Button
                      variant="destructive"
                      size="sm"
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
                            } catch (e: unknown) {
                              onError(e instanceof Error ? e.message : "Failed to delete group");
                            }
                          },
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete Group
                    </Button>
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
