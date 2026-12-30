import { NextRequest, NextResponse } from "next/server";

// Max 60s execution (Vercel Hobby plan max)
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const BACKEND = process.env.NEXT_PUBLIC_API_URL || "https://velyrion.onrender.com";
  
  try {
    const json = await req.json();
    
    const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(25000)
      : undefined;

    const res = await fetch(`${BACKEND}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json),
      signal,
    });

    const text = await res.text();
    
    try {
      const data = JSON.parse(text);
      const out = NextResponse.json(data, { status: res.status });
      // Forward backend HttpOnly session & CSRF cookies as first-party cookies on this origin
      const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      for (const c of setCookies) {
        out.headers.append("set-cookie", c);
      }
      return out;
    } catch {
      if (res.status === 429) {
        const renderRouting = res.headers.get("x-render-routing") || "";
        const hint = renderRouting.includes("hibernate")
          ? "Backend is waking from sleep and temporarily rate-limited by host (HTTP 429). Please wait ~60 seconds and try again."
          : "Too many sign-in attempts right now (HTTP 429). Please wait a minute and try again.";
        return NextResponse.json({ detail: hint }, { status: 429 });
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        return NextResponse.json(
          { detail: `Authentication backend is waking up (HTTP ${res.status}). Please retry in 30 seconds.` },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { detail: `Backend returned non-JSON (${res.status})` },
        { status: 502 }
      );
    }
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      return NextResponse.json({ detail: "Authentication service timed out — please retry." }, { status: 504 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ detail: `Proxy error: ${msg}` }, { status: 502 });
  }
}
