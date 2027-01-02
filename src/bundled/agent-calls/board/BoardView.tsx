/** The region "Board": the drawing of the moment, and the way to the ones before. */
import { useEffect, useMemo } from "react";
import type { BoardProps } from "../../../features/agent-calls/contracts";
import {
  CaretLeftIcon,
  CaretRightIcon,
} from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import styles from "./Board.module.css";
import { boardsOf, type CallBoard, historyOf, NOTHING } from "./boards";
import { Drawing } from "./Drawing";
import type { Drawn } from "./drawn";
import { useAnnounced, useChoice, useReport } from "./hooks";
import { LargeBoard } from "./LargeBoard";
import { SourceLine } from "./SourceLine";
import type { CallThread } from "./useCallThread";

type Props = Omit<BoardProps, "session" | "channelId"> &
  Readonly<{
    thread: CallThread;
    /** The window of a call gives the board its room, and the drawing is
     * fitted into it. */
    fit?: boolean | undefined;
  }>;

/** Empty because the agent has cleared it: people see that, and so it is told. */
function Cleared({
  rev,
  onDrawn,
}: {
  rev: number;
  onDrawn(drawn: Drawn): void;
}) {
  useEffect(() => {
    onDrawn({ rev, places: [] });
  }, [rev, onDrawn]);
  return <p className={styles.waiting}>{NOTHING}</p>;
}

/** No board to show: still reading, unable to read, or there is none. The
 * window of a call gives no room to a board that there is not. */
function NoBoard({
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

function Toolbar({
  current,
  choice,
  pointer,
  agent,
  fit,
}: {
  fit: boolean;
  current: CallBoard;
  choice: ReturnType<typeof useChoice>;
  pointer: Props["pointer"];
  agent: string;
}) {
  const { previous, next, go } = choice;
  return (
    <div className={styles.toolbar}>
      <h3 className={fit ? `${styles.name} text-label` : styles.title}>
        {current.title}
      </h3>
      {(previous || next) && (
        <>
          <IconButton
            aria-label="Previous board"
            title="Previous board"
            icon={<CaretLeftIcon />}
            disabled={!previous}
            focusableWhenDisabled
            onClick={() => previous && go(previous)}
          />
          <IconButton
            aria-label="Next board"
            title="Next board"
            icon={<CaretRightIcon />}
            disabled={!next}
            focusableWhenDisabled
            onClick={() => next && go(next)}
          />
        </>
      )}
      {/* Stays through a cleared board, so that a large view stays open. */}
      <LargeBoard
        board={current}
        pointer={pointer}
        agent={agent}
        older={current !== choice.newest}
        toNewest={choice.backToNewest}
      />
    </div>
  );
}

/** The drawing itself, and the way back to where the agent is. */
function Stage({
  choice,
  current,
  pointer,
  agent,
  fit,
  onDrawn,
}: {
  fit: boolean;
  choice: ReturnType<typeof useChoice>;
  current: CallBoard;
  pointer: Props["pointer"];
  agent: string;
  onDrawn(drawn: Drawn): void;
}) {
  return (
    <div className={styles.stage}>
      {current.shown ? (
        <Drawing
          board={current}
          pointer={pointer}
          follow={choice.follow}
          fit={fit}
          onDrawn={onDrawn}
          onTaken={choice.take}
          onAway={choice.setAway}
        />
      ) : (
        <Cleared rev={current.rev} onDrawn={onDrawn} />
      )}
      {choice.back && (
        <div className={styles.back}>
          <Button variant="subtle" onClick={choice.backToNewest}>
            Back to {agent}
          </Button>
        </div>
      )}
    </div>
  );
}

export function BoardView({
  thread,
  call,
  agent,
  card,
  announced,
  pointer,
  onShown,
  fit = false,
}: Props) {
  const replies = thread.snapshot?.replies;
  const boards = useMemo(
    () => boardsOf(replies ?? [], call, agent.pubkey),
    [replies, call, agent.pubkey],
  );
  useAnnounced(boards, announced, thread.refresh);
  const choice = useChoice(useMemo(() => historyOf(boards), [boards]));
  const report = useReport(call, choice.newest?.rev, onShown);
  const { current } = choice;
  if (!current) return <NoBoard thread={thread} expected={!!card} fit={fit} />;
  const room = current.shown ? "drawn" : "empty";
  return (
    <section
      className={styles.board}
      data-fit={fit ? room : undefined}
      aria-label="Board"
    >
      <Toolbar
        current={current}
        choice={choice}
        pointer={pointer}
        agent={agent.name}
        fit={fit}
      />
      <Stage
        choice={choice}
        current={current}
        pointer={pointer}
        agent={agent.name}
        fit={fit}
        onDrawn={report}
      />
      {current.shown && current.source && <SourceLine text={current.source} />}
    </section>
  );
}
