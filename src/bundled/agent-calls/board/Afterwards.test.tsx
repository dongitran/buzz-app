// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Afterwards from "./Afterwards";
import {
  AGENT,
  BOARDS,
  CALL,
  CHANNEL,
  dataMessage,
  ENDED,
  fakeThread,
} from "./testing";

const CARD = "c".repeat(64);

afterEach(cleanup);

function show(payload: object) {
  const thread = fakeThread(dataMessage("voice-call", payload, { id: CARD }));
  const open = vi.fn<(target: string) => void>();
  render(
    <Afterwards
      session={thread.session}
      channelId={CHANNEL}
      call={CALL}
      agent={{ pubkey: AGENT, name: "Bee" }}
      card={CARD}
      open={open}
    />,
  );
  return { thread, open };
}

it("keeps the way to the transcript and the boards, and the last board", () => {
  const { thread, open } = show(ENDED);
  act(() => thread.draw("1".repeat(64), BOARDS.screen));
  expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
    "Example Domain",
  );
  fireEvent.click(screen.getByRole("button", { name: "Transcript" }));
  expect(open).toHaveBeenLastCalledWith(
    `buzz://message?channel=${CHANNEL}&id=${ENDED.transcript}&thread=${CARD}`,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open board" }));
  expect(open).toHaveBeenLastCalledWith(
    `buzz://agent-call-board/${CHANNEL}?card=${CARD}`,
  );
});

it("gives a board no room before its first drawing is there", () => {
  const { thread } = show(ENDED);
  act(() => thread.draw("1".repeat(64), BOARDS.mermaid));
  expect(screen.getByRole("region", { name: "Board" })).toHaveAttribute(
    "data-fit",
    "making",
  );
});

it("offers neither where the call has left nothing", () => {
  show({ ...ENDED, transcript: undefined });
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("region", { name: "Board" })).toBeNull();
});
