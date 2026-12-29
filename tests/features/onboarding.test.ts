import { describe, expect, it } from "vitest";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import { AREAS } from "@/domain/safety";
import { heightOf, inFeet, sayHeight, sayWeight } from "@/features/onboarding/body";
import { applyFields, checkPage, checkStep, type Draft, emptyDraft, firstWrong, PAGE, pageOf, pick, problemsOf, seenFields, skipBody, toProfile, withRestDays, withSent, withWorkoutTime } from "@/features/onboarding/draft";
import { planDays, reasons } from "@/features/onboarding/week";
import { injury, NOW, profileOf } from "../domain/build";

const full: Draft = {
  ...emptyDraft("Asia/Kolkata"), displayName: " Asha ", bornOn: "1998-05-05", heightCm: 162, weightKg: 64, experience: "new", kit: ["mat", "dumbbells"], loadKg: 3,
  goals: ["habit", "strength"], hurts: ["nothing"],
};
const wrongOn = (step: number, changes: Partial<Draft>) => Object.keys(checkStep(step, { ...full, ...changes }, NOW));

describe("each step", () => {
  it("passes when it is complete, whatever the other steps hold", () => {
    for (let step = 1; step <= 7; step++) expect(checkStep(step, full, NOW)).toEqual({});
    expect(checkStep(1, { ...emptyDraft("Asia/Kolkata"), displayName: "Asha", bornOn: "1998-05-05" }, NOW)).toEqual({});
  });
  it.each<[number, Partial<Draft>, string[]]>([
    [1, { displayName: "  " }, ["displayName"]], [1, { displayName: "a".repeat(41) }, ["displayName"]],
    [1, { bornOn: "" }, ["bornOn"]], [1, { bornOn: "2008-12-27" }, ["bornOn"]], [1, { bornOn: "2008-12-26" }, []], [1, { bornOn: "", adult: true }, []],
    [1, { place: "a".repeat(61) }, ["place"]], [1, { timeZone: "Mars/Base" }, ["timeZone"]],
    [2, { heightCm: 119 }, ["heightCm"]], [2, { heightCm: 231 }, ["heightCm"]], [2, { heightCm: null }, ["heightCm"]],
    [2, { weightKg: 29.9 }, ["weightKg"]], [2, { weightKg: 64.25 }, ["weightKg"]], [2, { weightKg: 251 }, ["weightKg"]],
    [2, { waistCm: 39 }, ["waistCm"]], [2, { waistCm: 201 }, ["waistCm"]], [2, { waistCm: 80.5 }, []],
    [3, { experience: null }, ["experience"]],
    [4, { kit: [] }, ["kit"]], [4, { kit: ["nothing"] }, []], [4, { loadKg: 0.4 }, ["loadKg"]], [4, { loadKg: 31 }, ["loadKg"]],
    [4, { kit: ["mat"], loadKg: 31 }, []], [4, { kit: ["gym", "dumbbells"], loadKg: 31 }, []],
    [5, { workoutTime: "" }, ["workoutTime"]], [5, { callTime: "" }, ["callTime"]],
    [5, { weeklyGoal: 7 }, ["weeklyGoal"]], [5, { weeklyGoal: 1.5 }, ["weeklyGoal"]], [5, { weeklyGoal: null }, ["weeklyGoal"]],
    [5, { restDays: [1, 2, 3, 4, 5, 6, 7], weeklyGoal: 1 }, ["restDays"]],
    [6, { goals: [] }, ["goals"]], [7, { hurts: [] }, ["hurts"]], [7, { hurts: ["knee", "other"] }, []],
  ])("step %i with %j", (step, changes, wrong) => expect(wrongOn(step, changes)).toEqual(wrong));

  it("invents no body: height and weight are asked for", () => {
    const body = checkStep(2, emptyDraft("Asia/Kolkata"), NOW);
    expect(body).toEqual({ heightCm: expect.stringContaining("120 to 230 cm"), weightKg: expect.stringContaining("30 to 250 kg") });
  });

  it("finds the first step to correct, also from the names the server sends", () => {
    expect(firstWrong(full, NOW)).toBeNull();
    expect(firstWrong({ ...full, goals: [], weightKg: 5 }, NOW)).toMatchObject({ page: PAGE.body, problems: { weightKg: expect.any(String) } });
    expect(pageOf(problemsOf(["measurements.0.waistCm"], full))).toBe(PAGE.body);
    expect(pageOf(problemsOf(["injuries", "adultConfirmed"], full))).toBe(PAGE.about);
    expect(pageOf(problemsOf(["injuries"], full))).toBe(PAGE.training);
    expect(pageOf(problemsOf(["constructor", ""], full))).toBeNull();
  });
});

