"use client";

import { Banner } from "@/components/ui/Banner";
import styles from "./pain.module.css";
import { type ReportState, useReportState } from "./send";

const WORDS: Partial<Record<ReportState, string>> = {
  waiting: "Your report is not saved yet, and your plan has not changed yet. We keep trying, also when you open Maaya again.",
  lost: "Your report could not be saved. Please report it again.",
  signedOut: "You are signed out, so your report was not saved. Sign in and report it again.",
};

/** Says that a pain report has not reached the server. Nothing while all is well. */
export function ReportNote() {
  const words = WORDS[useReportState()];
  return <div role="status" className={styles.report}>{words && <Banner tone="warn"><p>{words}</p></Banner>}</div>;
}
