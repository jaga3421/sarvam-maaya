import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { type AddressInfo, connect, createServer as createTcpServer } from "node:net";

// `pnpm test:kv` runs the store tests against a real Redis on this machine, if redis-server is installed.
// It starts its own server on a free port, in memory only, and stops it at the end.
// The app talks to Upstash over HTTP, so a small HTTP server here passes each command on.
// It shows that our scripts and commands work on Redis. It does not show that Upstash itself behaves the same.

type Reply = string | number | null | Error | Reply[];

/** Reads one reply in the Redis protocol. Returns null when more bytes are needed. */
function parse(data: Buffer, at = 0): { value: Reply; end: number } | null {
  const lineEnd = data.indexOf("\r\n", at);
  if (lineEnd < 0) return null;
  const line = data.toString("utf8", at + 1, lineEnd);
  const next = lineEnd + 2;
  switch (String.fromCharCode(data[at]!)) {
    case "+":
      return { value: line, end: next };
    case "-":
      return { value: new Error(line), end: next };
    case ":":
      return { value: Number(line), end: next };
    case "$": {
      const size = Number(line);
      if (size < 0) return { value: null, end: next };
      if (data.length < next + size + 2) return null;
      return { value: data.toString("utf8", next, next + size), end: next + size + 2 };
    }
    case "*": {
      const items: Reply[] = [];
      let end = next;
      for (let i = 0; i < Number(line); i++) {
        const item = parse(data, end);
        if (!item) return null;
        items.push(item.value);
        end = item.end;
      }
      return { value: items, end };
    }
    default:
      throw new Error("Unknown reply from Redis");
  }
}

/** Sends one command on its own connection, so parallel requests really race. */
function send(port: number, command: unknown[]): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    let data = Buffer.alloc(0);
    socket.on("error", reject);
    socket.on("data", (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      const reply = parse(data);
      if (!reply) return;
      socket.destroy();
      resolve(reply.value);
    });
    const parts = command.map((part) => Buffer.from(String(part)));
    socket.write(
      Buffer.concat([
        Buffer.from(`*${parts.length}\r\n`),
        ...parts.flatMap((part) => [Buffer.from(`$${part.length}\r\n`), part, Buffer.from("\r\n")]),
      ]),
    );
  });
}

async function freePort(): Promise<number> {
  const server = createTcpServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const redisPort = await freePort();
const token = randomUUID();
const options = ["--port", redisPort, "--bind", "127.0.0.1", "--save", "", "--appendonly", "no"].map(String);
const redis = spawn("redis-server", options, { stdio: "ignore" });
redis.on("error", () => {
  console.error("redis-server is not installed, so the Redis store tests were not run.");
  process.exit(1);
});
process.on("exit", () => redis.kill());
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

for (let i = 0; ; i++) {
  if ((await send(redisPort, ["PING"]).catch(() => null)) === "PONG") break;
  if (i === 50) throw new Error("redis-server did not start");
  await new Promise((resolve) => setTimeout(resolve, 100));
}

const http = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const reply = (status: number, body: unknown) => response.writeHead(status).end(JSON.stringify(body));
  if (request.headers.authorization !== `Bearer ${token}`) return reply(401, { error: "Unauthorized" });
  try {
    const value = await send(redisPort, JSON.parse(Buffer.concat(chunks).toString()) as unknown[]);
    return value instanceof Error ? reply(400, { error: value.message }) : reply(200, { result: value });
  } catch {
    return reply(500, { error: "The test bridge failed" });
  }
});
await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));

const env = { ...process.env, KV_TEST_URL: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, KV_TEST_TOKEN: token };
const tests = spawn("pnpm", ["exec", "vitest", "run", "tests/contract/kv.test.ts"], { stdio: "inherit", env });
tests.on("exit", (code) => process.exit(code ?? 1));
