import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ProfileInput } from "@/contracts/profile";
import { DecisionRequest, LogRequest, PainRequest, SetRequest } from "@/contracts/workouts";
import { profileOf } from "../domain/build";

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;
const measured = (changes: object) => ({ measurements: [{ date: "2026-12-20", heightCm: 162, weightKg: 64, ...changes }] });
const injury = { area: "knee", since: "2026-12-20", cleared: false, source: "setup" };

describe("ProfileInput", () => {
  it.each<[string, object]>([
    ["the sample", {}], ["a trimmed name", { displayName: "  Asha " }], ["40 letters", { displayName: "a".repeat(40) }],
    ["one decimal", measured({ weightKg: 70.1, waistCm: 80.5 })], ["an injury", { injuries: [injury] }],
    ["a load with bottles", { equipment: ["bottles_backpack"], loadKg: 0.5 }], ["six goals of six days", { weeklyGoal: 6 }],
    ["no measurement", { measurements: [] }], ["a date of birth", { bornOn: "2000-02-29" }], ["an empty place", { place: "" }],
    ["a place", { place: "Tiruchirappalli, தமிழ்நாடு" }], ["feet and pounds", { units: { height: "ft", weight: "lb" } }],
    ["a call after 45 minutes", { callAfterMinutes: 45 }], ["no voice help", { handsFree: false }], ["a seen tour", { tourSeen: true }],
    ["Tanglish", { language: { code: "ta", mix: true } }],
  ])("accepts %s", (_, changes) => expect(accepts(ProfileInput, profileOf(changes))).toBe(true));

  it.each<[string, object]>([
    ["an empty name", { displayName: "  " }], ["41 letters", { displayName: "a".repeat(41) }], ["a line break", { displayName: "A\nB" }],
    ["an unknown zone", { timeZone: "Asia/Nowhere" }], ["mixed English", { language: { code: "en", mix: true } }],
    ["repeated equipment", { equipment: ["mat", "mat"] }], ["no goals", { goals: [] }], ["repeated goals", { goals: ["habit", "habit"] }],
    ["seven rest days", { restDays: [1, 2, 3, 4, 5, 6, 7], weeklyGoal: 1 }], ["a load without weights", { equipment: ["band"], loadKg: 3 }],
    ["a heavy load", { loadKg: 30.5 }], ["24:00", { workoutTime: "24:00" }], ["7:00", { callTime: "7:00" }],
    ["a goal above the training days", { weeklyGoal: 7 }], ["two decimals", measured({ weightKg: 64.25 })],
    ["a small height", measured({ heightCm: 119 })],
    ["the newest measurement first", { measurements: [...measured({}).measurements, ...measured({ date: "2026-12-01" }).measurements] }],
    ["a day that is none", { bornOn: "2001-02-29" }], ["a long place", { place: "a".repeat(61) }], ["a place in two lines", { place: "a\nb" }],
    ["half of the units", { units: { height: "ft" } }], ["a call after 50 minutes", { callAfterMinutes: 50 }], ["a tour not seen", { tourSeen: false }],
    ["someone under 18", { adultConfirmed: false }], ["an unknown key", { admin: true }],
    ["an injury with an ID", { injuries: [{ ...injury, id: randomUUID() }] }],
  ])("refuses %s", (_, changes) => expect(accepts(ProfileInput, { ...profileOf(), ...changes })).toBe(false));
});

describe("DecisionRequest", () => {
  it.each([
    { action: "confirm" }, { action: "skip" }, { action: "move", to: { inMinutes: 60 } }, { action: "move", to: { inMinutes: 2 } },
    { action: "move", to: { day: "today", time: "16:00" } }, { action: "move", to: { day: "tomorrow" } },
  ])("accepts %j", (value) => expect(accepts(DecisionRequest, value)).toBe(true));
  it.each([
    { action: "move" }, { action: "cancel" }, { action: "confirm", to: {} }, { action: "move", to: { day: "monday" } },
    { action: "move", to: { inMinutes: 60, day: "today" } }, { action: "move", to: { day: "today", time: "4 PM" } },
  ])("refuses %j", (value) => expect(accepts(DecisionRequest, value)).toBe(false));
});

