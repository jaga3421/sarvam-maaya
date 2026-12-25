import type { VoiceTicket } from "@/contracts/calls";
import type { FirstCallFacts } from "@/domain/facts";
import { LIMITS } from "@/domain/limits";

// An invented person and a made-up day. Used by the page on the server, which passes it to the test.

const facts: FirstCallFacts = {
  user_name: "Asha",
  local_now: "Saturday 26 December, 5:30 PM",
  language_style:
    "Tanglish: everyday spoken Tamil mixed with common English words such as workout, set, time and push-up. Never formal or literary Tamil.",
  last_status: "done",
  last_summary: "Yesterday: knee push-ups 2 sets of 10, squats 2 sets of 8",
  today_plan: "Knee push-ups 2 sets of 10, squats 2 sets of 8, glute bridges 2 sets of 10, plank 2 holds of 15 seconds",
  today_start: "today at 7:00 PM",
  form_point: "3 of 10 push-ups were not deep enough",
  form_cue: "Lower your chest until your elbows are well bent",
  form_trend: "new",
  meal_tip: "Poha or idli a couple of hours before works well.",
  stretch_tip: "Roll your shoulders slowly before you start.",
};

export const SAMPLE_TICKET: VoiceTicket = {
  callId: "00000000-0000-4000-8000-000000000001",
  kind: "pre_workout",
  maxSeconds: LIMITS.minutesPreCall * 60,
  engine: "voice_agent",
  agent: {
    slot: "pre",
    // The server asks for the version in its own settings, whatever this says.
    version: 1,
    userIdentifier: "00000000-0000-4000-8000-000000000001",
    languageName: "Tamil",
    greeting: "Hi Asha, நான் Maaya, உங்க AI workout coach. இப்போ பேசலாமா?",
    variables: facts,
    // Belongs to no call, so a tool that uses it can change nothing.
    callToken: "lab-has-no-call",
  },
};