describe("each page", () => {
  it("asks only for its own answers", () => {
    const wrong = (page: number) => Object.keys(checkPage(page, emptyDraft("Asia/Kolkata"), NOW));
    expect([1, 2, 3, 4, 5].map(wrong)).toEqual([["displayName", "bornOn"], ["heightCm", "weightKg"], [], ["experience", "kit", "goals", "hurts"], []]);
  });
  it("says what is wrong with a date of birth", () => {
    const say = (bornOn: string) => checkPage(PAGE.about, { ...full, bornOn }, NOW).bornOn;
    for (const bornOn of ["", "1899-12-31", "1998-02-30"]) expect(say(bornOn)).toBe("Enter your date of birth.");
    expect(say("2027-01-01")).toBe("This date is still to come. Please check it.");
    expect(say("2008-12-27")).toBe("Maaya is only for people who are 18 or older.");
    expect(say("2008-12-26")).toBeUndefined();
  });
});

describe("the time of the call before", () => {
  it("follows the workout until it is chosen, and stays on the same day", () => {
    expect(withWorkoutTime(full, "06:15")).toEqual({ workoutTime: "06:15", callTime: "05:45" });
    expect(withWorkoutTime(full, "00:10")).toEqual({ workoutTime: "00:10", callTime: "00:00" });
    expect(withWorkoutTime(full, "")).toEqual({ workoutTime: "" });
    expect(withWorkoutTime({ ...full, callChosen: true }, "06:15")).toEqual({ workoutTime: "06:15" });
  });
  it("is at least 15 minutes before", () => {
    const say = (workoutTime: string, callTime: string) => checkPage(PAGE.times, { ...full, workoutTime, callTime }, NOW);
    expect(say("19:00", "18:45")).toEqual({});
    for (const callTime of ["18:46", "19:00", "20:00"]) expect(say("19:00", callTime)).toEqual({ callTime: "At least 15 minutes before." });
    expect(say("00:10", "00:00")).toEqual({});
    expect(say("19:00", "")).toEqual({ callTime: "Choose a time." });
  });
  it("may stay later when it is saved like that, until one of the times is changed", () => {
    const saved = { ...full, workoutTime: "19:00", callTime: "20:30" };
    const say = (changes: object) => checkPage(PAGE.times, { ...saved, ...changes }, NOW, saved);
    expect([say({}), firstWrong(saved, NOW, saved)]).toEqual([{}, null]);
    for (const changes of [{ callTime: "20:00" }, { workoutTime: "18:00" }]) expect(say(changes)).toHaveProperty("callTime");
  });
});

