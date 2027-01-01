// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Profile } from "../../../features/relay/contracts";
import type { RelayData } from "../../../features/relay/service";
import { BoardPanel } from "./BoardPanel";
import { boardTarget } from "./target";
import { AGENT, CHANNEL, dataMessage, ENDED, fakeThread } from "./testing";

afterEach(cleanup);

const NAMES = new Map<string, Profile>([[AGENT, { name: "Bee" } as Profile]]);

function show(thread: ReturnType<typeof fakeThread>, scope = "here") {
  const connection = {
    status: "ready",
    scope: "here",
    origin: "https://relay.example.org",
    session: {
      ...thread.session,
      profiles: {
        snapshot: () => NAMES,
        subscribe: () => () => {},
        ensure: async () => {},
      },
    },
  };
  const relay = {
    snapshot: () => connection,
    subscribe: () => () => {},
  } as unknown as RelayData;
  render(
    <BoardPanel
      target={boardTarget({ channelId: CHANNEL, card: "c".repeat(64) })}
      channelContext={{
        scope,
        channelId: CHANNEL,
        channelName: "general",
        viewer: "a".repeat(64),
        relayUrl: "wss://relay.example.org",
      }}
      relay={relay}
      close={() => {}}
    />,
  );
}

it("shows the boards of a call that is long over", () => {
  const thread = fakeThread(dataMessage("voice-call", ENDED));
  show(thread);
  expect(screen.getByRole("region", { name: "Board" })).toHaveTextContent(
    "Nothing on the board yet",
  );
  act(() =>
    thread.draw("d".repeat(64), {
      rev: 1,
      kind: "screen",
      title: "Example Domain",
      content: "https://example.org/",
      shown: true,
    }),
  );
  expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
    "Example Domain",
  );
});

it("says so when the card of the call cannot be found", () => {
  show(fakeThread());
  expect(screen.getByText("This call could not be found.")).toBeInTheDocument();
});

it("is not available in another community", () => {
  const thread = fakeThread(dataMessage("voice-call", ENDED));
  show(thread, "there");
  expect(
    screen.getByText("This board is not available here."),
  ).toBeInTheDocument();
  expect(thread.counts.opened).toBe(0);
});
