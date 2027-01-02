// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepPlaces } from "../../../features/agent-calls/contracts";
import type { Profile } from "../../../features/relay/contracts";
import type { RelayData } from "../../../features/relay/service";
import { CallCard } from "./CallCard";
import { messageCall } from "./call";
import { cardPreviews } from "./preview";
import {
  AGENT,
  ANN,
  BEN,
  CHANNEL,
  dataMessage,
  ENDED,
  LIVE,
  STARTED,
} from "./testing";

const ORIGIN = "https://relay.example.org";
const NAMES = new Map<string, Profile>(
  [
    [AGENT, "Bee"],
    [ANN, "Ann"],
    [BEN, "Ben"],
  ].map(([pubkey = "", name = ""]) => [pubkey, { name } as Profile]),
);
const connection = {
  status: "ready",
  scope: "here",
  origin: ORIGIN,
  session: {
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

const place = (agent = AGENT) => ({
  relay: ORIGIN,
  channel: CHANNEL,
  agent: { pubkey: agent, name: "Bee" },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime((STARTED + 100) * 1000);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  keepPlaces([]);
});

function show(
  payload: object,
  canOpen: (target: string) => boolean = () => true,
) {
  const message = dataMessage("voice-call", payload);
  const open = vi.fn<(target: string) => boolean>(() => true);
  render(
    <CallCard message={message} relay={relay} open={open} canOpen={canOpen} />,
  );
  return { message, open };
}

const join = () => screen.queryByRole("button", { name: "Join" });
const card = () => screen.getByRole("article");

it("says who is in a call that is going on, and since when", () => {
  show(LIVE);
  // Ben has left, and is not named.
  expect(card()).toHaveAccessibleName(
    /^Call with Bee, going on since .+, with Ann\.$/,
  );
  expect(screen.getByText(/^In progress since /)).toBeInTheDocument();
});

it("says how long a call has lasted and who was there", () => {
  show(ENDED);
  expect(card()).toHaveAccessibleName(
    "Call with Bee ended after 12 minutes, with Ann and Ben.",
  );
  expect(screen.getByText("Ended · 12 minutes")).toBeInTheDocument();
  expect(join()).toBeNull();
});

it("says that a call ended, without a length, once it expires on screen", () => {
  keepPlaces([place()]);
  show(LIVE);
  expect(join()).not.toBeNull();
  // A minute of slack for clocks that differ.
  act(() => vi.advanceTimersByTime(259_000));
  expect(join()).not.toBeNull();
  act(() => vi.advanceTimersByTime(3000));
  expect(card()).toHaveAccessibleName("Call with Bee ended, with Ann and Ben.");
  expect(screen.getByText("Call ended")).toBeInTheDocument();
  expect(join()).toBeNull();
});

it("offers Join only to somebody who may call there", () => {
  const { open } = show(LIVE);
  expect(join()).toBeNull();
  act(() => keepPlaces([place(BEN)]));
  expect(join()).toBeNull();
  // Where several can be called, the card joins the agent that it is about.
  act(() => keepPlaces([place(BEN), place()]));
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(open).toHaveBeenCalledWith(
    `buzz://agent-call/${CHANNEL}?agent=${AGENT}`,
  );
});

it("offers no Join in an app that has no calls, and still opens the board", () => {
  keepPlaces([place()]);
  const { message, open } = show(LIVE, (target) =>
    target.startsWith("buzz://agent-call-board/"),
  );
  expect(join()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open board" }));
  expect(open).toHaveBeenCalledWith(
    `buzz://agent-call-board/${CHANNEL}?card=${message.id}`,
  );
});

it("writes a line for lists once the card has been read", () => {
  const previews = cardPreviews(relay);
  const message = dataMessage("voice-call", ENDED);
  const source = {
    scope: "here",
    messageId: message.id,
    channelId: CHANNEL,
    authorId: AGENT,
    content: message.content,
  };
  expect(previews.preview.text(source)).toBeUndefined();
  const call = messageCall(message);
  if (!call) throw new Error("The card was not read");
  previews.read(message, call);
  expect(previews.preview.text(source)).toBe(
    "Call with Bee ended after 12 minutes, with Ann and Ben.",
  );
  // An edit that no card has read, and another community: the message's text.
  expect(previews.preview.text({ ...source, content: "new" })).toBeUndefined();
  expect(previews.preview.text({ ...source, scope: "there" })).toBeUndefined();
});

const transcript = () => screen.queryByRole("button", { name: "Transcript" });
const openBoard = () => screen.queryByRole("button", { name: "Open board" });

it("says what a call was about and what is still open", () => {
  const { message, open } = show({
    ...ENDED,
    turns: 3,
    boards: 2,
    topic: "Sign-in page",
    recap: "A session lasts 30 days.",
    open: ["Sign in with a code as well?"],
  });
  expect(card()).toHaveAccessibleName(/ About: Sign-in page$/);
  expect(screen.getByText("Sign-in page")).toBeInTheDocument();
  expect(screen.getByText("Bee · Ended · 12 minutes")).toBeInTheDocument();
  expect(screen.getByText("A session lasts 30 days.")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Still open" })).toHaveTextContent(
    "Sign in with a code as well?",
  );
  expect(openBoard()).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Transcript" }));
  expect(open).toHaveBeenCalledWith(
    `buzz://message?channel=${CHANNEL}&id=${ENDED.transcript}&thread=${message.id}`,
  );
});

it("offers no board after a call that has none", () => {
  show(ENDED);
  expect(transcript()).not.toBeNull();
  expect(openBoard()).toBeNull();
});

it("shows a call in which nobody was answered as one small line", () => {
  show({ ...ENDED, transcript: undefined });
  expect(card()).toHaveTextContent("Call with Bee · 12 minutes");
  expect(card()).not.toHaveTextContent("Ann");
  expect(screen.queryByRole("button")).toBeNull();
});

it("says that a call is ending once nobody is in it", () => {
  const gone = LIVE.people.map((person) => ({
    ...person,
    until: STARTED + 90,
  }));
  show({ ...LIVE, people: gone });
  expect(screen.getByText("Ending…")).toBeInTheDocument();
});

it("keeps the card when what is left of the call is not as expected", () => {
  show({ ...ENDED, topic: "x".repeat(81), boards: -1, open: ["a", 1] });
  expect(screen.getByText("Call with Bee")).toBeInTheDocument();
  expect(screen.getByText("Ended · 12 minutes")).toBeInTheDocument();
});
