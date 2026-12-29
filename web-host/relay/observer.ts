/** NIP-AO frames between the person and their agents: live telemetry read,
 * and the one control frame the desktop sends, stopping a turn. */
import { finalizeEvent, nip44, verifyEvent, type Event } from "nostr-tools";
import type { Identity } from "../identity/vault";
import { record } from "../ipc/args";

const OBSERVER_KIND = 24200;
const HEX64 = /^[0-9a-f]{64}$/;
const INVALID = "Invalid observer envelope";
const now = () => Math.floor(Date.now() / 1000);

function exactTag(event: Event, name: string, value: string): boolean {
  const tags = event.tags.filter((tag) => tag[0] === name);
  return tags.length === 1 && tags[0]?.length === 2 && tags[0][1] === value;
}

function admit(event: Event, viewer: string): void {
  const age = now() - event.created_at;
  if (
    event.kind !== OBSERVER_KIND ||
    !exactTag(event, "p", viewer) ||
    !exactTag(event, "agent", event.pubkey) ||
    !exactTag(event, "frame", "telemetry") ||
    age < -300 ||
    age > 300 ||
    event.content.length < 132 ||
    event.content.length > 87472 ||
    !verifyEvent(event)
  )
    throw new Error(INVALID);
}

export function decodeFrame(value: unknown, identity: Identity) {
  const { id, pubkey, created_at, kind, tags, content, sig } = record(value);
  const event = { id, pubkey, created_at, kind, tags, content, sig } as Event;
  admit(event, identity.viewer);
  const key = nip44.v2.utils.getConversationKey(identity.secret, event.pubkey);
  const plaintext = nip44.v2.decrypt(event.content, key);
  if (new TextEncoder().encode(plaintext).length > 65535)
    throw new Error("Invalid observer frame");
  JSON.parse(plaintext);
  return {
    id: event.id,
    agent: event.pubkey,
    createdAt: event.created_at,
    plaintext,
  };
}

/** Asks one of the person's agents to stop its turn: NIP-AO `cancel_turn`, or
 * `cancel_thread_turn` naming a thread. Unknown fields are refused. */
export function controlFrame(
  agent: string,
  value: unknown,
  identity: Identity,
) {
  const { type, channelId, threadRootId, requestId, ...rest } = record(value);
  const thread = typeof threadRootId === "string" && HEX64.test(threadRootId);
  const target =
    (type === "cancel_turn" && threadRootId === undefined) ||
    (type === "cancel_thread_turn" && thread);
  if (
    Object.keys(rest).length ||
    !target ||
    !HEX64.test(agent) ||
    agent === identity.viewer ||
    typeof channelId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(channelId) ||
    typeof requestId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(requestId)
  )
    throw new Error("Invalid agent control");
  const body = {
    type,
    channelId,
    requestId,
    ...(thread ? { threadRootId } : {}),
  };
  const key = nip44.v2.utils.getConversationKey(identity.secret, agent);
  return finalizeEvent(
    {
      kind: OBSERVER_KIND,
      created_at: now(),
      content: nip44.v2.encrypt(JSON.stringify(body), key),
      tags: [
        ["p", agent],
        ["agent", agent],
        ["frame", "control"],
      ],
    },
    identity.secret,
  );
}
