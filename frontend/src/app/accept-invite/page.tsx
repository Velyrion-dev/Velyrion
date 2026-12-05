"use client";
import { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { orgApi } from "@/lib/api";

function AcceptInviteContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { isAuthenticated, isLoading, user, refreshUser } = useAuth();
  const tokenParam = searchParams.get("token") || "";

  const [token, setToken] = useState(tokenParam);
  const [status, setStatus] = useState<"idle" | "accepting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleAccept = useCallback(async (inviteToken: string) => {
    if (!inviteToken.trim()) return;
    setStatus("accepting");
    setMessage("");
    try {
      const res = await orgApi.acceptInvite(inviteToken.trim());
      await refreshUser();
      setStatus("success");
      setMessage(res.message || "Invitation accepted!");
      setTimeout(() => router.push("/org"), 1500);
    } catch (err: unknown) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Failed to accept invitation");
    }
  }, [refreshUser, router]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && tokenParam && status === "idle") {
      handleAccept(tokenParam);
    }
  }, [isLoading, isAuthenticated, tokenParam, status, handleAccept]);

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-logo">
            <div className="auth-logo-text" style={{ fontSize: 22, fontWeight: 900, letterSpacing: "0.15em", color: "var(--text-primary)" }}>
              VELYRION
            </div>
            <div className="auth-logo-sub" style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 4 }}>
              Organization Invitation
            </div>
          </div>

          {!isLoading && !isAuthenticated ? (
            <>
              <h2 className="auth-title">Sign in to accept invitation</h2>
              <p className="auth-subtitle">Sign in or create an account using the invited email address, then return to this link.</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <Link href="/login" className="auth-btn auth-btn-primary" style={{ textAlign: "center", textDecoration: "none" }}>
                  Sign in to existing account
                </Link>
                <Link href="/signup" className="btn btn-secondary" style={{ textAlign: "center", textDecoration: "none", padding: "12px" }}>
                  Create new account
                </Link>
              </div>
            </>
          ) : (
            <>
              <h2 className="auth-title">Join Organization</h2>
              <p className="auth-subtitle">Signed in as <strong>{user?.email}</strong></p>

              {status === "error" && <div className="auth-error">{message}</div>}
              {status === "success" && (
                <div style={{ padding: "14px", background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: 8, fontSize: 13, color: "var(--accent-green)", marginBottom: 14 }}>
                  {message} Redirecting to Organization Console...
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAccept(token);
                }}
                className="auth-form"
              >
                <div className="auth-field">
                  <label>Invitation Token</label>
                  <input
                    type="text"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste invitation token"
                    required
                  />
                </div>
                <button type="submit" className="auth-btn auth-btn-primary" disabled={status === "accepting" || status === "success"}>
                  {status === "accepting" ? <span className="auth-spinner" /> : "Accept & Join Organization"}
                </button>
              </form>

              <div className="auth-footer">
                <Link href="/org" className="auth-link">Go to Organization Console</Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteContent />
    </Suspense>
  );
}
