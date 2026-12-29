import type {
  ActiveCall, AnswerRequest, CallCreated, CallStatus, CallTicket, ConnectedRequest, CreateCall, FinishRequest,
  FinishSaved, LaterIdeas, HomeView, Line, LiveView, RespondRequest, RespondSaved, VoiceTicket, WorkoutView,
} from "@/contracts/calls";
import type { CommandHeard } from "@/contracts/commands";
import type { StepsReply } from "@/contracts/steps";
import type { DocumentKind, DocumentReply, DocumentSent, DocumentTest } from "@/contracts/documents";
import type { DictateTest, LogDraft } from "@/contracts/logs";
import type { PainNoteReply } from "@/contracts/notes";
import type { ReadingRequest, SecondReading } from "@/contracts/reading";
import type { PlanRequest, PlanSaved } from "@/contracts/plan";
import { DELETE_WORD } from "@/contracts/me";
import type { ConsentRequest, ConsentSaved, ProfileInput, ProfileSaved, ProfileView } from "@/contracts/profile";
import type {
  DecisionSaved, LogRequest, LogSaved, PainRequest, PainSaved, SetSaved, StartRequest, TypeRequest,
} from "@/contracts/workouts";
import type { FormHeard, FormReply, FormRequest } from "@/contracts/forms";
import type { AccountRequest, GuestKept, GuestToken } from "@/contracts/session";
import type { TalkHeard, TalkReply, TalkRequest } from "@/contracts/talk";
import type { Decision } from "@/domain/schedule";
import type { Id, Instant, LanguageCode, SetResult } from "@/domain/types";
import { personHeader, requestFor } from "./request";

export { ApiError } from "./request";

// Signed-in pages call the API only through this file. The sign-in page has its own, login/api.ts.
// There is no API without a person: components get the one of their page from useApi, and everything else gets it handed
// over or names the owner that it was kept for. So all steps of one action are about the same person.

const SPEECH_LIMIT_MS = 12_000;
/** The service has 15 seconds, and the recording has to get there first. */
const NOTE_LIMIT_MS = 25_000;
/** The services have 6 seconds, and up to 320 KB of sound have to get there first. */
const PIECE_LIMIT_MS = 9_000;
/** Somebody waits for this with a finished log. */
const PAIN_NOTE_LIMIT_MS = 2_000;
const FORM_PIECE_LIMIT_MS = 8_000;
const FORM_LIMIT_MS = 12_000;
const TALK_LIMIT_MS = 15_000;

/** A photo of a few MB on a slow connection. */
const PAGE_LIMIT_MS = 45_000;
/** The test page waits for the whole reading in one request. */
const TEST_PAGE_LIMIT_MS = 65_000;

const call = (id: Id, part = "") => `/calls/${encodeURIComponent(id)}${part}`;
const workout = (id: Id, part = "") => `/workouts/${encodeURIComponent(id)}${part}`;

export type Api = ReturnType<typeof apiFor>;

