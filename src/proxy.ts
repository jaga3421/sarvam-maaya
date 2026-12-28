import { type NextRequest, NextResponse } from "next/server";
import { renewSession, supabaseOrigin } from "@/server/auth";
import { isDevelopment } from "@/server/config";
import { contentPolicy } from "@/server/policy";

/**
 * Gives the home page, the sign-in page and each page of the app its policy. Next.js reads the code from the request and puts it on its own scripts.
 * With Supabase it also renews the session.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const renewed = await renewSession(request);
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const policy = contentPolicy({ nonce, isDev: isDevelopment(), signIn: supabaseOrigin() });
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  for (const { name, value, options } of renewed) response.cookies.set(name, value, options);
  // A page with a new session in its headers must not be kept anywhere on the way.
  if (renewed.length > 0) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

// The other pages are made at build time. next.config.ts has their policy.
export const config = { matcher: ["/", "/login", "/app/:path*"] };
