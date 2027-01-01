/** The one place that chooses how a board is drawn, by its `kind`, and lights
 * what the agent talks about once the drawing is on the screen. */
import {
  lazy,
  type RefObject,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import styles from "./Board.module.css";
import type { CallBoard } from "./boards";
import type { Drawn } from "./drawn";
import { highlight } from "./highlight";

const Diagram = lazy(() => import("./Diagram"));
const OpenUIDrawing = lazy(() => import("./OpenUIDrawing"));

export type DrawingProps = Readonly<{
  board: CallBoard;
  pointer?: BoardPointer | undefined;
  /** Whether what is pointed at may be scrolled to. */
  follow: boolean;
  expanded?: boolean | undefined;
  /** Called after each time the drawing is put on the screen. */
  onDrawn?(drawn: Drawn): void;
  /** The viewer scrolls or zooms the drawing. */
  onTaken?(): void;
  /** Whether what is pointed at is out of sight of a viewer who is not followed. */
  onAway?(away: boolean): void;
}>;

/** A drawing on the screen, and how many times it has been put there. */
type OnScreen = Drawn & Readonly<{ turn: number }>;

const SCROLLING = /^(Arrow|Page)|^(Home|End| )$/;

/** The pointer for the revision that is drawn. One for a later revision waits
 * for it, and the one before stays meanwhile. */
function usePointerFor(
  pointer: BoardPointer | undefined,
  rev: number | undefined,
) {
  const [kept, setKept] = useState<BoardPointer>();
  if (pointer ? pointer.rev === rev && pointer !== kept : kept)
    setKept(pointer);
  return kept && kept.rev === rev ? kept : undefined;
}

/** Whether the centre of `element` can be seen inside `within`. */
function inSight(element: Element, within: Element): boolean {
  const box = element.getBoundingClientRect();
  const frame = within.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return (
    x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom
  );
}

function scrollTo(element: Element) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView?.({
    block: "nearest",
    inline: "nearest",
    behavior: still ? "instant" : "smooth",
  });
}

function useHighlight(
  surface: RefObject<HTMLDivElement | null>,
  onScreen: OnScreen | undefined,
  { pointer, follow, onAway }: DrawingProps,
): BoardPointer | undefined {
  const current = usePointerFor(pointer, onScreen?.rev);
  const scrolled = useRef<string>(undefined);
  useLayoutEffect(() => {
    const root = surface.current;
    if (!root || !onScreen) return;
    const lit = highlight(root, current, onScreen.places);
    if (!follow) {
      scrolled.current = undefined;
      onAway?.(!!lit && !inSight(lit, root));
      return;
    }
    onAway?.(false);
    // Once for each place, not again when the same drawing is drawn again.
    const place = `${current?.rev}:${current?.target}`;
    if (lit && place !== scrolled.current) scrollTo(lit);
    scrolled.current = lit ? place : undefined;
  }, [surface, onScreen, current, follow, onAway]);
  return current;
}

/** Tells when the viewer moves a drawing that has somewhere to move. */
function useTaken(
  surface: RefObject<HTMLDivElement | null>,
  expanded: boolean,
  onTaken: (() => void) | undefined,
) {
  const taken = useRef(onTaken);
  useLayoutEffect(() => {
    taken.current = onTaken;
  });
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const take = (event: Event) => {
      if (event instanceof KeyboardEvent && !SCROLLING.test(event.key)) return;
      const movable =
        expanded ||
        element.scrollHeight > element.clientHeight ||
        element.scrollWidth > element.clientWidth;
      if (movable) taken.current?.();
    };
    const events = ["wheel", "touchmove", "pointerdown", "keydown"];
    for (const name of events)
      element.addEventListener(name, take, { passive: true });
    return () => {
      for (const name of events) element.removeEventListener(name, take);
    };
  }, [surface, expanded]);
}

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

export function Drawing(props: DrawingProps) {
  const { expanded = false, onDrawn, onTaken } = props;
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
  // While the code of another kind loads, the drawing before stays.
  const board = useDeferredValue(props.board);
  const current = useHighlight(surface, onScreen, props);
  useTaken(surface, expanded, onTaken);
  return (
    <div
      ref={surface}
      className={expanded ? styles.surfaceLarge : styles.surface}
    >
      <Suspense fallback={<p className={styles.waiting}>Drawing…</p>}>
        <Content
          board={board}
          expanded={expanded}
          target={current?.target ?? undefined}
          onDrawn={drawn}
        />
      </Suspense>
    </div>
  );
}
