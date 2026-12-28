"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { getInitials } from "@/lib/format";
import { ChevronDown, KeyRound, LogOut, Settings } from "lucide-react";

export default function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (!user) return null;

  const initials = getInitials(user.name);
  const displayRole = user.org?.role || user.role;

  const roleBadgeColor: Record<string, string> = {
    SUPER_ADMIN: "#f59e0b",
    ADMIN: "var(--accent-red)",
    OPERATOR: "var(--accent-yellow)",
    VIEWER: "var(--accent-cyan)",
  };

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  return (
    <div className="user-menu-wrapper" ref={ref}>
      <button className="user-menu-trigger" onClick={() => setOpen(!open)} aria-expanded={open}>
        {user.avatar_url ? (
          <img src={user.avatar_url} alt={user.name} className="user-avatar" />
        ) : (
          <div className="user-avatar-initials">{initials}</div>
        )}
        <div className="user-menu-info">
          <span className="user-menu-name">{user.name}</span>
          <span className="user-menu-role" style={{ color: roleBadgeColor[displayRole] || "var(--text-muted)" }}>
            {displayRole}
          </span>
        </div>
        <ChevronDown
          className="user-menu-chevron"
          size={14}
          style={{ transform: open ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.15s ease" }}
        />
      </button>

      {open && (
        <div className="user-menu-dropdown">
          <div className="user-menu-dropdown-header">
            <div style={{ fontWeight: 600, fontSize: 13, color: "var(--text-primary)" }}>{user.name}</div>
            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{user.email}</div>
          </div>
          <div className="user-menu-dropdown-divider" />
          <button
            className="user-menu-dropdown-item"
            onClick={() => {
              setOpen(false);
              router.push("/settings?tab=general");
            }}
            style={{ display: "flex", alignItems: "center", gap: 8 }}
          >
            <Settings size={14} /> Profile Settings
          </button>
          <button
            className="user-menu-dropdown-item"
            onClick={() => {
              setOpen(false);
              router.push("/settings?tab=api");
            }}
            style={{ display: "flex", alignItems: "center", gap: 8 }}
          >
            <KeyRound size={14} /> API Keys &amp; Access
          </button>
          <div className="user-menu-dropdown-divider" />
          <button
            className="user-menu-dropdown-item user-menu-logout"
            onClick={handleLogout}
            style={{ display: "flex", alignItems: "center", gap: 8 }}
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
