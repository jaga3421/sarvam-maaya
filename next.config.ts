import type { NextConfig } from "next";
import { contentPolicy, HEADERS } from "./src/server/policy";

const config: NextConfig = {
  // Both stop "next dev" from writing an AGENTS.md into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  // Work folders can sit inside another checkout, so do not let Next.js guess the root.
  turbopack: { root: __dirname },
  headers: async () => [
    { source: "/:path*", headers: HEADERS },
    // The home page, the sign-in page and the pages of the app get theirs from src/proxy.ts.
    {
      source: "/((?!app/|login$).+)",
      headers: [{ key: "Content-Security-Policy", value: contentPolicy({ isDev: process.env.NODE_ENV === "development" }) }],
    },
    // Phones must pick up a new service worker straight away.
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
};

export default config;
