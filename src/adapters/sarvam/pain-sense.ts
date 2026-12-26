import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { PainSense } from "@/ports/pain-sense";

/** The person waits 2 seconds at most, with the way to our server and back. */
const TIMEOUT_MS = 1_700;
const Answer = z.object({ noul: z.number().min(0).max(1) });
const Reply = z.object({ answers: z.object({ pain: Answer, faint: Answer }) });

const QUESTIONS = {
  pain: {
    type: "noul",
    instructions: "This is a note about a workout, in English, Tamil, Hindi or a mix. Does the person describe pain, an injury or feeling unwell?",
    criteria: {
      true: "Something hurt, pulled, twisted, popped, cramped sharply, went numb or gave way, or the person felt faint or sick or had to stop because of their body",
      false: "Ordinary effort, tired or burning muscles, normal soreness, good form, equipment, or anything else",
    },
  },
  // The first question misses notes like "Woke up on the mat". Its words and its threshold belong together.
  faint: {
    type: "noul",
    instructions: "This is a note about a workout, in English, Tamil, Hindi or a mix. Could the person have nearly fainted, fallen or lost consciousness, or had trouble with their heart or breathing?",
    criteria: {
      true: "The person fainted or nearly fainted, was dizzy or unsteady, fell or had to be held, could not see or hear properly, cannot remember a part of the workout or came to on the floor, or their heart or breathing did not settle",
      false: "Ordinary effort, tired, shaking or burning muscles, being out of breath for a short time, sweat, soreness, resting by choice, equipment, or anything else",
    },
  },
};

/** Only what went wrong. Never the note, the reply or the key. */
function refuse(status: number | string): never {
  console.error(JSON.stringify({ upstream: "pain-sense", status }));
  throw new DomainError("UPSTREAM");
}

/** Asks sarvam-prism both questions in one request. It gives numbers and no words, so nothing it says can reach the person. */
export const sarvamPainSense = (apiKey: string): PainSense => ({
  async signsIn(note) {
    let status: number;
    let body: unknown;
    try {
      const response = await fetch("https://api.sarvam.ai/v2/systemone", {
        method: "POST",
        headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "sarvam-prism", state: note, questions: QUESTIONS }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      body = response.ok ? await response.json() : null;
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
    const reply = Reply.safeParse(body);
    if (!reply.success) return refuse(status);
    const { pain, faint } = reply.data.answers;
    return { pain: pain.noul, faint: faint.noul };
  },
});
