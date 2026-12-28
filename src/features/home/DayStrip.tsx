import type { ReactNode } from "react";
import type { DayTile } from "@/contracts/calls";
import type { LocalDate } from "@/domain/types";

/** Shows nothing yet, so that a page can already hold it. */
export const DayStrip: (props: { days: DayTile[]; today: LocalDate }) => ReactNode = () => null;
