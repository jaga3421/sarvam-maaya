import type { CallCard, CallCreated, CreateCall, HomeView, LiveView, WorkoutView } from "@/contracts/calls";
import type { ConsentRequest, ConsentSaved, ProfileInput, ProfileSaved, ProfileView } from "@/contracts/profile";
import type {
  DecisionSaved, LogRequest, LogSaved, PainRequest, PainSaved, SetSaved, StartRequest, TypeRequest,
} from "@/contracts/workouts";
import type { Decision } from "@/domain/schedule";
import type { Id, SetResult } from "@/domain/types";
import { request } from "./request";

export { ApiError } from "./request";

// Signed-in pages call the API only through this file. The sign-in page has its own, login/api.ts.

const workout = (id: Id, part = "") => `/workouts/${encodeURIComponent(id)}${part}`;

export const api = {
  endSession: () => request<void>("DELETE", "/session"),
  getHome: () => request<HomeView>("GET", "/home"),
  getLive: (callId?: Id) => request<LiveView>("GET", callId ? `/live?call=${encodeURIComponent(callId)}` : "/live"),
  getProfile: () => request<ProfileView>("GET", "/profile"),
  saveProfile: (body: ProfileInput) => request<ProfileSaved>("PUT", "/profile", body),
  setConsent: (body: ConsentRequest) => request<ConsentSaved>("POST", "/consents", body),
  getWorkout: (id: Id) => request<WorkoutView>("GET", workout(id)),
  decide: (id: Id, body: Decision) => request<DecisionSaved>("POST", workout(id, "/decision"), body),
  changeType: (id: Id, body: TypeRequest) => request<WorkoutView>("POST", workout(id, "/type"), body),
  startWorkout: (id: Id, body: StartRequest) => request<WorkoutView>("POST", workout(id, "/start"), body),
  sendSet: (id: Id, body: SetResult) => request<SetSaved>("POST", workout(id, "/sets"), body),
  sendLog: (id: Id, body: LogRequest) => request<LogSaved>("POST", workout(id, "/log"), body),
  createCall: (body: CreateCall) => request<CallCreated>("POST", "/calls", body),
  getActiveCall: () => request<{ call: CallCard | null }>("GET", "/calls/active"),
  reportPain: (body: PainRequest) => request<PainSaved>("POST", "/pain", body),
};
