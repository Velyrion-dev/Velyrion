import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Providers from "@/components/Providers";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
});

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
    <html lang="en" className={inter.variable}>
      <body style={{ fontFamily: "var(--font-inter), 'Inter', system-ui, -apple-system, sans-serif" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
