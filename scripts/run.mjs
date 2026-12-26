// Runs `main` of a TypeScript file in this folder, for `pnpm sarvam:check`, `sarvam:notes`, `sarvam:llm` and `voice:calls`.
// They make real requests that cost something, so nothing else runs them. `pnpm ready` is the exception: it only looks at names. Vite reads the TypeScript, as in the tests.
import { createViteServer } from "vitest/node";

const vite = await createViteServer({ configFile: "vitest.config.mts", logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null } });
try {
  const { main } = await vite.ssrLoadModule(process.argv[2]);
  process.exitCode = await main(process.env, undefined, process.argv.slice(3));
} finally {
  await vite.close();
}
