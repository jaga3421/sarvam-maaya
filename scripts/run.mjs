// Runs `main` of a TypeScript file in this folder, for `pnpm sarvam:check`, `sarvam:notes` and `sarvam:llm`. They make real
// requests that cost a little, so nothing else runs them. Vite reads the TypeScript, as in the tests.
import { createViteServer } from "vitest/node";

const vite = await createViteServer({ configFile: "vitest.config.mts", logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null } });
try {
  const { main } = await vite.ssrLoadModule(process.argv[2]);
  process.exitCode = await main(process.env);
} finally {
  await vite.close();
}
