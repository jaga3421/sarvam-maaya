import { Banner } from "./Banner";
import { Button } from "./Button";
import styles from "./ui.module.css";

interface Props { error: { message: string; retryable: boolean; code?: string }; onRetry?: () => void }

/** What went wrong, in the words the server sent, and a way to try again when that can help. */
export function ErrorNote({ error, onRetry }: Props) {
  return (
    <div role="alert">
      <Banner tone="bad">
        <p>{error.message}</p>
        {/* Here too, because the notice of the page lies behind an open sheet. */}
        {error.code === "OTHER_PERSON" && <LoadAgain />}
        {error.retryable && onRetry && (
          <Button tone="quiet" className={styles.retry} onClick={onRetry}>
            Try again
          </Button>
        )}
      </Banner>
    </div>
  );
}

/** Opens the page for whoever is signed in now. What was typed is lost, so only a tap does it. */
export const LoadAgain = () => (
  <Button tone="quiet" className={styles.retry} onClick={() => window.location.reload()}>Load again</Button>
);
