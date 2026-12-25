import { Banner } from "./Banner";
import { Button } from "./Button";
import styles from "./ui.module.css";

/** What went wrong, in the words the server sent, and a way to try again when that can help. */
export function ErrorNote({ error, onRetry }: { error: { message: string; retryable: boolean }; onRetry?: () => void }) {
  return (
    <div role="alert">
      <Banner tone="bad">
        <p>{error.message}</p>
        {error.retryable && onRetry && (
          <Button tone="quiet" className={styles.retry} onClick={onRetry}>
            Try again
          </Button>
        )}
      </Banner>
    </div>
  );
}
