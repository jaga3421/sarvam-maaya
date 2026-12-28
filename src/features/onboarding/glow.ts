const LASTS_MS = 2_000;

/** Shows for a moment which fields were filled in by voice. A page names them with `data-voice`. */
export function glow(form: HTMLElement | null, names: string[]): void {
  const fields = [...(form?.querySelectorAll<HTMLElement>("[data-voice]") ?? [])]
    .filter(({ dataset }) => dataset.voice!.split(" ").some((name) => names.includes(name)));
  // The panel lies over the lower part. Nothing moves under somebody who is typing.
  if (!document.activeElement?.matches("input, select, textarea")) {
    fields[0]?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  for (const field of fields) {
    // From the styles, because a colour that changes in steps cannot take a variable.
    const tint = getComputedStyle(field).getPropertyValue("--tint");
    const lit = { backgroundColor: tint || "transparent", boxShadow: `0 0 0 0.5rem ${tint || "transparent"}`, borderRadius: "0.75rem" };
    field.animate([lit, { ...lit, offset: 0.6 }, { backgroundColor: "transparent", boxShadow: "0 0 0 0.5rem transparent", borderRadius: "0.75rem" }], LASTS_MS);
  }
}
