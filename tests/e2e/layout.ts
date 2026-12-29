import { expect, type Page } from "@playwright/test";

/** Everything in `main` can be read and hit after scrolling to it: inside the window, and with nothing on top. */
export async function expectReachable(page: Page, where: string) {
  const problems = await page.locator("main").evaluate(async (main) => {
    const found: string[] = [];
    const name = (element: Element) => `${element.tagName} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").slice(0, 40)}"`;
    // The bar with the buttons of the setup reaches through the margin of the page, up to the edge of the window.
    const margin = getComputedStyle(main).overflowX === "visible" && main.querySelector("form > :last-child, [class*=actions]")?.getBoundingClientRect().right === window.innerWidth ? 20 : 0;
    if (main.scrollWidth > main.clientWidth + margin || document.documentElement.scrollWidth > window.innerWidth) {
      const wide = [...main.querySelectorAll("*")].filter((element) => !element.closest("dialog") && element.getBoundingClientRect().right > window.innerWidth + 0.5);
      found.push(["scrolls sideways", ...wide.map(name)].join(", "));
    }
    for (const element of main.querySelectorAll("h1, p, li, legend, button, input, textarea, a")) {
      if (!element.checkVisibility({ visibilityProperty: true }) || element.getClientRects().length === 0 || element.closest("dialog")) continue;
      if (element.getBoundingClientRect().width <= 1) continue;   // only for a screen reader
      if (element.matches("input[type=radio], input[type=checkbox]")) continue;
      element.scrollIntoView({ block: "center", behavior: "instant" });
      const { left, right, top, bottom } = element.getBoundingClientRect();
      if (left < -0.5 || right > window.innerWidth + 0.5) found.push(`${name(element)} is over the edge: ${Math.round(left)} to ${Math.round(right)}`);
      // The first and the last line too, because a bar can lie on a part of it.
      for (const y of [top + 4, (top + bottom) / 2, bottom - 4]) {
        if (y < 0 || y > window.innerHeight) continue;
        let hit = document.elementFromPoint((left + right) / 2, y);
        // The end of something taller than the window can lie under a bar at the bottom. What counts is that it can be scrolled to.
        if (hit && !main.contains(hit) && !hit.contains(main)) {
          const before = window.scrollY;
          window.scrollBy({ top: y - window.innerHeight / 2, behavior: "instant" });
          hit = document.elementFromPoint((left + right) / 2, y + before - window.scrollY);
          window.scrollTo({ top: before, behavior: "instant" });
        }
        // The line of the big number is taller than its digits, and what is over them is empty.
        if (hit?.matches("[role=timer]")) continue;
        if (hit && !element.contains(hit) && !hit.contains(element)) found.push(`${name(hit)} lies on ${name(element)}`);
      }
    }
    main.scrollTo(0, 0);
    window.scrollTo(0, 0);
    return found;
  });
  expect(problems, where).toEqual([]);
}

/** The open sheet is not wider than the screen, nothing in it is cut off at a side, and no word is broken. */
export async function expectSheetFits(page: Page, where: string) {
  await expect(page.getByRole("dialog"), where).toBeVisible();
  await settled(page);
  const problems = await page.getByRole("dialog").evaluate((dialog) => {
    const found: string[] = [];
    const edge = dialog.getBoundingClientRect();
    if (edge.left < -0.5 || edge.right > window.innerWidth + 0.5) found.push(`the sheet is ${Math.round(edge.left)} to ${Math.round(edge.right)}`);
    if (dialog.scrollWidth > dialog.clientWidth) found.push(`scrolls sideways: ${dialog.scrollWidth} in ${dialog.clientWidth}`);
    for (const element of dialog.querySelectorAll("*")) {
      const { left, right, width } = element.getBoundingClientRect();
      const name = `${element.tagName} "${(element.textContent ?? "").slice(0, 40)}"`;
      if (width > 0 && (left < edge.left - 0.5 || right > edge.right + 0.5)) found.push(`${name} is ${Math.round(left)} to ${Math.round(right)}`);
    }
    const texts = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      if (!text.parentElement!.checkVisibility({ visibilityProperty: true }) || text.parentElement!.closest("select")) continue;
      for (const { 0: word, index } of text.textContent!.matchAll(/[^\s\-–]+/g)) {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) found.push(`"${word}" is broken`);
      }
    }
    return found;
  });
  expect.soft(problems, where).toEqual([]);
}

/** The column of every product page: at most 30rem, in the middle. */
export async function expectColumn(page: Page, where: string) {
  const { left, width } = await page.getByRole("heading", { level: 1 }).evaluate((heading) => {
    const { left, right } = heading.parentElement!.getBoundingClientRect();
    return { left, width: right - left };
  });
  const window = page.viewportSize()!.width;
  expect(width, where).toBeGreaterThan(Math.min(480, window - 40) - 20);
  expect(width, where).toBeLessThanOrEqual(480);
  expect(Math.abs(left * 2 + width - window), `${where}: in the middle`).toBeLessThan(20);
}

export const WINDOWS = [{ width: 740, height: 360 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }];
export const SMALL = [{ width: 360, height: 740 }, { width: 320, height: 568 }];
/** A chip grows for a moment after a tap, and at once with the text. Measured too early, it seems to fit. The rings of the coach never end. */
export const settled = (page: Page) => page.evaluate(async () => {
  const ending = document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity);
  await Promise.all(ending.map((animation) => animation.finished.catch(() => {})));
});
export const largeText = (page: Page) => page.addStyleTag({ content: "html { font-size: 200% !important }" });
