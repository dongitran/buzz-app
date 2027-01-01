// The board of a call on its own, fed as the window of a call feeds it: boards
// in the thread of a card, and pointers. No relay, no key, no service.
import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import Board from "../../src/bundled/agent-calls/board/Board";
import {
  AGENT,
  CALL,
  CHANNEL,
  dataMessage,
} from "../../src/bundled/agent-calls/board/testing";
import type {
  BoardPointer,
  BoardShown,
} from "../../src/features/agent-calls/contracts";
import type { ChannelMessage } from "../../src/features/relay/contracts";
import type { RelaySession } from "../../src/features/relay/session";
import type { ThreadSnapshot } from "../../src/features/relay/threads";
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
let state: {
  replies: readonly ChannelMessage[];
  pointer?: BoardPointer;
} = { replies: [] };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const change = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

const view = {
  snapshot: (): ThreadSnapshot => ({
    status: "ready",
    root: undefined,
    replies: state.replies,
    error: undefined,
    canLoadMore: false,
    limited: false,
  }),
  subscribe,
  refresh: async () => {},
  loadMore: async () => {},
  dispose: () => {},
};
const session = { thread: () => view } as unknown as RelaySession;

window.board = {
  shown: [],
  draw(id, payload) {
    const message = dataMessage(
      "voice-board",
      { call: CALL, agent: AGENT, ...payload },
      { id },
    );
    change({
      replies: [...state.replies.filter((row) => row.id !== id), message],
    });
  },
  point: (pointer) => change({ pointer }),
};

if (new URLSearchParams(location.search).has("dark"))
  document.documentElement.dataset.colorMode = "dark";

function Page() {
  const { pointer } = useSyncExternalStore(subscribe, () => state);
  return (
    <main style={{ maxWidth: "45rem", margin: "0 auto", padding: "1rem" }}>
      <Board
        session={session}
        channelId={CHANNEL}
        call={CALL}
        agent={{ pubkey: AGENT, name: "Bee" }}
        card={CARD}
        pointer={pointer}
        onShown={(result) => window.board.shown.push(result)}
      />
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Page />);
