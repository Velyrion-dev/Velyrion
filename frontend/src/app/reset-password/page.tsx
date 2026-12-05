"use client";
import { Suspense, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { authProfileApi } from "@/lib/api";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialToken = searchParams.get("token") || "";

  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    if (!token.trim()) {
      setError("Missing reset token");
      return;
    }

    setLoading(true);
    try {
      const res = await authProfileApi.resetPassword(token.trim(), password);
      setSuccess(res.message || "Password reset successfully.");
      setTimeout(() => router.push("/login"), 2000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reset password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-logo">
            <div className="auth-logo-text" style={{ fontSize: 22, fontWeight: 900, letterSpacing: "0.15em", color: "var(--text-primary)" }}>
              VELYRION
            </div>
            <div className="auth-logo-sub" style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 4 }}>
              Enterprise Safety &amp; Control Plane
            </div>
          </div>

          <h2 className="auth-title">Set new password</h2>
          <p className="auth-subtitle">Choose a strong password (minimum 8 characters).</p>

          {error && <div className="auth-error">{error}</div>}
          {success && (
            <div style={{ padding: "12px 14px", background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: 8, fontSize: 13, color: "var(--accent-green)", marginBottom: 14 }}>
              {success} Redirecting to login...
            </div>
          )}

          <form onSubmit={handleSubmit} className="auth-form">
            {!initialToken && (
              <div className="auth-field">
                <label>Reset Token</label>
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                  required
                />
              </div>
            )}
            <div className="auth-field">
              <label>New Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                required
                autoComplete="new-password"
              />
            </div>
            <div className="auth-field">
              <label>Confirm Password</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat new password"
                required
                autoComplete="new-password"
              />
            </div>
            <button type="submit" className="auth-btn auth-btn-primary" disabled={loading || !!success}>
              {loading ? <span className="auth-spinner" /> : "Update Password"}
            </button>
          </form>

          <div className="auth-footer">
            <Link href="/login" className="auth-link">Return to Sign in</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
