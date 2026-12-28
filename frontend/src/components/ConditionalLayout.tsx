"use client";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "./Sidebar";
import { ToastProvider } from "./ToastProvider";
import { useAuth } from "@/lib/auth";
import { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";

const PUBLIC_PATHS = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/accept-invite", "/privacy", "/security", "/terms"];

export default function ConditionalLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isPublic = PUBLIC_PATHS.includes(pathname);

  // Close sidebar on route change (mobile UX)
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isPublic) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, isPublic, router]);

  // Lock background body scroll while mobile drawer is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = sidebarOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [sidebarOpen]);

  // Public pages (landing, login, signup)
  if (isPublic) {
    return <ToastProvider>{children}</ToastProvider>;
  }

  // Loading auth state
  if (isLoading) {
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        height: "100vh", background: "var(--bg-primary)",
      }}>
        <div style={{ textAlign: "center" }}>
          <div style={{
            fontSize: 36, fontWeight: 800, letterSpacing: 3,
            background: "linear-gradient(135deg, var(--accent-cyan), var(--accent-purple))",
            WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            marginBottom: 16,
          }}>VELYRION</div>
          <div className="loading-shimmer" style={{ width: 200, height: 4, borderRadius: 4 }} />
        </div>
      </div>
    );
  }

  // Not authenticated — will redirect via useEffect
  if (!isAuthenticated) {
    return null;
  }

  // Authenticated — show sticky mobile header + slide-over sidebar layout
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV;
  return (
    <ToastProvider>
      <header className="mobile-topbar">
        <button
          className="mobile-menu-toggle"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={sidebarOpen}
        >
          {sidebarOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
        <div className="mobile-topbar-brand">
          <span className="mobile-topbar-title">VELYRION</span>
          {appEnv && appEnv !== "prod" && (
            <span
              className="mobile-topbar-badge"
              style={
                appEnv === "uat"
                  ? { background: "rgba(245, 158, 11, 0.18)", color: "#f59e0b", borderColor: "rgba(245, 158, 11, 0.35)" }
                  : { background: "rgba(59, 130, 246, 0.18)", color: "#60a5fa", borderColor: "rgba(59, 130, 246, 0.35)" }
              }
            >
              {appEnv.toUpperCase()}
            </span>
          )}
        </div>
        <div style={{ width: 40 }} aria-hidden="true" />
      </header>
      <div className={sidebarOpen ? "sidebar-overlay active" : "sidebar-overlay"} onClick={() => setSidebarOpen(false)} />
      <Sidebar className={sidebarOpen ? "open" : ""} />
      <main className="main-content">{children}</main>
    </ToastProvider>
  );
}
