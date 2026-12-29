import type { Event } from "nostr-tools";

export const READ_STATE_DECODE_BYTES: number;
export function decodeReadState(
  events: unknown[],
  secret: Uint8Array,
  maxEventBytes?: number,
): { eventId: string; blob: unknown }[];
export function signReadState(intent: unknown, secret: Uint8Array): Event;
export function decodeThreadFollows(
  events: unknown[],
  secret: Uint8Array,
  maxEventBytes?: number,
): { eventId: string; payload: unknown }[];
export function signThreadFollows(intent: unknown, secret: Uint8Array): Event;
