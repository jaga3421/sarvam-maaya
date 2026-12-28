import { describe, expect, it } from "vitest";
import { read, repoFiles } from "./files";
import { checkFile } from "./rules";

it("every file in src/ follows the import table", () => {
  const files = repoFiles().filter((path) => /^src\/.*\.(?:[cm]?[jt]s|[jt]sx)$/.test(path));
  expect(files).toContain("src/app/layout.tsx");
  expect(files.flatMap((path) => checkFile(path.slice("src/".length), read(path)))).toEqual([]);
});

describe("the check itself", () => {
  it.each([
    ["domain/plan.ts", `import { z } from "zod";`],
    ["domain/plan.ts", `import { Temporal } from "temporal-polyfill";`],
    ["domain/plan.ts", `import type { Store } from "@/ports/store";`],
    ["domain/plan.ts", `import { randomUUID } from "node:crypto";`],
    ["ports/store.ts", `export * from "../contracts/profile";`],
    ["contracts/profile.ts", `type A = import("@/services/a").A;`],
    ["services/a.ts", `const a = await import("@/adapters/memory/store");`],
    ["services/a.ts", "const a = await import(`../adapters/memory/store`);"],
    ["services/a.ts", `const a = require("../adapters/memory/store");`],
    ["services/a.ts", `const a = await import(name);`],
    ["adapters/kv/store.ts", `export { getConfig } from "@/server/config";`],
    ["dummy/people.ts", `import "@/contracts/profile";`],
    ["server/container.ts", `import { Card } from "@/components/Card";`],
    ["app/api/v1/me/route.ts", `import { store } from "@/adapters/memory/store";`],
    ["app/(app)/app/home/page.tsx", `import { getConfig } from "@/server/config";`],
    ["app/(app)/app/home/page.tsx", `import { GET } from "../../../api/v1/me/route";`],
    ["features/home/Home.tsx", `"use client"; import { getActor } from "@/server/session";`],
    ["app/page.tsx", `import { siteAddress } from "@/server/config";`],
    ["live/run.ts", `import data from "../../tests/fixtures/a.json";`],
    ["helpers/a.ts", ``],
  ])("refuses in %s: %s", (path, source) => {
    expect(checkFile(path, source)).toHaveLength(1);
  });

  it.each([
    ["domain/time.ts", `import { Temporal } from "temporal-polyfill"; import { LIMITS } from "./limits";`],
    ["contracts/profile.ts", `import { z } from "zod"; import type { Id } from "@/domain/types";`],
    ["server/container.ts", `import { store } from "@/adapters/memory/store"; import { people } from "@/dummy/people";`],
    ["app/api/v1/me/route.ts", `import { route } from "@/server/http"; import { me } from "@/contracts/me";`],
    ["app/layout.tsx", `import { siteAddress } from "@/server/config";`],
    ["app/(app)/app/home/page.tsx", `import { getActor } from "@/server/session"; import s from "./home.module.css";`],
    ["features/home/Home.tsx", `"use client"; import { Card } from "@/components/Card"; import { run } from "@/live/run";`],
    ["features/home/Home.tsx", `// import { getConfig } from "@/server/config";\nexport const A = () => <p>don't import "@/server/config"</p>;`],
  ])("allows in %s: %s", (path, source) => {
    expect(checkFile(path, source)).toEqual([]);
  });

  it.each([
    ["features/a.ts", `process.env.SARVAM_API_KEY`],
    ["live/a.ts", `process.env["SESSION_SECRET"]`],
    ["components/a.tsx", `const { STORE } = process.env;`],
    ["components/a.tsx", `process.env[name]`],
    ["adapters/sarvam/a.ts", `process.env.SARVAM_API_KEY`],
    ["features/a.ts", `import { env } from "node:process";`],
    ["features/a.ts", `import runtime from "process";`],
    ["features/a.ts", `globalThis.process.env.SESSION_SECRET`],
    ["features/a.ts", `globalThis["process"]?.env!.SESSION_SECRET`],
    ["features/a.ts", `(window as any).process.env.SESSION_SECRET`],
    ["features/a.ts", `const { env } = process;`],
    ["features/a.ts", `const { process: runtime } = globalThis;`],
    ["features/a.ts", `const { env } = globalThis.process;`],
    ["features/a.ts", `const runtime = process;`],
    ["features/a.ts", `process[name].SESSION_SECRET`],
  ])("refuses in %s: %s", (path, source) => {
    expect(checkFile(path, source)).toHaveLength(1);
  });

  it.each([
    ["features/a.ts", `process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY`],
    ["features/a.ts", `globalThis.process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY`],
    ["features/a.ts", `typeof process === "undefined"; queue.process(job); const a = { process: 1 };`],
    ["server/config.ts", `readConfig(process.env)`],
  ])("allows in %s: %s", (path, source) => {
    expect(checkFile(path, source)).toEqual([]);
  });
});
