"use client";
import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { refreshSessionTokens } from "./api";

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
  created_at: string;
  org: OrgData | null;
  preferences?: Record<string, unknown>;
}

interface AuthContextType {
  user: UserData | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  suspendedNotice: string | null;
  clearSuspension: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  googleLogin: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";

async function authFetch(path: string, options: RequestInit = {}) {
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000); // 30s timeout
      const res = await fetch(`${API_BASE}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
        },
      });
      clearTimeout(timeoutId);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Request failed");
      return data;
    } catch (err: unknown) {
      if (attempt === maxRetries) throw err;
      // Wait before retry (1s, 2s)
      await new Promise(r => setTimeout(r, attempt * 1000));
    }
  }
}

class AuthHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function authFetchWithToken(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem("velyrion_access_token");
  if (!token) throw new AuthHttpError(401, "Not authenticated");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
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

  const saveTokens = (accessToken: string, refreshToken: string, userData: UserData) => {
    localStorage.setItem("velyrion_access_token", accessToken);
    localStorage.setItem("velyrion_refresh_token", refreshToken);
    localStorage.setItem("velyrion_user", JSON.stringify(userData));
    setUser(userData);
  };

  const clearTokens = () => {
    localStorage.removeItem("velyrion_access_token");
    localStorage.removeItem("velyrion_refresh_token");
    localStorage.removeItem("velyrion_user");
    setUser(null);
  };

  const tryRefresh = useCallback(async (): Promise<"refreshed" | "invalid" | "transient_error"> => {
    const result = await refreshSessionTokens();
    if (result.status === "refreshed") {
      if (result.user) {
        setUser(result.user as UserData);
      } else {
        const cachedUser = localStorage.getItem("velyrion_user");
        if (cachedUser) {
          try { setUser(JSON.parse(cachedUser)); } catch { /* ignore */ }
        }
      }
      return "refreshed";
    }
    if (result.status === "invalid") {
      clearTokens();
      return "invalid";
    }
    // Keep cached session on transient 5xx/timeout/network blips
    return "transient_error";
  }, []);

  // Check auth on mount
  useEffect(() => {
    const init = async () => {
      const token = localStorage.getItem("velyrion_access_token");
      const cachedUser = localStorage.getItem("velyrion_user");

      if (!token) {
        setIsLoading(false);
        return;
      }

      // Try cached user first for instant UI
      if (cachedUser) {
        try { setUser(JSON.parse(cachedUser)); } catch { /* ignore */ }
      }

      // Verify token with server
      try {
        const me = await authFetchWithToken("/api/auth/me");
        setUser(me);
        localStorage.setItem("velyrion_user", JSON.stringify(me));
      } catch (err) {
        // Only refresh & potentially clear tokens when the server actually rejected our JWT with 401
        if (err instanceof AuthHttpError && err.status === 401) {
          await tryRefresh();
        } else if (
          err instanceof AuthHttpError &&
          err.status === 403 &&
          (err.message.startsWith("Account suspended") || err.message.startsWith("Organization suspended"))
        ) {
          setSuspendedNotice(err.message);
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

  // Auto-refresh token before expiry (every 12 min)
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      tryRefresh();
    }, 12 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user, tryRefresh]);

  const login = async (email: string, password: string) => {
    const data = await authFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    saveTokens(data.access_token, data.refresh_token, data.user);
  };

  const signup = async (name: string, email: string, password: string) => {
    const data = await authFetch("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    saveTokens(data.access_token, data.refresh_token, data.user);
  };

  const googleLogin = async (credential: string) => {
    const data = await authFetch("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
    saveTokens(data.access_token, data.refresh_token, data.user);
  };

  const logout = async () => {
    const refreshToken = localStorage.getItem("velyrion_refresh_token");
    if (refreshToken) {
      try {
        await authFetch("/api/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      } catch { /* ignore logout errors */ }
    }
    clearTokens();
    setSuspendedNotice(null);
  };

  const refreshUser = async () => {
    try {
      const me = await authFetchWithToken("/api/auth/me");
      setUser(me);
      localStorage.setItem("velyrion_user", JSON.stringify(me));
    } catch { /* ignore */ }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, isAuthenticated: !!user, suspendedNotice, clearSuspension, login, signup, googleLogin, logout, refreshUser }}>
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
  if (typeof window === "undefined") return null;
  return localStorage.getItem("velyrion_access_token");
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
