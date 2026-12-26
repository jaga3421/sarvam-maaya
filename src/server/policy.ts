/**
 * What a page of ours may load and do. `nonce` is a code for one request, which our own scripts carry: a script that
 * somebody managed to put into a page does not have it. A page made at build time cannot have one.
 * `signIn` is the address of our Supabase project, where the browser signs in.
 */
export function contentPolicy({ nonce, isDev = false, signIn = null }: { nonce?: string; isDev?: boolean; signIn?: string | null } = {}): string {
  const scripts = nonce ? `'nonce-${nonce}' 'strict-dynamic'` : "'unsafe-inline'";
  return [
    "default-src 'self'",
    // blob: is for the voice SDK, which makes its microphone filter itself.
    `script-src 'self' ${scripts} blob:${isDev ? " 'unsafe-eval' https://va.vercel-scripts.com" : ""}`,
    "worker-src 'self' blob:",
    // React writes styles such as a delay into the page.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    // The live coach. The statistics of the site go through our own address.
    `connect-src 'self' wss://*.sarvam.ai${signIn ? ` ${signIn}` : ""}${isDev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // For browsers that do not know frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  // The address of a page can name a call.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The camera comes with a later part, which must then allow it here.
  { key: "Permissions-Policy", value: "microphone=(self), screen-wake-lock=(self), camera=(), geolocation=(), payment=(), usb=()" },
];
