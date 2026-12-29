/** What may go to `POST /events` as is, mirroring the checks `relay_http`
 * makes in src-tauri/src/relay.rs before it forwards an event. */
import { verifyEvent, type Event, type VerifiedEvent } from "nostr-tools";
import { validChannelCommand } from "../../browser-host/channel-commands.mjs";
import { admitChannelKit } from "../../browser-host/channel-kit.mjs";
import {
  admitSidebar,
  isSidebarEvent,
} from "../../browser-host/sidebar-signing.mjs";
import type { Identity } from "../identity/vault";
import { record } from "../ipc/args";
import { admitReminder } from "./reminders";

const INVALID = "Invalid outgoing signature";
/** These go only through their own command, which checks their shape. */
const ELSEWHERE = new Set([9002, 9008, 9021, 9022, 9035, 9036, 41012]);

export function ownEvent(value: unknown, viewer: string): VerifiedEvent {
  const { id, pubkey, created_at, kind, tags, content, sig } = record(value);
  const event = { id, pubkey, created_at, kind, tags, content, sig } as Event;
  if (pubkey !== viewer || !verifyEvent(event)) throw new Error(INVALID);
  return event;
}

export function admitEvent(
  body: string,
  community: string,
  identity: Identity,
): void {
  const value = record(JSON.parse(body));
  const { kind } = value;
  if (typeof kind !== "number" || !Number.isInteger(kind))
    throw new Error("Invalid event kind");
  if (kind === 41010 || kind === 41011)
    throw new Error("Choose between one and eight other people.");
  if (ELSEWHERE.has(kind)) throw new Error(INVALID);
  if (kind === 30078) {
    const event = ownEvent(value, identity.viewer);
    if (isSidebarEvent(event)) admitSidebar(event, identity.secret);
    else admitChannelKit(event, identity.secret, community);
  }
  if (kind === 30300) admitReminder(ownEvent(value, identity.viewer), identity);
  if (kind === 9007) {
    const event = ownEvent(value, identity.viewer);
    if (!validChannelCommand(event))
      throw new Error("Agent enrollment or channel operation invalid");
  }
}
