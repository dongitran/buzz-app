import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Board.module.css";
import { NOTHING } from "./boards";
import type { CallThread } from "./useCallThread";

/** No board to show: still reading, unable to read, or there is none. The
 * window of a call gives no room to a board that there is not. */
export function NoBoard({
  thread,
  expected,
  fit,
}: {
  thread: CallThread;
  expected: boolean;
  fit: boolean;
}) {
  const { snapshot, refused, refresh } = thread;
  const failed = refused || snapshot?.status === "error";
  const reading =
    expected &&
    (snapshot?.status !== "ready" ||
      (snapshot.canLoadMore && !snapshot.limited));
  if (fit && !failed && !reading) return null;
  return (
    <section className={styles.board} aria-label="Board">
      {failed ? (
        <div className={styles.waiting}>
          <p role="alert">The board couldn’t be read.</p>
          <Button variant="subtle" onClick={refresh}>
            Try again
          </Button>
        </div>
      ) : (
        <p className={styles.waiting}>
          {reading ? "Loading the board…" : NOTHING}
        </p>
      )}
    </section>
  );
}
