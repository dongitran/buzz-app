/** What a call with an agent leaves in a channel, and what its window and its
 * board agree on. The service that holds the calls is described in
 * `web-host/README.md`; everything here arrives from outside and is checked. */
import { useSyncExternalStore } from "react";
import { z } from "zod";
import type { ChannelMessage } from "../relay/contracts";
import type { RelaySession } from "../relay/session";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const pubkey = z.string().regex(/^[0-9a-f]{64}$/);
const eventId = z.string().regex(/^[0-9a-f]{64}$/);
const callId = z.string().regex(UUID);
const seconds = z.number().int().nonnegative();

const callPayload = z.object({
  call: callId,
  agent: pubkey,
  state: z.enum(["live", "ended"]),
  started: seconds,
  /** The agent moves this on while the call lasts. */
  expires: seconds,
  ended: seconds.optional(),
  people: z
    .array(
      z.object({ pubkey, from: seconds, until: seconds.nullable().optional() }),
    )
    .max(50),
  transcript: eventId.optional(),
  /** What is left of a call, each written only where there is something. One
   * that is not as expected is left out, and the card stays. */
  boards: z.number().int().nonnegative().optional().catch(undefined),
  /** How many questions were answered. */
  turns: z.number().int().nonnegative().optional().catch(undefined),
  topic: z.string().max(80).optional().catch(undefined),
  recap: z.string().max(600).optional().catch(undefined),
  open: z.array(z.string().max(200)).max(3).optional().catch(undefined),
});
export type CallPayload = z.output<typeof callPayload>;

/** A clock that is off by more than this is the visitor's problem. */
const CLOCKS_DIFFER = 60;
/** Whether people are in this call now. A card whose agent went away without a
 * word still says `live`, but nobody has moved its `expires` on. */
export const isGoingOn = (call: CallPayload, now: number): boolean =>
  call.state === "live" && call.expires + CLOCKS_DIFFER > now;

export const BOARD_KINDS = [
  "mermaid",
  "openui",
  "sheet",
  "picture",
  "screen",
] as const;
const boardPayload = z.object({
  call: callId,
  agent: pubkey,
  rev: z.number().int().positive(),
  kind: z.enum(BOARD_KINDS),
  title: z.string().max(200),
  content: z.string().max(24_000),
  /** False once the agent has cleared the board; the message itself stays. */
  shown: z.boolean(),
  /** Where the content comes from, in words or as an address. */
  source: z.string().max(300).optional(),
  file: z.object({ name: z.string().max(200), sha256: eventId }).optional(),
  view: z
    .object({ sheet: z.string().max(100), range: z.string().max(20) })
    .optional(),
});
export type BoardPayload = z.output<typeof boardPayload>;

/** The payload of a message with this schema, if the agent that it names has
 * signed it. Anybody can write such a message about themselves, never about
 * another agent. */
function payloadOf<T extends { agent: string }>(
  message: ChannelMessage,
  schema: string,
  payload: z.ZodType<T>,
): T | undefined {
  if (!message.messageData || message.forward) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(message.messageData);
  } catch {
    return undefined;
  }
  const envelope = z
    .object({ schema: z.literal(schema), version: z.literal("1"), payload })
    .safeParse(data);
  if (!envelope.success) return undefined;
  const found = envelope.data.payload;
  return (message.signerId ?? message.authorId) === found.agent
    ? found
    : undefined;
}
export const readCall = (message: ChannelMessage): CallPayload | undefined =>
  payloadOf(message, "voice-call", callPayload);
export const readBoard = (message: ChannelMessage): BoardPayload | undefined =>
  payloadOf(message, "voice-board", boardPayload);

/** An agent that the visitor may call, and where. */
export type Place = Readonly<{
  /** Origin of the community: `https://`, without a slash at the end. */
  relay: string;
  channel: string;
  agent: Readonly<{ pubkey: string; name: string }>;
  /** The account of the agent has no quota left until then. */
  rests_until?: number | undefined;
  /** Only while a call with this agent goes on here, and who is in it. */
  call?: Readonly<{ started: number; people: readonly string[] }> | undefined;
}>;
const NOWHERE: readonly Place[] = [];
let places = NOWHERE;
let minutes: number | undefined;
/** The places of one channel, made once for each answer: a view reads them
 * through `useSyncExternalStore`, which needs the same list until something
 * has changed. */
let channels = new Map<string, readonly Place[]>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The window asks the service and keeps the answer here; the card of a call
 * reads it, because it offers `Join` only to those who may. */
export function keepPlaces(next: readonly Place[], minutesLeft?: number): void {
  places = next;
  minutes = minutesLeft;
  channels = new Map();
  for (const listener of listeners) listener();
}

/** Who can be called in a channel, each agent once. */
export function placesOf(
  relay: string | undefined,
  channel: string,
): readonly Place[] {
  const key = `${relay} ${channel}`;
  let found = channels.get(key);
  if (!found) {
    const here = new Map(
      places
        .filter((place) => place.relay === relay && place.channel === channel)
        .map((place) => [place.agent.pubkey, place]),
    );
    found = here.size ? [...here.values()] : NOWHERE;
    channels.set(key, found);
  }
  return found;
}

export function usePlaces(
  relay: string | undefined,
  channel: string,
): readonly Place[] {
  return useSyncExternalStore(subscribe, () => placesOf(relay, channel));
}

/** How many minutes of calls the person has left today, if known. */
export function useMinutesLeft(): number | undefined {
  return useSyncExternalStore(subscribe, () => minutes);
}

/** The panel of the call in a channel. A channel has one, whoever is called.
 * Opening it with an `agent` joins that one at once. */
export const callTarget = (channelId: string, agent?: string): string =>
  `buzz://agent-call/${channelId}${agent ? `?agent=${agent}` : ""}`;
export function parseCallTarget(
  target: string,
): { channelId: string; agent?: string | undefined } | undefined {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return undefined;
  }
  const channelId = url.pathname.slice(1);
  if (url.protocol !== "buzz:" || url.hostname !== "agent-call")
    return undefined;
  if (!UUID.test(channelId)) return undefined;
  const agent = pubkey.safeParse(url.searchParams.get("agent"));
  return { channelId, ...(agent.success && { agent: agent.data }) };
}

/** What one page made of the board, for the agent. */
export type BoardShown = Readonly<{
  rev: number;
  ok: boolean;
  /** What can be pointed at on it, at most 200 of them. */
  places?: readonly string[];
  /** Why it could not be drawn, at most 300 characters. */
  error?: string;
}>;
/** What the agent is talking about at this moment. `seen` has everything that
 * it has mentioned since it began to speak, this place included; the rest of
 * the board stays pale until then. Both null: show all of it as it is. */
export type BoardPointer = Readonly<{
  rev: number;
  target: string | null;
  seen: readonly string[] | null;
}>;
export type BoardProps = Readonly<{
  session: RelaySession;
  channelId: string;
  call: string;
  agent: Readonly<{ pubkey: string; name: string }>;
  /** The message that stands for the call; the boards are in its thread. Absent
   * until the agent has written it. */
  card?: string | undefined;
  /** The newest board that the agent has announced in the call: a hint to
   * read again, never the content. */
  announced?: Readonly<{ rev: number; message: string }> | undefined;
  pointer?: BoardPointer | undefined;
  onShown(result: BoardShown): void;
}>;
