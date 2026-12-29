import type { EventData, ReadFilter } from "./events";
import type { OutgoingEvent } from "./outbox";

/** Message rows and reactions: what a view shows from this device's own copy. */
const SHOWN_KINDS = [7, 9, 40002, 40008];
/** One read's ids, well within the 500 entries a relay returns for a filter. */
const BATCH = 200;

/** Forgets confirmed local writes the relay no longer holds. A view shows such
 * a copy whenever no read returns the event, so one deleted on another device
 * while this one was closed would otherwise stay for good: later reads leave it
 * out, and its deletion is older than any live replay. Only the relay's answer
 * counts, so a failed read forgets nothing. */
export async function forgetDeletedWrites(
  restored: readonly OutgoingEvent[],
  query: (filters: readonly ReadFilter[]) => Promise<readonly EventData[]>,
  forget: (id: string) => Promise<void>,
): Promise<void> {
  const ids = restored
    .filter(
      ({ event, delivery }) =>
        (delivery === "seen" || delivery === "accepted") &&
        SHOWN_KINDS.includes(event.kind),
    )
    .map(({ event }) => event.id);
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH);
    const events = await query([
      {
        ids: batch,
        kinds: SHOWN_KINDS,
        limit: batch.length,
        // A lagging replica must not read a recent send as deleted.
        consistency: "strong",
      },
    ]);
    const held = new Set(events.map(({ id }) => id));
    for (const id of batch) if (!held.has(id)) await forget(id);
  }
}
