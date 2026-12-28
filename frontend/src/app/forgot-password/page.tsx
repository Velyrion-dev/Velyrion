"use client";
import { useState } from "react";
import Link from "next/link";
import { authProfileApi } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await authProfileApi.forgotPassword(email.trim());
      setSubmitted(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to request password reset");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-logo">
            <Link href="/" className="auth-logo-text" style={{ textDecoration: "none" }}>
              VELYRION
            </Link>
            <div className="auth-logo-sub">
              Enterprise Safety &amp; Control Plane
            </div>
          </div>

          <h2 className="auth-title">Reset password</h2>
          <p className="auth-subtitle">Enter your work email and we will send a password reset link.</p>

          {error && <div className="auth-error">{error}</div>}

          {submitted ? (
            <div style={{ padding: "16px", background: "rgba(16, 185, 129, 0.08)", border: "1px solid rgba(16, 185, 129, 0.25)", borderRadius: 8, fontSize: 13, color: "var(--text-primary)", lineHeight: 1.5 }}>
              If an account exists for <strong>{email}</strong>, a password reset link has been dispatched. Check your inbox and spam folder.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="auth-form">
              <div className="auth-field">
                <label>Work Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                  autoFocus
                  autoComplete="email"
                />
              </div>
              <button type="submit" className="auth-btn auth-btn-primary" disabled={loading}>
                {loading ? <span className="auth-spinner" /> : "Send Reset Link"}
              </button>
            </form>
          )}

          <div className="auth-footer">
            Remembered your password?{" "}
            <Link href="/login" className="auth-link">Back to Sign in</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
