import type { ReactNode } from "react";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { OpenLog, Proposal } from "@/contracts/talk";
import type { Id } from "@/domain/types";

export type ProposalNews = { kind: "logged" | "moved" | "skipped"; home: HomeView; text: string } | { kind: "calling"; callId: Id };
interface Props {
  proposal: Proposal; workout: WorkoutView | null;
  onDone: (news: ProposalNews) => void; onGone: () => void; onChange: (log: OpenLog) => void;
}

/** Shows nothing yet, so that a page can already hold it. */
export const ProposalCard: (props: Props) => ReactNode = () => null;
