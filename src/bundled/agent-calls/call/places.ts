/** Where the person can call an agent: asked once for each account, and again
 * when somebody opens a channel with an agent and the answer is old, or looks at
 * who can be called. Never on a timer, because every open page would then ask at
 * the same pace. */
import { keepPlaces, placesOf } from "../../../features/agent-calls/contracts";
import { askPlaces } from "./host";

const OLD_MS = 10 * 60_000;
/** An answer older than this is asked again before it is looked at closely:
 * who is in a call and the minutes that are left change quickly. */
const STALE_MS = 15_000;

export function createPlaces(ask = askPlaces, now = () => Date.now()) {
  let account: string | undefined;
  let askedAt = 0;

  async function read(viewer: string): Promise<void> {
    askedAt = now();
    const answer = await ask().catch(() => null);
    // The account can change while the service answers. Without an answer,
    // what is known stays on the screen.
    if (account === viewer && answer)
      keepPlaces(answer.places, answer.minutes_left);
  }

  return {
    /** The account that is signed in, if any. */
    signedIn(viewer: string | undefined): void {
      if (viewer === account) return;
      account = viewer;
      keepPlaces([]);
      if (viewer) void read(viewer);
    },
    /** Somebody opens this channel. */
    look(relay: string | undefined, channelId: string): void {
      if (!account || !placesOf(relay, channelId).length) return;
      if (now() - askedAt > OLD_MS) void read(account);
    },
    /** Somebody looks at who can be called. */
    refresh(): void {
      if (account && now() - askedAt > STALE_MS) void read(account);
    },
    forget(): void {
      account = undefined;
      keepPlaces([]);
    },
  };
}
export type PlaceBook = ReturnType<typeof createPlaces>;
