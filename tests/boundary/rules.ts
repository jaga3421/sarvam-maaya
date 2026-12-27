import { posix } from "node:path";
import { parseAst } from "vitest/node";

// The import table from the low-level spec, section 2.4.

const UI = ["contracts", "domain", "app", "features", "live", "components"];

const MAY_IMPORT: Record<string, readonly string[]> = {
  domain: ["domain"],
  ports: ["ports", "domain"],
  contracts: ["contracts", "domain"],
  services: ["services", "domain", "ports", "contracts"],
  adapters: ["adapters", "domain", "ports", "contracts"],
  dummy: ["dummy", "domain"],
  server: ["server", "services", "adapters", "ports", "contracts", "domain", "dummy"],
  "proxy.ts": ["server"],
  "app/api": ["app/api", "server", "services", "contracts", "domain"],
  app: UI,
  features: UI,
  live: UI,
  components: UI,
};

const BROWSER_FOLDERS = ["features", "live", "components"];

interface Found {
  /** Every module this file loads. null is an address worked out at run time. */
  imports: (string | null)[];
  /** Every process.env name this file reads. null is any use that hides the name. */
  env: (string | null)[];
  isClient: boolean;
}

type Node = { type: string } & Record<string, unknown>;

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && "type" in value;

/** The text of a plain string or of a template with nothing filled in. */
function plainText(node: unknown): string | null {
  if (!isNode(node)) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral") {
    const parts = node.quasis as { value: { cooked: string } }[];
    if (parts.length === 1) return parts[0]!.value.cooked;
  }
  return null;
}

/** The property name in a.b or a["b"]. */
function memberName(node: Node): string | null {
  return node.computed ? plainText(node.property) : ((node.property as { name?: string }).name ?? null);
}

const GLOBALS = ["globalThis", "global", "window", "self"];

const isName = (node: unknown, names: string[]): boolean =>
  isNode(node) && node.type === "Identifier" && names.includes(node.name as string);

/** The thing inside (a), a!, a as T and a?.b, which TypeScript and optional chaining wrap around it. */
function unwrap(node: unknown): unknown {
  const wrappers = ["ParenthesizedExpression", "TSNonNullExpression", "TSAsExpression", "TSSatisfiesExpression", "ChainExpression"];
  return isNode(node) && wrappers.includes(node.type) ? unwrap(node.expression) : node;
}

/** `process`, or the same thing as globalThis.process. */
function isProcess(value: unknown): boolean {
  const node = unwrap(value);
  if (isName(node, ["process"])) return true;
  return isNode(node) && node.type === "MemberExpression" && memberName(node) === "process" && isName(unwrap(node.object), GLOBALS);
}

function isProcessEnv(value: unknown): boolean {
  const node = unwrap(value);
  return isNode(node) && node.type === "MemberExpression" && isProcess(node.object) && memberName(node) === "env";
}

export function inspect(path: string, source: string): Found {
  const program = parseAst(source, { lang: path.endsWith("x") ? "tsx" : "ts" }) as unknown as Node & { body: Node[] };
  const found: Found = {
    imports: [],
    env: [],
    isClient: program.body.some((node) => node.directive === "use client"),
  };

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isNode(value)) return;
    const node = value;

    // Any use of process as a whole, such as const { env } = process, could read any name.
    if (isProcess(node)) {
      found.env.push(null);
      return;
    }
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportAllDeclaration":
      case "ImportExpression":
      case "TSImportType":
        found.imports.push(plainText(node.source));
        break;
      case "ExportNamedDeclaration":
        if (node.source) found.imports.push(plainText(node.source));
        break;
      case "TSExternalModuleReference":
        found.imports.push(plainText(node.expression));
        break;
      case "CallExpression":
        if (isNode(node.callee) && node.callee.type === "Identifier" && node.callee.name === "require") {
          found.imports.push(plainText((node.arguments as unknown[])[0]));
        }
        break;
      case "MemberExpression":
        if (isProcessEnv(node.object)) {
          found.env.push(memberName(node));
          return;
        }
        if (isProcessEnv(node)) {
          found.env.push(null);
          return;
        }
        if (isProcess(node.object)) {
          // process.pid and the like are fine. A name worked out at run time could be env.
          if (memberName(node) === null) found.env.push(null);
          return;
        }
        // The name after the dot is not a variable.
        visit(node.object);
        if (node.computed) visit(node.property);
        return;
      case "ObjectPattern": {
        // const { process: other } = globalThis
        const taken = (node.properties as Node[]).some((one) => one.type === "Property" && isName(one.key, ["process"]));
        if (taken) {
          found.env.push(null);
          return;
        }
        break;
      }
      case "Property":
        if (node.computed) visit(node.key);
        visit(node.value);
        return;
      case "UnaryExpression":
        // typeof process reads nothing.
        if (node.operator === "typeof" && isProcess(node.argument)) return;
        break;
    }
    Object.values(node).forEach(visit);
  };
  visit(program.body);
  if (found.imports.some((specifier) => specifier === "process" || specifier === "node:process")) found.env.push(null);
  return found;
}

/** The folder in the table that a path under src/ belongs to, or null for a folder the table does not know. */
function folderOf(path: string): string | null {
  if (path === "app/api" || path.startsWith("app/api/")) return "app/api";
  const top = path.split("/")[0]!;
  return top in MAY_IMPORT ? top : null;
}

/** The path under src/ that an import points at, "outside" for the rest of the repo, or null for a package. */
function target(path: string, specifier: string): string | null {
  let resolved: string;
  if (specifier.startsWith("@/")) resolved = posix.normalize(specifier.slice(2));
  else if (/^\.{1,2}(\/|$)/.test(specifier)) resolved = posix.join(posix.dirname(path), specifier);
  else if (specifier.startsWith("/")) return "outside";
  else return null;
  return resolved.startsWith("..") ? "outside" : resolved;
}

/** Checks one file. The path is relative to src/. Returns one line for each broken rule. */
export function checkFile(path: string, source: string): string[] {
  const folder = folderOf(path);
  if (!folder) return [`src/${path}: this folder is not in the import table`];
  const { imports, env, isClient } = inspect(path, source);
  const broken: string[] = [];
  const report = (problem: string) => broken.push(`src/${path}: ${problem}`);

  for (const specifier of imports) {
    if (specifier === null) {
      report("an import address must be plain text, so that it can be checked");
      continue;
    }
    const to = target(path, specifier);
    if (to === null) {
      if (folder === "domain" && !(path === "domain/time.ts" && specifier === "temporal-polyfill")) {
        report(`domain must not import the package "${specifier}"`);
      }
      continue;
    }
    const toFolder = to === "outside" ? null : folderOf(to);
    if (toFolder && MAY_IMPORT[folder]!.includes(toFolder)) continue;
    const isServerSession = /^server\/session(\.ts)?$/.test(to);
    if (isServerSession && UI.includes(folder) && !isClient) continue;
    // Only the outermost layout, for the address of the site.
    if (path === "app/layout.tsx" && /^server\/config(\.ts)?$/.test(to) && !isClient) continue;
    report(`${folder} must not import "${specifier}"`);
  }

  for (const name of env) {
    if (path === "server/config.ts") break;
    if (name?.startsWith("NEXT_PUBLIC_")) continue;
    const what = name ? `process.env.${name}` : "process.env without a plain name";
    report(BROWSER_FOLDERS.includes(folder) ? `browser code must not read ${what}` : `only server/config.ts may read ${what}`);
  }
  return broken;
}
