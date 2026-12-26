import { expect, it } from "vitest";
import { fillPlan } from "@/domain/plan";
import { workoutView } from "@/services/views";
import { ctxAt, docOf, injury, NOW, profileOf } from "../domain/build";

it("the page of a workout explains the push-up of this person", () => {
  const pushUp = (changes: Parameters<typeof profileOf>[0]) => {
    const doc = fillPlan(docOf(profileOf(changes)), ctxAt());
    const { id } = doc.workouts.find(({ type }) => type === "calisthenics")!;
    return workoutView(doc, id, NOW).items[0]!;
  };
  expect(pushUp({})).toMatchObject({ name: "Knee push-up", steps: [expect.stringMatching(/^Knees on the floor/), expect.any(String), expect.any(String)] });
  expect(pushUp({ injuries: [injury("knee")] })).toMatchObject({ name: "Wall push-up", steps: [expect.stringMatching(/^Face a wall/), expect.any(String), expect.any(String)] });
});