describe("SetRequest", () => {
  const set = {
    id: randomUUID(), workoutId: randomUUID(), exerciseId: "push_up", variant: "knee", source: "camera", reps: 1,
    startedAt: "2026-12-26T02:35:00.000Z", endedAt: "2026-12-26T02:36:00.000Z",
    perRep: [{ index: 0, angles: { elbow: 91.5 }, faults: ["pushup.shallow"] }], faultyReps: { "pushup.shallow": 1 },
  };
  it("accepts a camera set, and a typed one without reps in detail", () => {
    expect(accepts(SetRequest, set)).toBe(true);
    expect(accepts(SetRequest, { ...set, source: "typed", reps: 12, perRep: [], faultyReps: {} })).toBe(true);
  });
  it("wants one item for each rep of a checked set, or for each second of a hold", () => {
    const items = (count: number) => Array.from({ length: count }, (_, index) => ({ index, angles: {}, faults: [] }));
    for (const source of ["camera", "simulated"]) {
      expect(accepts(SetRequest, { ...set, source, reps: 5, perRep: items(5) })).toBe(true);
      for (const count of [0, 4, 6, 200]) expect(accepts(SetRequest, { ...set, source, reps: 5, perRep: items(count) })).toBe(false);
      const hold = { ...set, source, exerciseId: "plank", variant: undefined, reps: undefined, holdSeconds: 15.4, faultyReps: {} };
      expect(accepts(SetRequest, { ...hold, perRep: items(15) })).toBe(true);
      expect(accepts(SetRequest, { ...hold, perRep: items(16) })).toBe(false);
      expect(accepts(SetRequest, { ...hold, holdSeconds: 240, perRep: items(200) })).toBe(true);
    }
  });
  it.each<[string, object]>([
    ["an end before the start", { endedAt: set.startedAt }], ["fewer details than reps", { reps: 2 }],
    ["a fault of another move", { exerciseId: "curl", variant: undefined }], ["an unknown move", { exerciseId: "burpee" }],
    ["no amount", { reps: undefined }], ["201 reps", { reps: 201 }], ["a time without milliseconds", { startedAt: "2026-12-26T02:35:00Z" }],
    ["an ID that is no UUID", { id: "1" }],
  ])("refuses %s", (_, changes) => expect(accepts(SetRequest, { ...set, ...changes })).toBe(false));
});

describe("LogRequest and PainRequest", () => {
  const entry = { exerciseId: "plank", sets: [{ holdSeconds: 30 }] };
  const log = { entries: [entry], source: "typed" };
  it("accepts a short log", () => expect(accepts(LogRequest, { ...log, felt: "hard", note: "ok" })).toBe(true));
  it.each<[string, object]>([
    ["no entries", { entries: [] }], ["13 entries", { entries: Array(13).fill(entry) }], ["a blank set", { entries: [{ ...entry, sets: [{}] }] }],
    ["11 sets", { entries: [{ ...entry, sets: Array(11).fill({ reps: 1 }) }] }], ["a long note", { note: "a".repeat(501) }],
    ["a time sent by the client", { confirmedAt: "2026-12-26T02:35:00.000Z" }],
  ])("refuses %s", (_, changes) => expect(accepts(LogRequest, { ...log, ...changes })).toBe(false));
  it("needs a clear answer about urgency", () => {
    expect(accepts(PainRequest, { area: "knee", urgent: false, source: "log" })).toBe(true);
    expect(accepts(PainRequest, { area: "knee", source: "log" })).toBe(false);
    expect(accepts(PainRequest, { area: "chest", urgent: true, source: "log" })).toBe(false);
  });
});
