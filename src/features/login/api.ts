import type { InviteRequest } from "@/contracts/invite";
import type { SessionRequest, SessionStarted } from "@/contracts/session";
import { request } from "../request";

// Apart from ../api.ts, because the scripts of the sign-in page reach strangers, and the addresses in there tell
// what the product does.

export const signIn = {
  sendInvite: (body: InviteRequest) => request<void>("POST", "/invite", body),
  start: (body: SessionRequest) => request<SessionStarted>("POST", "/session", body),
};
