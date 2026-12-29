import type { Event } from "nostr-tools";

export function directMessageEvent(
  input: {
    pubkeys: unknown[];
    channel?: string;
    includeHistory?: unknown;
  },
  viewer: string,
  key: Uint8Array,
): Event;
export function directMessageReceipt(
  text: string,
  eventId: string,
): { channelId: string };
