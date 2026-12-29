import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Api, apiFor } from "@/features/api";
import { forget } from "@/features/push/subscription";
import { isOtherPerson, onOtherPerson, requestFor, setPerson } from "@/features/request";

let leave = () => {};
let sent: { path: string; method: string; owner: string | null }[] = [];
let answer = () => Response.json({ ok: true });
const REFUSED = () => Response.json({ error: { code: "OTHER_PERSON", message: "Somebody else.", retryable: false } }, { status: 403 });

beforeEach(() => {
  sent = [];
  answer = () => Response.json({ ok: true });
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    sent.push({ path, method: init.method ?? "GET", owner: new Headers(init.headers).get("x-maaya-owner") });
    return answer();
  });
  leave = setPerson("me");
});
afterEach(() => {
  leave();
  vi.unstubAllGlobals();
});

/** Only the address and the header matter here, so every request gets arguments that are good enough to be sent. */
const signal = new AbortController().signal;
const sound = new Blob(["x"]);
const api = apiFor("me");
const CALLS: { [Name in Exclude<keyof Api, "owner">]: () => unknown } = {
  endSession: () => api.endSession(),
  replaceSession: () => api.replaceSession({ accessToken: "a", refreshToken: "r" }),
  getGuestToken: () => api.getGuestToken(),
  keepGuest: () => api.keepGuest(),
  deleteMe: () => api.deleteMe(),
  ideas: () => api.ideas("a"),
  getHome: () => api.getHome(),
  getLive: () => api.getLive(),
  getProfile: () => api.getProfile(),
  saveProfile: () => api.saveProfile({} as never),
  setConsent: () => api.setConsent({ kind: "calls", granted: true }),
  savePlan: () => api.savePlan({} as never),
  dropPlan: () => api.dropPlan(),
  getWorkout: () => api.getWorkout("w"),
  decide: () => api.decide("w", { action: "skip" }),
  stop: () => api.stop("w"),
  translateSteps: () => api.translateSteps("w", "squat"),
  changeType: () => api.changeType("w", {} as never),
  startWorkout: () => api.startWorkout("w", {} as never),
  sendSet: () => api.sendSet("w", {} as never),
  removeSet: () => api.removeSet("w", "s"),
  sendLog: () => api.sendLog("w", {} as never),
  sendPiece: () => api.sendPiece("w", sound, signal),
  parseNote: () => api.parseNote("w", sound, signal),
  soundsLikePain: () => api.soundsLikePain("words"),
  rereadNote: () => api.rereadNote({} as never, signal),
  testNote: () => api.testNote("w", sound, signal),
  sendPage: () => api.sendPage("plan", sound, signal),
  readPage: () => api.readPage("ticket", signal),
  testPage: () => api.testPage("plan", sound, signal),
  createCall: () => api.createCall({} as never),
  getActiveCall: () => api.getActiveCall(),
  getCall: () => api.getCall("c"),
  respond: () => api.respond("c", {} as never),
  answer: () => api.answer("c", {} as never),
  connected: () => api.connected("c", {} as never),
  finish: () => api.finish("c", {} as never),
  speak: () => api.speak("c", { speech: "x", lang: "en-IN", sig: "s" } as never),
  reportPain: () => api.reportPain({} as never),
  hearForm: () => api.hearForm("ta", sound, signal),
  readForm: () => api.readForm({} as never, signal),
  hearTalk: () => api.hearTalk(null, sound, signal),
  talk: () => api.talk({} as never, signal),
  talkLive: () => api.talkLive(),
  speakTalk: () => api.speakTalk({ speech: "x", lang: "en-IN", sig: "s" } as never),
  seeTour: () => api.seeTour(),
};

it.each(Object.keys(api).filter((name) => name !== "owner") as (keyof typeof CALLS)[])("%s names the person of its page, also once the next one has the page", async (name) => {
  await CALLS[name]();
  leave = setPerson("next");
  await CALLS[name]();
  expect(sent.map(({ owner }) => owner)).toEqual(["me", "me"]);
});

it("names nobody before somebody is signed in, and whoever the API was made for after that", async () => {
  leave();
  await requestFor(null)("POST", "/session", {});
  await apiFor("next").getHome();
  expect(sent.map(({ owner }) => owner)).toEqual([null, "next"]);
});

it("tells the page once when somebody else is signed in, until another person has the page", async () => {
  const told = vi.fn();
  const stop = onOtherPerson(told);
  answer = REFUSED;
  for (let i = 0; i < 2; i++) await expect(api.saveProfile({} as never)).rejects.toMatchObject({ code: "OTHER_PERSON", retryable: false });
  expect([isOtherPerson(), told.mock.calls.length]).toEqual([true, 1]);
  leave = setPerson("next");
  expect([isOtherPerson(), told.mock.calls.length]).toEqual([false, 2]);
  stop();
});

it("does not tell the page about something late from the person before, or about another refusal", async () => {
  answer = REFUSED;
  await expect(apiFor("before").finish("c", {} as never)).rejects.toMatchObject({ code: "OTHER_PERSON" });
  expect(sent[0]!.owner).toBe("before");
  const late = api.getHome();
  leave = setPerson("next");
  await expect(late).rejects.toMatchObject({ code: "OTHER_PERSON" });
  answer = () => Response.json({ error: { code: "FORBIDDEN", message: "No.", retryable: false } }, { status: 403 });
  await expect(apiFor("next").getHome()).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(isOtherPerson()).toBe(false);
});

it("leaves the push address alone when it belongs to somebody else by now", async () => {
  const unsubscribe = vi.fn(async () => true);
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({
    getNotifications: async () => [], pushManager: { getSubscription: async () => ({ endpoint: "https://push.test/1", unsubscribe }) },
  }) } });
  answer = REFUSED;
  await forget("me");
  expect(sent).toEqual([{ path: "/api/v1/devices", method: "DELETE", owner: "me" }]);
  expect(unsubscribe).not.toHaveBeenCalled();
  answer = () => Response.json({ error: { code: "INTERNAL", message: "Broken.", retryable: true } }, { status: 500 });
  await forget("me");
  expect(unsubscribe).toHaveBeenCalledOnce();
});
