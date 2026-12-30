"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useAuth } from "@/lib/auth";
import ResponsiveGoogleButton from "@/components/ResponsiveGoogleButton";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const loginSchema = z.object({
  email: z.string().email("Enter a valid work email"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login, verifyMfaLogin, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, isLoading, router]);

  const onSubmit = async (values: LoginValues) => {
    setError("");
    setLoading(true);
    try {
      const res = await login(values.email, values.password);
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
      const signal =
        typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
          ? AbortSignal.timeout(25000)
          : undefined;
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
      localStorage.removeItem("velyrion_access_token");
      localStorage.removeItem("velyrion_refresh_token");
      if (data.user) localStorage.setItem("velyrion_user", JSON.stringify(data.user));
      window.location.assign("/dashboard");
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === "TimeoutError"
          ? "Google sign-in timed out — please retry."
          : err instanceof Error
          ? err.message
          : String(err);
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
            <Link href="/" className="auth-logo-text no-underline">
              VELYRION
            </Link>
            <div className="auth-logo-sub">Enterprise Safety &amp; Control Plane</div>
          </div>

          <h2 className="auth-title">{mfaChallenge ? "Two-Factor Verification" : "Welcome back"}</h2>
          <p className="auth-subtitle">
            {mfaChallenge
              ? "Enter the 6-digit code from your authenticator app or a recovery backup code"
              : "Sign in to your enterprise governance workspace"}
          </p>

          {error && <div className="auth-error">{error}</div>}

          {mfaChallenge ? (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div>
                <Label htmlFor="mfa-code">Authenticator or Backup Code</Label>
                <Input
                  id="mfa-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456 or ABCD-1234"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                />
              </div>
              <Button type="submit" className="w-full h-10" disabled={loading}>
                {loading ? <span className="auth-spinner" /> : "Verify & Sign in"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  setMfaChallenge(null);
                  setMfaCode("");
                  setError("");
                }}
              >
                ← Back to password login
              </Button>
            </form>
          ) : (
            <>
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
                <div>
                  <Label htmlFor="login-email">Email</Label>
                  <Input
                    id="login-email"
                    type="email"
                    placeholder="you@company.com"
                    autoFocus
                    autoComplete="email"
                    {...register("email")}
                  />
                  {errors.email && (
                    <p className="mt-1 text-[11px] text-red-400">{errors.email.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    type="password"
                    placeholder="••••••••"
                    autoComplete="current-password"
                    {...register("password")}
                  />
                  {errors.password && (
                    <p className="mt-1 text-[11px] text-red-400">{errors.password.message}</p>
                  )}
                </div>
                <div className="flex justify-end">
                  <Link href="/forgot-password" className="auth-link text-xs">
                    Forgot password?
                  </Link>
                </div>
                <Button type="submit" className="w-full h-10" disabled={loading}>
                  {loading ? <span className="auth-spinner" /> : "Sign in"}
                </Button>
              </form>

              <div className="auth-divider">
                <span>or</span>
              </div>

              <ResponsiveGoogleButton
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google sign-in was cancelled or failed.")}
                text="signin_with"
              />

              <div className="auth-footer">
                Don&apos;t have an account?{" "}
                <Link href="/signup" className="auth-link">
                  Create account
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
