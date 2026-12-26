/** In total, with a second try. */
const LIMIT_MS = 8_000;
/** A read without an answer by then is asked once more. */
const FIRST_TRY_MS = 4_000;
/** They change nothing, so asking twice does no harm. Anything else may have been done although its answer was lost. */
const READS = ["/rest/v1/rpc/load_user_doc", "/auth/v1/.well-known/jwks.json"];

/** The answer with all of its text, so that a connection lost in the middle shows here. */
async function whole(reply: Response): Promise<Response> {
  const body = await reply.arrayBuffer();
  return new Response(body.byteLength ? body : null, { status: reply.status, statusText: reply.statusText, headers: reply.headers });
}

/** Every request to Supabase. Two of its reads are sent once more after a 5xx, a lost connection or no answer. */
export const timedFetch: typeof fetch = async (input, init) => {
  const limit = AbortSignal.timeout(LIMIT_MS);
  const all = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
  const send = (signal: AbortSignal) => fetch(input, { ...init, cache: "no-store", signal });
  if (!READS.includes(new URL(input instanceof Request ? input.url : input).pathname)) return send(all);
  try {
    const reply = await send(AbortSignal.any([all, AbortSignal.timeout(FIRST_TRY_MS)])).then(whole);
    if (reply.status < 500) return reply;
  } catch {
    all.throwIfAborted();
  }
  return send(all);
};
