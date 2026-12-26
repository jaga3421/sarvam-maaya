import { type NextRequest, NextResponse } from "next/server";
import { isDevelopment } from "@/server/config";
import { contentPolicy } from "@/server/policy";

/** Gives each page of the app its policy. Next.js reads the code from the request and puts it on its own scripts. */
export function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const policy = contentPolicy({ nonce, isDev: isDevelopment() });
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

// The other pages are made at build time. next.config.ts has their policy.
export const config = { matcher: ["/login", "/app/:path*"] };
