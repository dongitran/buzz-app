import { useEffect, useRef } from "react";
import type { Phase } from "./state";

const typing = (): boolean => {
  const focused = document.activeElement;
  return (
    focused instanceof HTMLElement &&
    (focused.isContentEditable || focused.matches("input, textarea"))
  );
};

/** Moves the focus to `Mute` when the call is joined, unless the person has
 * begun to write something in the meantime. A key pressed by mistake then
 * mutes, and ends nothing. */
export function useMuteFocus(phase: Phase, shown: boolean) {
  const mute = useRef<HTMLButtonElement>(null);
  const before = useRef(phase);
  useEffect(() => {
    const joined = before.current === "joining" && phase === "live";
    before.current = phase;
    if (joined && shown && !typing()) mute.current?.focus();
  }, [phase, shown]);
  return mute;
}
