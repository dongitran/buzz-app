import { type RefObject, useEffect, useRef } from "react";

/** The buttons in the channel headers, so that the focus can go back to the
 * one that belongs to a call after the person has left it. */
export function createFocusBack() {
  const buttons = new Map<string, RefObject<HTMLElement | null>>();
  return {
    offer(channelId: string, button: RefObject<HTMLElement | null>) {
      buttons.set(channelId, button);
      return () => {
        if (buttons.get(channelId) === button) buttons.delete(channelId);
      };
    },
    /** False when there is no such button, or it cannot take the focus. */
    to(channelId: string): boolean {
      const button = buttons.get(channelId)?.current;
      button?.focus();
      return !!button && document.activeElement === button;
    },
  };
}
export type FocusBack = ReturnType<typeof createFocusBack>;

/** The ref of the button that gets the focus back for this channel. */
export function useFocusTarget(
  focusBack: FocusBack,
  channelId: string,
  shown: boolean,
) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (shown) return focusBack.offer(channelId, button);
  }, [focusBack, channelId, shown]);
  return button;
}