export function apiFor(owner: string | null) {
  const request = requestFor(owner);
  /** The sound of one line, or null. The page goes on as text without it, so there is no error to show. */
  const sound = async (path: string, { speech, lang, sig }: Line): Promise<ArrayBuffer | null> => {
    const response = await fetch(`/api/v1${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...personHeader(owner) }, body: JSON.stringify({ speech, lang, sig }),
      signal: AbortSignal.timeout(SPEECH_LIMIT_MS),
    }).catch(() => null);
    return response?.ok ? response.arrayBuffer().catch(() => null) : null;
  };
  return {
    owner,
    endSession: () => request<void>("DELETE", "/session"),
    /** Goes on with the session that a new password has opened, and ends all others. */
    replaceSession: (body: AccountRequest) => request<void>("PUT", "/session", body, { staysHere: true }),
    getGuestToken: () => request<GuestToken>("POST", "/session/guest"),
    keepGuest: () => request<GuestKept>("PUT", "/session/guest"),
    /** For good. The server refuses it when somebody else has signed in meanwhile, in another tab. */
    deleteMe: () => request<void>("DELETE", "/me", { confirm: DELETE_WORD }, { staysHere: true }),
    getHome: () => request<HomeView>("GET", "/home"),
    getLive: (callId?: Id) => request<LiveView>("GET", callId ? `/live?call=${encodeURIComponent(callId)}` : "/live"),
    getProfile: () => request<ProfileView>("GET", "/profile"),
    saveProfile: (body: ProfileInput) => request<ProfileSaved>("PUT", "/profile", body),
    setConsent: (body: ConsentRequest) => request<ConsentSaved>("POST", "/consents", body),
    savePlan: (body: PlanRequest) => request<PlanSaved>("PUT", "/plan", body),
    dropPlan: () => request<PlanSaved>("DELETE", "/plan"),
    getWorkout: (id: Id) => request<WorkoutView>("GET", workout(id)),
    decide: (id: Id, body: Decision) => request<DecisionSaved>("POST", workout(id, "/decision"), body),
    stop: (id: Id, restFrom?: Instant) =>
      request<DecisionSaved>("POST", workout(id, "/decision"), { action: "stop", ...(restFrom && { restFrom }) }, { keepalive: true, staysHere: true }),
    changeType: (id: Id, body: TypeRequest) => request<WorkoutView>("POST", workout(id, "/type"), body),
    startWorkout: (id: Id, body: StartRequest) => request<WorkoutView>("POST", workout(id, "/start"), body),
    sendSet: (id: Id, body: SetResult) =>
      request<SetSaved>("POST", workout(id, "/sets"), body, { keepalive: true, staysHere: true }),
    removeSet: (id: Id, setId: Id) =>
      request<WorkoutView>("DELETE", workout(id, `/sets/${encodeURIComponent(setId)}`), undefined, { keepalive: true, staysHere: true }),
    sendLog: (id: Id, body: LogRequest) => request<LogSaved>("POST", workout(id, "/log"), body),
    sendPiece: (id: Id, sound: Blob, signal: AbortSignal) =>
      request<CommandHeard>("POST", workout(id, "/command"), sound, { limitMs: PIECE_LIMIT_MS, signal }),
    /** Sarvam may be asked twice. */
    translateSteps: (id: Id, exerciseId: string) => request<StepsReply>("POST", workout(id, "/steps"), { exerciseId }, { limitMs: 28_000 }),
    parseNote: (id: Id, recording: Blob, signal: AbortSignal) =>
      request<LogDraft>("POST", `/logs/parse?workout=${encodeURIComponent(id)}`, recording, { limitMs: NOTE_LIMIT_MS, signal }),
    /** Whether these words sound like pain. True without an answer in time: a needless question is better than a missed faint. */
    soundsLikePain: (note: string): Promise<boolean> =>
      request<PainNoteReply>("POST", "/notes/pain", { note: note.slice(0, 2_000) }, { limitMs: PAIN_NOTE_LIMIT_MS }).then(({ ask }) => ask, () => true),
    /** The model may think for 18 seconds. */
    rereadNote: (body: ReadingRequest, signal: AbortSignal) => request<SecondReading>("POST", "/logs/reread", body, { limitMs: 24_000, signal }),
    testNote: (id: Id, recording: Blob, signal: AbortSignal) =>
      request<DictateTest>("POST", `/lab/dictate?workout=${encodeURIComponent(id)}`, recording, { limitMs: NOTE_LIMIT_MS, signal }),
    sendPage: (kind: DocumentKind, page: Blob, signal: AbortSignal) =>
      request<DocumentSent>("POST", `/documents?kind=${kind}`, page, { limitMs: PAGE_LIMIT_MS, signal }),
    readPage: (ticket: string, signal: AbortSignal) => request<DocumentReply>("POST", "/documents/result", { ticket }, { signal }),
    testPage: (kind: DocumentKind, file: Blob, signal: AbortSignal) =>
      request<DocumentTest>("POST", `/lab/document?kind=${kind}`, file, { limitMs: TEST_PAGE_LIMIT_MS, signal }),
    createCall: (body: CreateCall) => request<CallCreated>("POST", "/calls", body),
    /** `canRing` is false for a page that would not show a ring, so that looking starts none. */
    getActiveCall: ({ canRing = true } = {}) => request<ActiveCall>("GET", canRing ? "/calls/active" : "/calls/active?ring=0"),
    getCall: (id: Id) => request<CallStatus>("GET", call(id)),
    respond: (id: Id, body: RespondRequest) => request<RespondSaved>("POST", call(id, "/respond"), body),
    answer: (id: Id, body: AnswerRequest) => request<CallTicket>("POST", call(id, "/answer"), body),
    connected: (id: Id, body: ConnectedRequest) => request<void>("POST", call(id, "/connected"), body),
    finish: (id: Id, body: FinishRequest) =>
      request<FinishSaved>("POST", call(id, "/finish"), body, { keepalive: true, staysHere: true }),
    ideas: (id: Id) => request<LaterIdeas>("POST", call(id, "/ideas")),
    speak: (id: Id, line: Line) => sound(call(id, "/speech"), line),
    /** One piece of speech while a form is open. */
    hearForm: (lang: LanguageCode, piece: Blob, signal: AbortSignal) =>
      request<FormHeard>("POST", `/forms/hear?lang=${lang}`, piece, { limitMs: FORM_PIECE_LIMIT_MS, signal }),
    readForm: (body: FormRequest, signal: AbortSignal) => request<FormReply>("POST", "/forms/read", body, { limitMs: FORM_LIMIT_MS, signal }),
    hearTalk: (workoutId: Id | null, recording: Blob, signal: AbortSignal) =>
      request<TalkHeard>("POST", workoutId ? `/talk/hear?workout=${encodeURIComponent(workoutId)}` : "/talk/hear", recording, { limitMs: NOTE_LIMIT_MS, signal }),
    talk: (body: TalkRequest, signal: AbortSignal) => request<TalkReply>("POST", "/talk", body, { limitMs: TALK_LIMIT_MS, signal }),
    /** A live talk with its minutes. Asked only once the microphone is there. */
    talkLive: () => request<VoiceTicket>("POST", "/talk/live"),
    speakTalk: (line: Line) => sound("/talk/speech", line),
    seeTour: () => request<void>("POST", "/tour"),
    reportPain: (body: PainRequest) => request<PainSaved>("POST", "/pain", body, { keepalive: true, staysHere: true }),
  };
}
