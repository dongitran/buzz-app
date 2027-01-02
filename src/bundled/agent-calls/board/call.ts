/** What the card of a call says. */
import {
  type CallPayload,
  isGoingOn,
  readCall,
} from "../../../features/agent-calls/contracts";
import type { ChannelMessage } from "../../../features/relay/contracts";

const read = new WeakMap<ChannelMessage, CallPayload | null>();

/** The call of a message. A list asks about the same message again and again,
 * so each is read once. */
export function messageCall(message: ChannelMessage): CallPayload | undefined {
  let call = read.get(message);
  if (call === undefined) {
    call = readCall(message) ?? null;
    read.set(message, call);
  }
  return call ?? undefined;
}

export function cardState(call: CallPayload, now: number) {
  const going = isGoingOn(call, now);
  // A call that only went quiet has no end, and so no length.
  const length =
    call.state === "ended" && call.ended !== undefined
      ? Math.max(0, call.ended - call.started)
      : undefined;
  const people = going
    ? call.people.filter((person) => person.until == null)
    : call.people;
  return { going, length, people: people.map((person) => person.pubkey) };
}

/** Nothing was answered and nothing came of it: no question, no transcript,
 * no board and no topic. */
export const isUnanswered = (call: CallPayload): boolean =>
  call.state === "ended" &&
  !(call.turns || call.transcript || call.boards || call.topic);

const count = (n: number, unit: string) =>
  n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "";

export function lasted(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "less than a minute";
  return [
    count(Math.floor(minutes / 60), "hour"),
    count(minutes % 60, "minute"),
  ]
    .filter(Boolean)
    .join(" ");
}

export const listed = (names: readonly string[]): string =>
  new Intl.ListFormat("en").format(names);

/** The card in one sentence, for a screen reader, a list and a notification. */
export function cardSentence({
  agent,
  going,
  since,
  length,
  people,
  topic,
}: {
  agent: string;
  going: boolean;
  since: string;
  length: number | undefined;
  people: readonly string[];
  topic?: string | undefined;
}): string {
  const what = going
    ? `Call with ${agent}, going on since ${since}`
    : length === undefined
      ? `Call with ${agent} ended`
      : `Call with ${agent} ended after ${lasted(length)}`;
  const said = `${what}${people.length ? `, with ${listed(people)}` : ""}.`;
  return topic ? `${said} About: ${topic}` : said;
}
