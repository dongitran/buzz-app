import type { RefObject } from "react";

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
