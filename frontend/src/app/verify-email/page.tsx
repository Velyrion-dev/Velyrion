"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { authProfileApi } from "@/lib/api";

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email address...");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Missing verification token.");
      return;
    }
    authProfileApi.verifyEmail(token)
      .then((res) => {
        setStatus("success");
        setMessage(res.message || "Email verified successfully.");
      })
      .catch((err: unknown) => {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Invalid or expired verification token.");
      });
  }, [token]);

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
            {status === "loading" && <RefreshCw size={32} style={{ color: "var(--accent-blue)" }} />}
            {status === "success" && <CheckCircle2 size={36} style={{ color: "var(--accent-green)" }} />}
            {status === "error" && <AlertTriangle size={36} style={{ color: "var(--accent-red)" }} />}
          </div>
          <h2 className="auth-title">
            {status === "loading" ? "Verifying Email" : status === "success" ? "Email Verified" : "Verification Failed"}
          </h2>
          <p className="auth-subtitle">{message}</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 18 }}>
            <Link href="/dashboard" className="btn btn-primary btn-sm">Go to Console</Link>
            <Link href="/login" className="btn btn-secondary btn-sm">Sign in</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="auth-page" />}>
      <VerifyEmailInner />
    </Suspense>
  );
}
