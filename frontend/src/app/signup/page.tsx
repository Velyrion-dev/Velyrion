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
import { cn } from "@/lib/utils";

const signupSchema = z
  .object({
    name: z.string().min(2, "Enter your full name"),
    email: z.string().email("Enter a valid work email"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
    agreed: z.boolean().refine((v) => v, "Please agree to the Terms of Service"),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type SignupValues = z.infer<typeof signupSchema>;

function getPasswordStrength(pw: string): { level: number; label: string; barClass: string; textClass: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { level: 1, label: "Weak", barClass: "bg-red-500", textClass: "text-red-400" };
  if (score <= 2) return { level: 2, label: "Fair", barClass: "bg-amber-500", textClass: "text-amber-400" };
  if (score <= 3) return { level: 3, label: "Good", barClass: "bg-yellow-500", textClass: "text-yellow-400" };
  if (score <= 4) return { level: 4, label: "Strong", barClass: "bg-emerald-500", textClass: "text-emerald-400" };
  return { level: 5, label: "Very Strong", barClass: "bg-cyan-500", textClass: "text-cyan-400" };
}

export default function SignupPage() {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { signup, googleLogin, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "", agreed: false },
  });

  const passwordVal = watch("password") || "";
  const strength = getPasswordStrength(passwordVal);

  useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, isLoading, router]);

  const onSubmit = async (values: SignupValues) => {
    setError("");
    setLoading(true);
    try {
      await signup(values.name, values.email, values.password);
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Signup failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
    if (!credentialResponse.credential) {
      setError("Google sign-up failed — no credential received.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      await googleLogin(credentialResponse.credential);
      router.push("/dashboard");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Google sign-up failed";
      setError(`Google Auth Error: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || isAuthenticated) return null;

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-card auth-card-compact">
          <div className="auth-logo auth-logo-compact">
            <Link href="/" className="auth-logo-text no-underline">
              VELYRION
            </Link>
            <div className="auth-logo-sub">Enterprise Safety &amp; Control Plane</div>
          </div>

          <h2 className="auth-title">Create your account</h2>
          <p className="auth-subtitle">Deploy runtime guardrails and compliance for your AI fleet</p>

          {error && <div className="auth-error">{error}</div>}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
            <div>
              <Label htmlFor="signup-name">Full Name</Label>
              <Input id="signup-name" placeholder="Jane Doe" autoFocus autoComplete="name" {...register("name")} />
              {errors.name && <p className="mt-1 text-[11px] text-red-400">{errors.name.message}</p>}
            </div>

            <div>
              <Label htmlFor="signup-email">Work Email</Label>
              <Input
                id="signup-email"
                type="email"
                placeholder="you@company.com"
                autoComplete="email"
                {...register("email")}
              />
              {errors.email && <p className="mt-1 text-[11px] text-red-400">{errors.email.message}</p>}
            </div>

            <div>
              <Label htmlFor="signup-password">Password</Label>
              <Input
                id="signup-password"
                type="password"
                placeholder="At least 8 characters"
                autoComplete="new-password"
                {...register("password")}
              />
              {passwordVal ? (
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex flex-1 gap-1">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className={cn(
                          "h-1 flex-1 rounded-full transition-colors",
                          i <= strength.level ? strength.barClass : "bg-[var(--border-active)]"
                        )}
                      />
                    ))}
                  </div>
                  <span className={cn("text-[11px] font-semibold", strength.textClass)}>
                    {strength.label}
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Use 8+ chars with uppercase, number, and symbol for strongest security.
                </p>
              )}
              {errors.password && <p className="mt-1 text-[11px] text-red-400">{errors.password.message}</p>}
            </div>

            <div>
              <Label htmlFor="signup-confirm">Confirm Password</Label>
              <Input
                id="signup-confirm"
                type="password"
                placeholder="Re-enter password"
                autoComplete="new-password"
                {...register("confirmPassword")}
              />
              {errors.confirmPassword && (
                <p className="mt-1 text-[11px] text-red-400">{errors.confirmPassword.message}</p>
              )}
            </div>

            <div>
              <label className="auth-checkbox">
                <input type="checkbox" {...register("agreed")} />
                <span>
                  I agree to the{" "}
                  <Link href="/terms" className="auth-link">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="auth-link">
                    Privacy Policy
                  </Link>
                </span>
              </label>
              {errors.agreed && <p className="mt-1 text-[11px] text-red-400">{errors.agreed.message}</p>}
            </div>

            <Button type="submit" className="w-full h-10" disabled={loading}>
              {loading ? <span className="auth-spinner" /> : "Create Account"}
            </Button>
          </form>

          <div className="auth-divider">
            <span>or</span>
          </div>

          <ResponsiveGoogleButton
            onSuccess={handleGoogleSuccess}
            onError={() => setError("Google sign-up was cancelled or failed.")}
            text="signup_with"
          />

          <div className="auth-footer">
            Already have an account?{" "}
            <Link href="/login" className="auth-link">
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
