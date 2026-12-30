"use client";
import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { getCsrfToken, refreshSessionTokens } from "./api";

interface OrgData {
  org_id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;  // OrgRole: SUPER_ADMIN, ADMIN, OPERATOR, VIEWER
}

interface UserData {
  user_id: string;
  email: string;
  name: string;
  avatar_url: string;
  role: string;
  email_verified: boolean;
  mfa_enabled?: boolean;
  created_at: string;
  org: OrgData | null;
  preferences?: Record<string, unknown>;
}

interface LoginResult {
  mfaRequired: boolean;
  challengeToken?: string;
}

interface AuthContextType {
  user: UserData | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  suspendedNotice: string | null;
  clearSuspension: () => void;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyMfaLogin: (challengeToken: string, code: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  googleLogin: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const API_BASE =
  typeof window !== "undefined"
    ? "/backend-api"
    : process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";

class AuthHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function authFetch(path: string, options: RequestInit = {}) {
  const method = (options.method || "GET").toUpperCase();
  const maxRetries = 2;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(options.headers as Record<string, string> || {}),
      };
      if (method !== "GET") {
        const csrf = getCsrfToken();
        if (csrf) headers["X-CSRF-Token"] = csrf;
      }
      const res = await fetch(`${API_BASE}${path}`, {
        ...options,
        credentials: "include",
        signal: controller.signal,
        headers,
      });
      const data = await res.json().catch(() => ({ detail: res.statusText }));
      if (!res.ok) throw new AuthHttpError(res.status, data.detail || "Request failed");
      return data;
    } catch (err: unknown) {
      if (err instanceof AuthHttpError && err.status >= 400 && err.status < 500) {
        throw err;
      }
      if (attempt === maxRetries) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1000));
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

async function authFetchWithCookie(path: string) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: "include",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
    });
    const data = await res.json().catch(() => ({ detail: res.statusText }));
    if (!res.ok) throw new AuthHttpError(res.status, data.detail || "Request failed");
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [suspendedNotice, setSuspendedNotice] = useState<string | null>(null);

  const clearSuspension = useCallback(() => setSuspendedNotice(null), []);

  const saveUserCache = (userData: UserData) => {
    // Store ONLY non-sensitive display metadata; JWTs live strictly in HttpOnly cookies.
    localStorage.removeItem("velyrion_access_token");
    localStorage.removeItem("velyrion_refresh_token");
    localStorage.setItem("velyrion_user", JSON.stringify(userData));
    setUser(userData);
  };

  const clearSession = () => {
    localStorage.removeItem("velyrion_access_token");
    localStorage.removeItem("velyrion_refresh_token");
    localStorage.removeItem("velyrion_user");
    setUser(null);
  };

  const tryRefresh = useCallback(async (): Promise<"refreshed" | "invalid" | "transient_error"> => {
    const result = await refreshSessionTokens();
    if (result.status === "refreshed") {
      if (result.user) {
        saveUserCache(result.user as UserData);
      } else {
        const cachedUser = localStorage.getItem("velyrion_user");
        if (cachedUser) {
          try { setUser(JSON.parse(cachedUser)); } catch { /* ignore */ }
        }
      }
      return "refreshed";
    }
    if (result.status === "invalid") {
      clearSession();
      return "invalid";
    }
    return "transient_error";
  }, []);

  // Verify HttpOnly cookie session on mount
  useEffect(() => {
    const init = async () => {
      // Purge any legacy localStorage JWT tokens immediately
      localStorage.removeItem("velyrion_access_token");
      localStorage.removeItem("velyrion_refresh_token");

      const cachedUser = localStorage.getItem("velyrion_user");
      if (cachedUser) {
        try { setUser(JSON.parse(cachedUser)); } catch { /* ignore */ }
      }

      try {
        const me = await authFetchWithCookie("/api/auth/me");
        saveUserCache(me);
      } catch (err) {
        if (err instanceof AuthHttpError && err.status === 401) {
          await tryRefresh();
        } else if (
          err instanceof AuthHttpError &&
          err.status === 403 &&
          (err.message.startsWith("Account suspended") || err.message.startsWith("Organization suspended"))
        ) {
          setSuspendedNotice(err.message);
        } else if (!cachedUser) {
          clearSession();
        }
      }

      setIsLoading(false);
    };
    init();
  }, [tryRefresh]);

  // Listen for mid-session 403 suspension events from any API call
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail) setSuspendedNotice(detail);
    };
    window.addEventListener("velyrion:suspended", handler);
    return () => window.removeEventListener("velyrion:suspended", handler);
  }, []);

  // Proactively rotate HttpOnly cookies every 12 minutes
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      tryRefresh();
    }, 12 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user, tryRefresh]);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    const data = await authFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (data.mfa_required && data.mfa_challenge_token) {
      return { mfaRequired: true, challengeToken: data.mfa_challenge_token };
    }
    saveUserCache(data.user);
    return { mfaRequired: false };
  };

  const verifyMfaLogin = async (challengeToken: string, code: string) => {
    const data = await authFetch("/api/auth/mfa/verify", {
      method: "POST",
      body: JSON.stringify({ challenge_token: challengeToken, code }),
    });
    saveUserCache(data.user);
  };

  const signup = async (name: string, email: string, password: string) => {
    const data = await authFetch("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    saveUserCache(data.user);
  };

  const googleLogin = async (credential: string) => {
    const data = await authFetch("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
    saveUserCache(data.user);
  };

  const logout = async () => {
    try {
      await authFetch("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } catch { /* ignore logout errors */ }
    clearSession();
    setSuspendedNotice(null);
  };

  const refreshUser = async () => {
    try {
      const me = await authFetchWithCookie("/api/auth/me");
      saveUserCache(me);
    } catch { /* ignore */ }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, isAuthenticated: !!user, suspendedNotice, clearSuspension, login, verifyMfaLogin, signup, googleLogin, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export function getAccessToken(): string | null {
  return null;
}

/** RBAC permission helpers */
export function usePermissions() {
  const { user } = useAuth();
  const orgRole = user?.org?.role;
  const platformRole = user?.role || "VIEWER";
  const effectiveRole = orgRole === "SUPER_ADMIN" ? "ADMIN" : (orgRole || platformRole);

  return {
    isPlatformAdmin: platformRole === "ADMIN",
    isAdmin: effectiveRole === "ADMIN",
    isOperator: effectiveRole === "OPERATOR",
    isViewer: effectiveRole === "VIEWER",
    canKillAgents: effectiveRole === "ADMIN",
    canManagePolicies: effectiveRole === "ADMIN",
    canConfigurePolicies: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    canManageWebhooks: effectiveRole === "ADMIN",
    canManageAgents: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    canResolveIncidents: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    canApprove: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    canRegisterAgents: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    canExportReports: effectiveRole === "ADMIN" || effectiveRole === "OPERATOR",
    role: effectiveRole,
    orgRole: orgRole || effectiveRole,
  };
}
