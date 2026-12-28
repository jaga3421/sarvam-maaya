import type { FormFields } from "@/domain/form-fields";

/**
 * The fields that this input belongs to. A page marks a field, or a group around it, with `data-voice` and the names of
 * the fields in it, such as `data-voice="heightCm units"`.
 */
export const namesAt = (target: EventTarget | null): string[] =>
  (target instanceof Element && target.closest("[data-voice]")?.getAttribute("data-voice")?.split(" ")) || [];

/** Without the fields that the person has filled in by hand since they began to talk. */
export const untouched = (fields: FormFields, touched: ReadonlySet<string>): FormFields =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !touched.has(name)));
