import Link from "next/link";
import type { ComponentProps } from "react";
import styles from "./ui.module.css";

interface Props extends ComponentProps<typeof Link> { tone?: "main" | "plain" }

/** Looks like a button and opens a page. */
export function ButtonLink({ tone = "main", className, children, ...rest }: Props) {
  return (
    <Link {...rest} className={[styles.button, styles.link, styles[tone], className].filter(Boolean).join(" ")}>
      <span>{children}</span>
    </Link>
  );
}
