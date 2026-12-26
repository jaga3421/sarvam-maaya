import type { InviteRequest } from "@/contracts/invite";
import type { AccountRequest, SessionRequest, SessionStarted, SignInWays } from "@/contracts/session";
import { ApiError, requestFor } from "../request";
import { signInWithoutName } from "./supabase";

// Apart from ../api.ts, because the scripts of the sign-in page reach strangers, and the addresses in there tell
// what the product does.

/** Nobody is signed in yet. */
const request = requestFor(null);
const start = (body: SessionRequest) => request<SessionStarted>("POST", "/session", body, { staysHere: true });

export const signIn = {
  sendInvite: (body: InviteRequest) => request<void>("POST", "/invite", body),
  /** `ways` is null when our own server makes the session. */
  start: async (body: SessionRequest, ways: SignInWays | null): Promise<SessionStarted> => {
    try {
      return await start(body);
    } catch (error) {
      if (!ways || !(error instanceof ApiError) || error.code !== "NOT_SIGNED_IN") throw error;
    }
    await signInWithoutName(ways);
    return start(body);
  },
  /** After Supabase has taken the password. */
  enter: (body: AccountRequest) => request<SessionStarted>("POST", "/session", body, { staysHere: true }),
};
