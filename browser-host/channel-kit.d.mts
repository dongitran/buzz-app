export function prepareChannelKit(
  record: Record<string, unknown>,
  secret: Uint8Array,
  community: string,
): string;
export function admitChannelKit(
  event: unknown,
  secret: Uint8Array,
  community: string,
): unknown;
export function decodeChannelKit(
  events: unknown[],
  secret: Uint8Array,
  community: string,
): { eventId: string; record: unknown }[];
