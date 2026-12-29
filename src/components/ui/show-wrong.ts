/**
 * Goes to the first field of a form that needs a change: the focus, and the screen with it. Not with the focus alone,
 * because a field that still has it from before does not move the page.
 */
export function showFirstWrong(form: HTMLElement | null): void {
  const input = form?.querySelector<HTMLElement>("[aria-invalid], [data-invalid] input");
  if (!input) return;
  input.focus({ preventScroll: true });
  const field = input.closest<HTMLElement>("[data-invalid], [data-field]") ?? input;
  // One that is taller than the screen begins at its question, and its message stands below that.
  field.scrollIntoView({ block: field.offsetHeight < window.innerHeight / 2 ? "center" : "start" });
}