describe("the numbers of the body", () => {
  const body = (changes: Partial<Draft>): Draft => ({ ...full, ...changes });
  it("are left out after Skip when one is missing or wrong, and kept when they are right", () => {
    for (const changes of [{ weightKg: null }, { heightCm: null, weightKg: null }, { heightCm: 300 }]) {
      const draft = body(changes);
      expect(skipBody(draft, NOW)).toEqual({ skipsBody: true });
      const skipped = { ...draft, skipsBody: true };
      expect(firstWrong(skipped, NOW)).toBeNull();
      expect(toProfile(skipped, NOW).measurements).toEqual([]);
    }
    expect(skipBody(full, NOW)).toEqual({ skipsBody: false });
    expect(skipBody(body({ waistCm: "8o" }), NOW)).toEqual({ skipsBody: false, waistCm: null });
    expect(skipBody(body({ waistCm: "8o", measuredOn: "2026-01-31" }), NOW)).toEqual({ skipsBody: false, waistCm: null });
    expect(skipBody(body({ waistCm: 80, measuredOn: "2030-01-31" }), NOW)).toEqual({ skipsBody: false, measuredOn: null });
  });
  it("can be told in feet, inches and pounds", () => {
    expect(heightOf({ feet: "5", inches: "4" })).toBe(162.6);
    expect(inFeet(162.6)).toEqual({ feet: "5", inches: "4" });
    expect(heightOf({ feet: "5", inches: "" })).toBe(152.4);
    expect(heightOf({ feet: "", inches: " " })).toBeNull();
    for (const boxes of [{ feet: "5", inches: "12" }, { feet: "x", inches: "4" }, { feet: "", inches: "4" }]) {
      const height = heightOf(boxes);
      expect(height).toEqual(expect.any(String));
      expect(inFeet(height)).toEqual(boxes);
      expect(checkPage(PAGE.body, body({ heightCm: height, units: { height: "ft", weight: "lb" } }), NOW)).toEqual({ heightCm: "Enter 4 ft to 7 ft 6 in." });
    }
    expect([sayHeight(162), sayHeight(162.6, "ft"), sayWeight(64), sayWeight(64, "lb")]).toEqual(["162 cm", "5 ft 4 in", "64 kg", "141 lb"]);
  });
});

describe("what was said", () => {
  const say = (draft: Draft, fields: Parameters<typeof applyFields>[1]): Draft => ({ ...draft, ...applyFields(draft, fields) });
  it("fills in only what was heard", () => {
    expect(applyFields(full, {})).toEqual({});
    expect(applyFields(full, { displayName: "Meena", bornOn: "1990-12-28", place: "Chennai" })).toEqual({ displayName: "Meena", bornOn: "1990-12-28", place: "Chennai" });
  });
  it("fills in numbers with their units, and no photo replaces them", () => {
    const next = say(emptyDraft("Asia/Kolkata"), { heightCm: 162.6, weightKg: 60, units: { height: "ft" } });
    expect(next).toMatchObject({ heightCm: 162.6, weightKg: 60, waistCm: null, units: { height: "ft", weight: "kg" }, typed: ["heightCm", "weightKg"] });
  });
  it("names only what can be seen", () => {
    const empty = emptyDraft("Asia/Kolkata");
    expect(seenFields(empty, { equipment: ["mat"], loadKg: 5 })).toEqual({ equipment: ["mat"] });
    expect(seenFields(empty, { equipment: ["dumbbells"], loadKg: 5 })).toEqual({ equipment: ["dumbbells"], loadKg: 5 });
    expect(seenFields({ ...empty, hurts: ["knee"] }, { hurts: "nothing", equipment: "nothing" })).toEqual({ equipment: "nothing" });
  });
  it("fills in the training and the times", () => {
    expect(say(full, { language: { code: "ta", mix: true }, hurts: "nothing", goals: ["stamina"], restDays: [1, 2, 3, 4, 5] }))
      .toMatchObject({ code: "ta", mix: true, hurts: ["nothing"], goals: ["stamina"], restDays: [1, 2, 3, 4, 5], weeklyGoal: 2 });
    expect(say(full, { equipment: ["mat"], hurts: ["knee"], workoutTime: "07:00" })).toMatchObject({ kit: ["mat", "dumbbells"], hurts: ["knee"], workoutTime: "07:00", callTime: "06:30" });
    expect(say({ ...full, hurts: ["knee"] }, { hurts: "nothing", equipment: "nothing" })).toMatchObject({ hurts: ["knee"], kit: ["mat", "dumbbells"] });
    expect(say(full, { workoutTime: "07:00", callTime: "06:00", callAfterMinutes: 90, handsFree: true, hasPlan: false }))
      .toMatchObject({ workoutTime: "07:00", callTime: "06:00", callChosen: true, callAfterMinutes: 90, handsFree: true, hasPlan: false });
  });
});

