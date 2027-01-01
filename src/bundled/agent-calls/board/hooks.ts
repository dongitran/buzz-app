/** What a board remembers: which one is on the screen, what has been reported,
 * and when to read the thread again. */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { BoardShown } from "../../../features/agent-calls/contracts";
import { type CallBoard, chooseBoard, isOnItsWay } from "./boards";
import type { Drawn } from "./drawn";

/** How long an announced board may take to arrive before the thread is read. */
const PATIENCE = 300;

export function useAnnounced(
  boards: readonly CallBoard[],
  announced: Readonly<{ rev: number }> | undefined,
  refresh: () => void,
): void {
  const wanted = isOnItsWay(boards, announced) ? announced?.rev : undefined;
  useEffect(() => {
    if (wanted === undefined) return;
    const timer = setTimeout(refresh, PATIENCE);
    return () => clearTimeout(timer);
  }, [wanted, refresh]);
}

/** Reports the newest board once it is on the screen, once for each `rev`. */
export function useReport(
  call: string,
  newest: number | undefined,
  onShown: (result: BoardShown) => void,
): (drawn: Drawn) => void {
  const reported = useRef(new Set<string>());
  const latest = useRef({ newest, onShown });
  useLayoutEffect(() => {
    latest.current = { newest, onShown };
  });
  return useCallback(
    ({ rev, places, error }: Drawn) => {
      const key = `${call}:${rev}`;
      if (rev !== latest.current.newest || reported.current.has(key)) return;
      reported.current.add(key);
      latest.current.onShown(
        error === undefined
          ? { rev, ok: true, places }
          : { rev, ok: false, error },
      );
    },
    [call],
  );
}

/** Which board is on the screen. Whoever goes back to an older one, or scrolls
 * or enlarges a drawing, is not moved until they ask to be. */
export function useChoice(history: readonly CallBoard[]) {
  const [held, setHeld] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [away, setAway] = useState(false);
  const choice = chooseBoard(history, held);
  const settle = (id: string | null) => {
    setHeld(id);
    setTaken(false);
    setAway(false);
  };
  return {
    ...choice,
    /** Whether what the agent points at may be scrolled to. */
    follow: !taken,
    back:
      (held !== null && choice.current !== choice.newest) || (taken && away),
    go: (board: CallBoard) => settle(board === choice.newest ? null : board.id),
    take: () => {
      setHeld(choice.current?.id ?? null);
      setTaken(true);
    },
    setAway,
    backToNewest: () => settle(null),
  };
}
