import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    // Anchored to this folder, so other checkouts under .claude are never picked up.
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", ".claude/**", "tests/e2e/**"],
    setupFiles: ["tests/setup/no-network.ts"],
    unstubGlobals: true,
    unstubEnvs: true,
    restoreMocks: true,
  },
});
