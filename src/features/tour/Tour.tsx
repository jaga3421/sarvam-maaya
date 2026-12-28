import type { ReactNode } from "react";

/** Will find its targets by [data-tour="..."]. Shows nothing yet, so that a page can already hold it. */
export const Tour: (props: { isDemo: boolean; seen: boolean }) => ReactNode = () => null;
