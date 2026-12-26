import { expect, it } from "vitest";
import { config, proxy } from "@/proxy";
import { contentPolicy } from "@/server/policy";
import { NextRequest } from "next/server";

const rule = (policy: string, name: string) => policy.split("; ").find((one) => one.startsWith(`${name} `));

it("a page of the app runs only scripts with the code of this request", () => {
  const ask = () => proxy(new NextRequest("http://localhost:3000/app/home")).headers.get("content-security-policy")!;
  const [one, two] = [ask(), ask()];
  const codeOf = (policy: string) => /'nonce-([A-Za-z0-9+/]{22}==)'/.exec(policy)?.[1];
  expect(codeOf(one)).toBeDefined();
  expect(codeOf(one)).not.toBe(codeOf(two));
  expect(rule(one, "script-src")).not.toMatch(/unsafe/);
  expect(config.matcher).toEqual(["/login", "/app/:path*"]);
});

it("allows the live coach, and no frame around our pages", () => {
  for (const policy of [contentPolicy(), contentPolicy({ nonce: "x" })]) {
    expect(rule(policy, "connect-src")).toBe("connect-src 'self' wss://*.sarvam.ai");
    expect(rule(policy, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(rule(policy, "object-src")).toBe("object-src 'none'");
  }
});
