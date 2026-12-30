import type { NextConfig } from "next";
import path from "path";

const branch = (process.env.VERCEL_GIT_COMMIT_REF || "").toLowerCase();
const inferredEnv =
  process.env.NEXT_PUBLIC_APP_ENV ||
  (branch === "uat" ? "uat" : branch === "dev" ? "dev" : process.env.NODE_ENV === "production" ? "prod" : "dev");

// Automatically select branch-specific API URL if explicitly provided, else NEXT_PUBLIC_API_URL
const resolvedApiUrl =
  (inferredEnv === "uat" && process.env.NEXT_PUBLIC_API_URL_UAT) ||
  (inferredEnv === "dev" && process.env.NEXT_PUBLIC_API_URL_DEV) ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://velyrion.onrender.com";

const resolvedHideDemo =
  process.env.NEXT_PUBLIC_HIDE_DEMO ?? (inferredEnv === "dev" ? "false" : "true");

const nextConfig: NextConfig = {
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_ENV: inferredEnv,
    NEXT_PUBLIC_API_URL: resolvedApiUrl,
    NEXT_PUBLIC_HIDE_DEMO: resolvedHideDemo,
  },
  async rewrites() {
    return [
      {
        source: "/backend-api/:path*",
        destination: `${resolvedApiUrl.replace(/\/$/, "")}/:path*`,
      },
    ];
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
