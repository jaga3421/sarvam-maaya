import { expect, it } from "vitest";
import type { MeasurementsDraft } from "@/contracts/documents";
import { type Body, type BodyField, fillIn, noteOf, takeFromPhoto, typeIn } from "@/features/onboarding/body";
import { emptyDraft } from "@/features/onboarding/draft";

const TODAY = "2026-12-26";
const PAGE: MeasurementsDraft = {
  kind: "measurements", date: { value: "2026-12-12", check: true }, heightCm: { value: 167.6, check: false }, weightKg: { value: 64.5, check: true }, waistCm: null, unused: [],
};
const start: Body = emptyDraft("Asia/Kolkata");
const type = (body: Body, field: BodyField, value: number | string | null): Body => ({ ...body, ...typeIn(body, field, value) });
const photo = (body: Body, page: Partial<MeasurementsDraft> = {}): Body => ({ ...body, ...fillIn(body, { ...PAGE, ...page }, TODAY) });
const values = ({ heightCm, weightKg, waistCm, measuredOn }: Body) => [heightCm, weightKg, waistCm, measuredOn];

it("replaces the invented numbers of the setup, and marks what it filled in", () => {
  const body = photo(start);
  expect(values(body)).toEqual([167.6, 64.5, null, "2026-12-12"]);
  expect(noteOf(body, "heightCm")).toEqual({ mark: "From your photo" });
  expect(noteOf(body, "weightKg")).toEqual({ mark: "From your photo. Is this right?" });
  expect(noteOf(body, "waistCm")).toBeNull();
});

it("never replaces what somebody typed, also the same number as at the start, or an emptied field", () => {
  for (const typed of [70, 65, null, "7x"]) {
    const body = photo(type(start, "weightKg", typed));
    expect(values(body)).toEqual([167.6, typed, null, "2026-12-12"]);
    expect(noteOf(body, "weightKg")).toEqual({ instead: 64.5 });
    const taken: Body = { ...body, ...takeFromPhoto(body, "weightKg") };
    expect([taken.weightKg, noteOf(taken, "weightKg")]).toEqual([64.5, { mark: "From your photo. Is this right?" }]);
  }
  expect(noteOf(photo(type(start, "weightKg", 64.5)), "weightKg")).toBeNull();
});

it("an edit takes the marks of that field away, and only those", () => {
  const body = type(photo(start), "weightKg", 64);
  expect([noteOf(body, "weightKg"), noteOf(body, "heightCm")]).toEqual([null, { mark: "From your photo" }]);
  // The next photo leaves it alone too.
  expect(photo(body).weightKg).toBe(64);
});

it("without a date on the page it is today, and an unreadable one is asked for", () => {
  expect(photo(start, { date: null }).measuredOn).toBe(TODAY);
  expect(photo(photo(start), { date: null }).measuredOn).toBe(TODAY);
  expect(noteOf(photo(photo(start), { date: null }), "measuredOn")).toBeNull();
  expect(photo(start, { date: null, unused: ["date"] }).measuredOn).toBe("");
  expect(photo(type(photo(start), "measuredOn", "2026-12-01")).measuredOn).toBe("2026-12-01");
});
