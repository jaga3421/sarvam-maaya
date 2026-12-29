import { DomainError } from "@/domain/errors";
import type { Dictate } from "@/ports/dictate";
import type { DocumentReader } from "@/ports/documents";
import type { Hearing } from "@/ports/hearing";
import type { PainSense } from "@/ports/pain-sense";
import type { LanguageModel } from "@/ports/language-model";
import type { Speech } from "@/ports/speech";
import type { Translator } from "@/ports/translator";
import type { VoiceLinks } from "@/ports/voice";

// Used when SARVAM_FAKE is 1. Nothing here reaches the network.

export const fakeVoiceLinks: VoiceLinks = {
  open: async () => {
    throw new DomainError("UPSTREAM");
  },
};

/** Always hears the same note. */
export const fakeDictate: Dictate = {
  listen: async () => ({
    transcript: "Push-ups 10, 8 and squats 12. It was hard.", text: "Push-ups 10, 8 and squats 12. It was hard.", degraded: null, corrections: [],
    output: { degraded: null, text: JSON.stringify({
      moves: [
        { name: "push-ups", sets: [10, 8].map((reps) => ({ reps, seconds: null, weight_kg: null })) },
        { name: "squats", sets: [{ reps: 12, seconds: null, weight_kg: null }] },
      ],
      felt: "hard", note: null,
    }) },
  }),
};

/** Hears no command. */
export const fakeHearing: Hearing = { hear: async () => "" };

/** Never answers, so the steps stay in English. */
export const fakeTranslator: Translator = {
  translate: async () => {
    throw new DomainError("UPSTREAM");
  },
};

/** Notices nothing, so the word list decides alone. */
export const fakePainSense: PainSense = { signsIn: async () => ({ pain: 0, faint: 0 }) };

const found = { confidence: 1, sources: [{ page_num: 1 }] };
const PAGES = {
  measurements: {
    result: { date: null, height: "168 cm", weight: "64.5 kg", waist: "82 cm" },
    annotations: { date: { confidence: 0, sources: [] }, height: found, weight: { ...found, confidence: 0.6 }, waist: found },
  },
  log: { result: { lines: "Squats 3 x 10 | Push-ups 8, 8, 6" }, annotations: { lines: found } },
  plan: {
    result: {
      headings: "Day 1", lines: "Pushups 3 x 8 | Plank 2 x 30 sec | Skipping 50",
      rows: [{ day: "Day 1", name: "Pushups", sets: 3, reps: 8 }, { day: "Day 1", name: "Plank", sets: 2, seconds: 30 }, { day: "Day 1", name: "Skipping", reps: 50 }],
    },
    annotations: { headings: found, lines: found, rows: [{ day: found, name: found, sets: found, reps: found }, { day: found, name: found, sets: found, seconds: found }, { day: found, name: found, reps: found }] },
  },
};

/** Always finds the same page. */
export const fakeDocuments: DocumentReader = {
  start: async (_, kind) => ({ jobId: `fake-${kind}` }),
  read: async (jobId) => ({ state: "done", ...PAGES[jobId === "fake-plan" ? "plan" : jobId === "fake-log" ? "log" : "measurements"] }),
};

/** Never answers, so the coach says the fixed words and a note is read once. */
export const fakeLanguageModel: LanguageModel = {
  ask: async () => {
    throw new DomainError("UPSTREAM");
  },
};

const RATE = 8_000;

/** Half a second of a soft tone as a WAV file, so that a test run has something real to play. */
export const fakeSpeech: Speech = {
  speak: async () => {
    const samples = RATE / 2;
    const file = Buffer.alloc(44 + samples * 2);
    file.write("RIFF", 0);
    file.writeUInt32LE(36 + samples * 2, 4);
    file.write("WAVEfmt ", 8);
    file.writeUInt32LE(16, 16);
    file.writeUInt16LE(1, 20); // PCM
    file.writeUInt16LE(1, 22); // one channel
    file.writeUInt32LE(RATE, 24);
    file.writeUInt32LE(RATE * 2, 28);
    file.writeUInt16LE(2, 32);
    file.writeUInt16LE(16, 34);
    file.write("data", 36);
    file.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) file.writeInt16LE(Math.round(Math.sin((i / RATE) * 2 * Math.PI * 330) * 3_000), 44 + i * 2);
    return new Uint8Array(file);
  },
};
