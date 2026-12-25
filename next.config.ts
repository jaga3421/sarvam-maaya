import type { NextConfig } from "next";

const config: NextConfig = {
  // Both stop "next dev" from writing an AGENTS.md into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Work folders can sit inside another checkout, so do not let Next.js guess the root.
  turbopack: { root: __dirname },
  headers: async () => [
    // Phones must pick up a new service worker straight away.
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
};

export default config;
