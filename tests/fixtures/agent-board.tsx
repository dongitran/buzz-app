// The board of a call on its own, fed as the window of a call feeds it: boards
// in the thread of a card, and pointers. No relay, no key, no service.
import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import Board from "../../src/bundled/agent-calls/board/Board";
import {
  AGENT,
  CALL,
  CHANNEL,
  fakeThread,
} from "../../src/bundled/agent-calls/board/testing";
import type {
  BoardPointer,
  BoardShown,
} from "../../src/features/agent-calls/contracts";
import "../../src/shared/styles/globals.css";

declare global {
  interface Window {
    board: {
      /** Writes a board, or changes the one with this message ID. */
      draw(id: string, payload: object): void;
      point(pointer: BoardPointer): void;
      /** What the board has reported. */
      shown: BoardShown[];
    };
  }
}

const CARD = "c".repeat(64);
const thread = fakeThread();
let pointer: BoardPointer | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

window.board = {
  shown: [],
  draw: thread.draw,
  point(next) {
    pointer = next;
    for (const listener of listeners) listener();
  },
};

if (new URLSearchParams(location.search).has("dark"))
  document.documentElement.dataset.colorMode = "dark";

function Page() {
  const current = useSyncExternalStore(subscribe, () => pointer);
  return (
    // A column of the height of the page, as the window of a call gives it.
    <main
      style={{
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        height: "100vh",
        maxWidth: "45rem",
        margin: "0 auto",
        padding: "1rem",
      }}
    >
      <Board
        session={thread.session}
        channelId={CHANNEL}
        call={CALL}
        agent={{ pubkey: AGENT, name: "Bee" }}
        card={CARD}
        pointer={current}
        onShown={(result) => window.board.shown.push(result)}
      />
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Page />);
