import { useEffect, useRef } from "react";
import type { Phase } from "./state";

const typing = (): boolean => {
  const focused = document.activeElement;
  return (
    focused instanceof HTMLElement &&
    (focused.isContentEditable || focused.matches("input, textarea"))
  );
};

/** Moves the focus to `Leave` when the call is joined, unless the person has
 * begun to write something in the meantime. */
export function useLeaveFocus(phase: Phase, shown: boolean) {
  const leave = useRef<HTMLButtonElement>(null);
  const before = useRef(phase);
  useEffect(() => {
    const joined = before.current === "joining" && phase === "live";
    before.current = phase;
    if (joined && shown && !typing()) leave.current?.focus();
  }, [phase, shown]);
  return leave;
}
