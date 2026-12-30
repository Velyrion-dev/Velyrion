"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import Link from "next/link";
import ResponsiveGoogleButton from "@/components/ResponsiveGoogleButton";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login, verifyMfaLogin, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, isLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await login(email, password);
      if (res.mfaRequired && res.challengeToken) {
        setMfaChallenge(res.challengeToken);
        setMfaCode("");
        return;
      }
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError("");
    setLoading(true);
    try {
      await verifyMfaLogin(mfaChallenge, mfaCode);
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid MFA code");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
    if (!credentialResponse.credential) {
      setError("Google sign-in failed — no credential received.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(25000) : undefined;
      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ credential: credentialResponse.credential }),
        signal,
      });

      const text = await res.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text);
      } catch {
        setError(`Server error (${res.status}): ${text.substring(0, 100)}`);
        return;
      }

      if (!res.ok) {
        setError(String(data.detail || data.error || data.message || "Sign-in failed. Please try again."));
        return;
      }

      // Session lives in HttpOnly cookies forwarded by /api/auth/google; cache profile only.
      localStorage.removeItem("velyrion_access_token");
      localStorage.removeItem("velyrion_refresh_token");
      if (data.user) localStorage.setItem("velyrion_user", JSON.stringify(data.user));
      window.location.assign("/dashboard");
    } catch (err: unknown) {
      const msg = err instanceof Error && err.name === "TimeoutError"
        ? "Google sign-in timed out — please retry."
        : err instanceof Error ? err.message : String(err);
      setError(`Google sign-in error: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || isAuthenticated) return null;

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

          <h2 className="auth-title">{mfaChallenge ? "Two-Factor Verification" : "Welcome back"}</h2>
          <p className="auth-subtitle">
            {mfaChallenge
              ? "Enter the 6-digit code from your authenticator app or a recovery backup code"
              : "Sign in to your enterprise governance workspace"}
          </p>

          {error && <div className="auth-error">{error}</div>}

          {mfaChallenge ? (
            <form onSubmit={handleMfaSubmit} className="auth-form">
              <div className="auth-field">
                <label>Authenticator or Backup Code</label>
                <input
                  type="text"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456 or ABCD-1234"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                />
              </div>
              <button type="submit" className="auth-btn auth-btn-primary" disabled={loading}>
                {loading ? <span className="auth-spinner" /> : "Verify & Sign in"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginTop: 8, width: "100%" }}
                onClick={() => { setMfaChallenge(null); setMfaCode(""); setError(""); }}
              >
                ← Back to password login
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="auth-form">
                <div className="auth-field">
                  <label>Email</label>
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus autoComplete="email" />
                </div>
                <div className="auth-field">
                  <label>Password</label>
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" required autoComplete="current-password" />
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
                  <Link href="/forgot-password" className="auth-link" style={{ fontSize: 12 }}>Forgot password?</Link>
                </div>
                <button type="submit" className="auth-btn auth-btn-primary" disabled={loading}>
                  {loading ? <span className="auth-spinner" /> : "Sign in"}
                </button>
              </form>

              <div className="auth-divider"><span>or</span></div>

              <ResponsiveGoogleButton
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google sign-in was cancelled or failed.")}
                text="signin_with"
              />

              <div className="auth-footer">
                Don&apos;t have an account?{" "}
                <Link href="/signup" className="auth-link">Create account</Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
