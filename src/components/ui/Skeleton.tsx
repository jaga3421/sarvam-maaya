import styles from "./ui.module.css";

/** Stands in for content of the same size. It stays unseen for the first 200 ms, so a quick answer does not flash. */
export function Skeleton({ width = "100%", height }: { width?: string; height: string }) {
  return <span className={styles.skeleton} style={{ width, height }} aria-hidden="true" />;
}