it("makes the request, without what does not apply", () => {
  expect(toProfile({ ...full, mix: true, hurts: ["knee"] }, NOW)).toMatchObject({
    displayName: "Asha", bornOn: "1998-05-05", place: "", units: { height: "cm", weight: "kg" }, adultConfirmed: true, language: { code: "en", mix: false }, equipment: ["mat", "dumbbells"], loadKg: 3, goals: ["habit", "strength"],
    injuries: [{ area: "knee", since: "2026-12-26", cleared: false, source: "setup" }],
    measurements: [{ date: "2026-12-26", heightCm: 162, weightKg: 64 }],
  });
  const none = toProfile({ ...full, kit: ["nothing"] }, NOW);
  expect(none).toMatchObject({ equipment: [], injuries: [] });
  expect(none).not.toHaveProperty("loadKg");
});

it("closes an area that was sent before and is not chosen any more, and keeps the day of one that still is", () => {
  const first: Draft = { ...full, hurts: ["knee", "wrist"] };
  const sent = withSent(first, NOW);
  const later = "2026-12-27T03:30:00.000Z";
  expect(sent).toEqual([{ area: "knee", since: "2026-12-26" }, { area: "wrist", since: "2026-12-26" }]);
  expect(toProfile({ ...first, sent }, later).injuries).toEqual(toProfile(first, NOW).injuries);
  const changed: Draft = { ...full, hurts: ["knee"], sent };
  expect(toProfile(changed, later).injuries).toEqual([
    { area: "knee", since: "2026-12-26", cleared: false, source: "setup" }, { area: "wrist", since: "2026-12-26", cleared: true, source: "setup" },
  ]);
  // The answer to that can get lost too, so the next request says it again.
  const none: Draft = { ...full, sent: withSent(changed, later) };
  expect(toProfile(none, later).injuries.map(({ area, cleared }) => [area, cleared])).toEqual([["wrist", true], ["knee", true]]);
});

it("keeps the weekly goal within the training days", () => {
  expect(withRestDays(full, [1, 2, 3, 4, 5])).toMatchObject({ weeklyGoal: 2 });
  expect(withRestDays({ ...full, weeklyGoal: 2 }, [7])).toMatchObject({ weeklyGoal: 4 });
  expect(withRestDays({ ...full, weeklyGoal: 2, goalChosen: true }, [7])).toMatchObject({ weeklyGoal: 2 });
});

it("lets nothing and the other answers exclude each other", () => {
  expect(pick(["mat"], ["mat", "nothing"])).toEqual(["nothing"]);
  expect(pick(["nothing"], ["nothing", "mat"])).toEqual(["mat"]);
  expect(pick(["nothing"], [])).toEqual([]);
});

describe("the plan", () => {
  const card = (date: string) => ({ id: date, date } as WorkoutCard);
  const home = { serverNow: NOW, timeZone: "Asia/Kolkata", next: card("2026-12-28"), upcoming: [card("2026-12-29")] } as HomeView;
  it("names all seven days and says why one is empty", () => {
    const days = planDays({ profile: profileOf({ workoutTime: "08:00" }), home });
    expect(days.map(({ name }) => name)).toEqual([
      "Today, 26 December", "Tomorrow, 27 December", "Monday, 28 December", "Tuesday, 29 December", "Wednesday, 30 December",
      "Thursday, 31 December", "Friday, 1 January",
    ]);
    expect(days.map(({ workout, note }) => (workout ? "" : note)).slice(0, 5)).toEqual([
      "Your workout time has passed for today.", "Rest", "", "", "Nothing planned.",
    ]);
  });
  it("says that no move is safe only when none is", () => {
    const all = AREAS.map((area) => injury(area));
    const notes = planDays({ profile: profileOf({ injuries: all }), home: { ...home, next: null, upcoming: [] } }).map(({ note }) => note);
    expect(notes).toContain("Nothing planned. No move is safe for you now.");
  });
  it("groups the moves that are left out by reason", () => {
    const groups = reasons(profileOf({ equipment: [], injuries: [injury("knee")] }));
    expect(groups.find(({ why }) => why === "Needs dumbbells")?.names).toContain("Curl");
    expect(groups.find(({ why }) => why === "You told us your knee hurts")?.names).toContain("Squat");
    expect(new Set(groups.map(({ why }) => why)).size).toBe(groups.length);
  });
});
