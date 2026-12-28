import type { Metadata, Viewport } from "next";
import "./globals.css";
import Providers from "@/components/Providers";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090a0f",
};

export const metadata: Metadata = {
  title: "VELYRION — Agent Governance & Audit Intelligence",
  description: "Monitor, log, evaluate, and report on all AI agent activity. The governance layer for autonomous AI agents.",
  keywords: "AI governance, agent monitoring, audit trail, compliance, anomaly detection, HITL",
  openGraph: {
    title: "VELYRION — Agent Governance & Audit Intelligence",
    description: "The real-time control plane and cryptographic audit layer for autonomous AI agents.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body style={{ fontFamily: "'Inter', system-ui, -apple-system, sans-serif" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
