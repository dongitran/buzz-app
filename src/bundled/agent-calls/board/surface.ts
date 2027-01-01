/** What happens around a drawing on the screen: what is lit on it, and whether
 * the viewer has taken hold of it. */
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import type { Drawn } from "./drawn";
import { highlight } from "./highlight";

/** A drawing on the screen, and how many times it has been put there. */
export type OnScreen = Drawn & Readonly<{ turn: number }>;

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

export function useHighlight(
  surface: RefObject<HTMLDivElement | null>,
  onScreen: OnScreen | undefined,
  {
    pointer,
    follow,
    onAway,
  }: Readonly<{
    pointer?: BoardPointer | undefined;
    follow: boolean;
    onAway?: ((away: boolean) => void) | undefined;
  }>,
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
export function useTaken(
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
