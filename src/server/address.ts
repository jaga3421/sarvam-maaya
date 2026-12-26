import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { getConfig } from "./config";

/** The first half of an IPv6 address. One home or phone has all of the second half to itself. */
function networkOf(address: string): string {
  const plain = address.split("%")[0]!.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(plain)?.[1];
  if (mapped) return mapped;
  if (isIP(plain) !== 6) return address;
  // new URL gives the one short spelling, so two spellings of one address count together.
  const [head = "", tail] = new URL(`http://[${plain}]`).hostname.slice(1, -1).split("::");
  const before = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const all = tail === undefined ? before : [...before, ...Array<string>(8 - before.length - after.length).fill("0"), ...after];
  return `${all.slice(0, 4).join(":")}::/64`;
}

/** A mark for the visitor's address, for counting only. It is keyed, because a plain hash is easy to turn back. */
export function addressMark(request: Request): string {
  // Vercel sets these headers itself, so a visitor cannot choose them there.
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return createHmac("sha256", getConfig().sessionSecret).update(`address:${networkOf(address)}`).digest("base64url");
}
