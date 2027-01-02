/** The one place that chooses how a board is drawn, by its `kind`, and lights
 * what the agent talks about once the drawing is on the screen. */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import styles from "./Board.module.css";
import type { CallBoard } from "./boards";
import type { Drawn } from "./drawn";
import { useFit } from "./fit";
import { type OnScreen, useHighlight, useTaken } from "./surface";

const Diagram = lazy(() => import("./Diagram"));
const OpenUIDrawing = lazy(() => import("./OpenUIDrawing"));

export type DrawingProps = Readonly<{
  board: CallBoard;
  pointer?: BoardPointer | undefined;
  /** Whether what is pointed at may be scrolled to. */
  follow: boolean;
  expanded?: boolean | undefined;
  /** Whether the drawing is fitted into the place that it is given. */
  fit?: boolean | undefined;
  /** Called after each time the drawing is put on the screen. */
  onDrawn?(drawn: Drawn): void;
  /** The viewer scrolls or zooms the drawing. */
  onTaken?(): void;
  /** Whether what is pointed at is out of sight of a viewer who is not followed. */
  onAway?(away: boolean): void;
}>;

/** A kind that this version cannot draw: what other apps show of it. */
function AsText({
  board,
  onDrawn,
}: {
  board: CallBoard;
  onDrawn(drawn: Drawn): void;
}) {
  useEffect(() => {
    onDrawn({ rev: board.rev, places: [] });
  }, [board.rev, onDrawn]);
  return <p className={styles.text}>{board.text}</p>;
}

function Content({
  board,
  expanded,
  target,
  onDrawn,
}: {
  board: CallBoard;
  expanded: boolean;
  target: string | undefined;
  onDrawn(drawn: Drawn): void;
}) {
  if (board.kind === "mermaid")
    return (
      <Diagram
        code={board.content}
        rev={board.rev}
        title={board.title}
        expanded={expanded}
        onDrawn={onDrawn}
      />
    );
  if (board.kind === "openui")
    return <OpenUIDrawing board={board} target={target} onDrawn={onDrawn} />;
  return <AsText board={board} onDrawn={onDrawn} />;
}

/** Another kind of drawing is made out of sight, and takes the place of the one
 * before once it is there. The same kind changes where it is. */
function Layers({
  board,
  target,
  expanded,
  onDrawn,
}: {
  board: CallBoard;
  target: string | undefined;
  expanded: boolean;
  onDrawn(drawn: Drawn): void;
}) {
  const [front, setFront] = useState(board);
  if (board.kind === front.kind && board !== front) setFront(board);
  const latest = useRef(board);
  useLayoutEffect(() => {
    latest.current = board;
  });
  const made = useCallback(
    (drawn: Drawn) => {
      setFront(latest.current);
      onDrawn(drawn);
    },
    [onDrawn],
  );
  const layers =
    board.kind === front.kind
      ? [{ board, done: onDrawn }]
      : [
          { board: front, done: onDrawn },
          { board, done: made },
        ];
  return layers.map((layer, at) => (
    // Keyed by kind, so that what was made out of sight is kept as it is.
    <div
      key={layer.board.kind}
      className={at ? styles.making : undefined}
      aria-hidden={at ? true : undefined}
    >
      <Suspense fallback={<p className={styles.waiting}>Drawing…</p>}>
        <Content
          board={layer.board}
          expanded={expanded}
          target={target}
          onDrawn={layer.done}
        />
      </Suspense>
    </div>
  ));
}

export function Drawing(props: DrawingProps) {
  const { board, expanded = false, fit = false, onDrawn, onTaken } = props;
  const surface = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState<OnScreen>();
  const report = useRef(onDrawn);
  useLayoutEffect(() => {
    report.current = onDrawn;
  });
  const drawn = useCallback((next: Drawn) => {
    setOnScreen((last) => ({ ...next, turn: (last?.turn ?? 0) + 1 }));
    report.current?.(next);
  }, []);
  // Before the light, which scrolls to what it lights.
  useFit(surface, onScreen, fit);
  const current = useHighlight(surface, onScreen, props);
  useTaken(surface, expanded, onTaken);
  return (
    <div
      ref={surface}
      className={expanded ? styles.surfaceLarge : styles.surface}
    >
      <Layers
        board={board}
        expanded={expanded}
        target={current?.target ?? undefined}
        onDrawn={drawn}
      />
    </div>
  );
}
