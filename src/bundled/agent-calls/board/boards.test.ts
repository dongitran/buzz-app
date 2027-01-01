import { expect, it } from "vitest";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { readBoard, readCall } from "../../../features/agent-calls/contracts";
import { boardsOf, chooseBoard, historyOf, isOnItsWay } from "./boards";
import {
  AGENT,
  BOARDS,
  CALL,
  dataMessage,
  ENDED,
  LIVE,
  OTHER,
  TRANSCRIPT,
} from "./testing";

const boards = (...payloads: readonly unknown[]) =>
  boardsOf(
    payloads.map((payload) => dataMessage("voice-board", payload)),
    CALL,
    AGENT,
  );
const revs = (found: readonly { rev: number }[]) => found.map((b) => b.rev);

const cards = [
  ["a card of a call that goes on", LIVE],
  ["a card of a call that has ended", ENDED],
] as const;

it.each(cards)("reads %s, and ignores it from a stranger", (_name, payload) => {
  const message = dataMessage("voice-call", payload);
  expect(readCall(message)?.state).toBe(payload.state);
  expect(boardsOf([message], CALL, AGENT)).toEqual([]);
  expect(
    readCall(dataMessage("voice-call", payload, { authorId: OTHER })),
  ).toBeUndefined();
});

it.each(Object.entries(BOARDS))(
  "reads the board of kind %s, and ignores it from a stranger",
  (_name, payload) => {
    const message = dataMessage("voice-board", payload);
    expect(boardsOf([message], CALL, AGENT)).toMatchObject([
      { id: message.id, rev: payload.rev, kind: payload.kind },
    ]);
    const forged = dataMessage("voice-board", payload, { authorId: OTHER });
    expect(readBoard(forged)).toBeUndefined();
    expect(boardsOf([forged], CALL, AGENT)).toEqual([]);
  },
);

it("keeps a transcript off the board", () => {
  const message = dataMessage("voice-transcript", TRANSCRIPT);
  expect(readCall(message)).toBeUndefined();
  expect(boardsOf([message], CALL, AGENT)).toEqual([]);
});

it("goes by the signing key, not by who the relay names as the author", () => {
  const message = dataMessage("voice-board", BOARDS.mermaid, {
    signerId: OTHER,
  });
  expect(boardsOf([message], CALL, AGENT)).toEqual([]);
});

const withoutData = ({ messageData: _, ...message }: ChannelMessage) => message;

it("ignores other calls, other agents, forwards and what cannot be read", () => {
  const elsewhere = "0a1b2c3d-0000-4000-8000-00000000ca12";
  const messages = [
    dataMessage("voice-board", { ...BOARDS.mermaid, call: elsewhere }),
    dataMessage(
      "voice-board",
      { ...BOARDS.mermaid, agent: OTHER },
      { authorId: OTHER },
    ),
    dataMessage("voice-board", BOARDS.mermaid, {
      forward: { snapshot: {} as never, note: "" },
    }),
    dataMessage("voice-board", { ...BOARDS.mermaid, rev: 0 }),
    dataMessage("voice-board", BOARDS.mermaid, { messageData: "not JSON" }),
    withoutData(dataMessage("voice-board", BOARDS.mermaid)),
  ];
  expect(boardsOf(messages, CALL, AGENT)).toEqual([]);
});

it("orders by rev, and lets the later of two with one rev count", () => {
  const first = { ...BOARDS.mermaid, title: "first" };
  const found = boards(BOARDS.screen, first, {
    ...BOARDS.mermaid,
    title: "later",
  });
  expect(revs(found)).toEqual([1, 1, 5]);
  expect(found[1]?.title).toBe("later");
});

it("offers every drawing, and an empty board only while it is the newest", () => {
  const cleared = boards(BOARDS.mermaid, BOARDS.cleared);
  expect(revs(historyOf(cleared))).toEqual([1, 3]);
  const drawnAgain = boards(BOARDS.mermaid, BOARDS.cleared, BOARDS.screen);
  expect(revs(historyOf(drawnAgain))).toEqual([1, 5]);
});

it("shows the newest board until somebody holds another", () => {
  const history = boards(BOARDS.mermaid, BOARDS.openui);
  const [older, newest] = history;
  expect(chooseBoard(history, null)).toMatchObject({
    current: newest,
    previous: older,
    next: undefined,
  });
  expect(chooseBoard(history, older?.id ?? "")).toMatchObject({
    current: older,
    newest,
    previous: undefined,
    next: newest,
  });
  // A held board that is gone, such as a deleted one, holds nobody.
  expect(chooseBoard(history, "gone").current).toBe(newest);
  expect(chooseBoard([], null).current).toBeUndefined();
});

it("knows that an announced board is on its way", () => {
  const found = boards(BOARDS.mermaid);
  expect(isOnItsWay(found, { rev: 2 })).toBe(true);
  expect(isOnItsWay(found, { rev: 1 })).toBe(false);
  expect(isOnItsWay(found, undefined)).toBe(false);
  expect(isOnItsWay([], { rev: 1 })).toBe(true);
});
