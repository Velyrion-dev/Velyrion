"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Menu, X } from "lucide-react";

const NAV_ITEMS = [
  { href: "/#simulator", label: "Simulator" },
  { href: "/#problems", label: "Enterprise" },
  { href: "/#architecture", label: "Architecture" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/docs", label: "API Docs" },
  { href: "/status", label: "Status" },
];

export function PublicNavbar() {
  const { isAuthenticated } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav className={`landing-nav ${scrolled ? "scrolled" : ""}`}>
      <div className="landing-nav-inner">
        <Link href="/" className="landing-logo" style={{ textDecoration: "none" }}>
          VELYRION
        </Link>

        <div className="landing-nav-center">
          {NAV_ITEMS.map((item) =>
            item.href.startsWith("/#") ? (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ) : (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            )
          )}
        </div>

        <div className="landing-nav-actions">
          {!isAuthenticated && (
            <Link href="/login" className="btn btn-ghost nav-signin-btn">
              Sign In
            </Link>
          )}
          <Link href="/dashboard" className="btn btn-primary nav-cta-btn">
            {isAuthenticated ? "Open Console →" : "Launch Console →"}
          </Link>
          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div className="landing-mobile-menu">
          {NAV_ITEMS.map((item) =>
            item.href.startsWith("/#") ? (
              <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
                {item.label}
              </a>
            ) : (
              <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
                {item.label}
              </Link>
            )
          )}
          {!isAuthenticated && (
            <Link href="/login" onClick={() => setMenuOpen(false)}>
              Sign In
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}

export function PublicFooter() {
  return (
    <footer className="landing-footer">
      <div className="footer-inner">
        <div className="footer-brand-col">
          <Link href="/" className="landing-logo" style={{ textDecoration: "none", display: "inline-block", marginBottom: 10 }}>
            VELYRION
          </Link>
          <p style={{ color: "var(--text-secondary)", fontSize: 13.5, maxWidth: 280, lineHeight: 1.6, margin: 0 }}>
            The real-time control plane and cryptographic audit layer for enterprise autonomous AI agents.
          </p>
        </div>
        <div className="footer-links">
          <div>
            <h4>Product</h4>
            <a href="/#simulator">Live Simulator</a>
            <a href="/#problems">Enterprise Value</a>
            <a href="/#architecture">Architecture</a>
            <a href="/#pricing">Pricing</a>
          </div>
          <div>
            <h4>Developers</h4>
            <Link href="/docs">API Reference</Link>
            <Link href="/status">System Health</Link>
            <a href="/#integration">SDK Integration</a>
            <Link href="/dashboard">Console</Link>
          </div>
          <div>
            <h4>Trust &amp; Legal</h4>
            <a href="/#reg-eu-ai-act">EU AI Act</a>
            <a href="/#reg-soc2">SOC 2 Type II</a>
            <Link href="/privacy">Privacy &amp; Retention</Link>
            <Link href="/security">Security &amp; SLA</Link>
            <Link href="/terms">Terms of Service</Link>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 Velyrion Inc. All rights reserved.</span>
        <div className="footer-bottom-links">
          <Link href="/privacy">Privacy Policy</Link>
          <span className="footer-sep" aria-hidden="true">·</span>
          <Link href="/security">Security</Link>
          <span className="footer-sep" aria-hidden="true">·</span>
          <Link href="/terms">Terms</Link>
          <span className="footer-sep" aria-hidden="true">·</span>
          <Link href="/status">Status</Link>
        </div>
      </div>
    </footer>
  );
}

export default function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="landing" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <PublicNavbar />
      <div style={{ flex: 1, paddingTop: 72 }}>{children}</div>
      <PublicFooter />
    </div>
  );
}
