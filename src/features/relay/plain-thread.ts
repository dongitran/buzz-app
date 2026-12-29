import type { ReadFilter, RelayEvent } from "./events";

/** Whether a session's relay has signed the bounds of a thread window. One that
 * has serves windows, so it is never read another way. */
export type ThreadWindowSupport = { served: boolean };

/** The most replies read at once. A thread holding this many is shown as partly
 * loaded. */
export const PLAIN_THREAD_LIMIT = 500;
/** Edits, reactions, deletions and nested reply summaries of a row. */
const OVERLAY_KINDS = [5, 7, 9005, 40003, 39005];
/** What takes back an edit or a reaction. */
const REMOVAL_KINDS = [5, 9005];

/** A thread read with ordinary queries, for a relay that answers a thread window
 * request without serving one: its replies, what changes them or the root, and
 * what takes those changes back. `undefined` when the relay no longer serves the
 * root beside them, as after access ends: no replies would prove nothing. */
export async function readPlainThread(
  read: (filters: readonly ReadFilter[]) => Promise<readonly RelayEvent[]>,
  channelId: string,
  rootId: string,
  kinds: readonly number[],
): Promise<{ rows: readonly RelayEvent[]; truncated: boolean } | undefined> {
  const served = await read([
    { ids: [rootId], "#h": [channelId], limit: 1 },
    {
      kinds: [...kinds],
      "#h": [channelId],
      "#e": [rootId],
      limit: PLAIN_THREAD_LIMIT,
    },
  ]);
  if (!served.some((event) => event.id === rootId)) return;
  const replies = served.filter((event) => event.id !== rootId);
  const overlays = await read([
    {
      kinds: OVERLAY_KINDS,
      "#e": [rootId, ...replies.map((event) => event.id)],
      limit: PLAIN_THREAD_LIMIT,
    },
  ]);
  const removals = overlays.length
    ? await read([
        {
          kinds: REMOVAL_KINDS,
          "#e": overlays.map((event) => event.id),
          limit: PLAIN_THREAD_LIMIT,
        },
      ])
    : [];
  return {
    rows: [...replies, ...overlays, ...removals],
    truncated: replies.length >= PLAIN_THREAD_LIMIT,
  };
}
