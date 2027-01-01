/** Where the person can call an agent: asked once for each account, and again
 * when somebody opens a channel with an agent and the answer is old. Never on a
 * timer, because every open page would then ask at the same pace. */
import { keepPlaces, placeOf } from "../../../features/agent-calls/contracts";
import { askPlaces } from "./host";

const OLD_MS = 10 * 60_000;

export function createPlaces(ask = askPlaces, now = () => Date.now()) {
  let account: string | undefined;
  let askedAt = 0;

  async function read(viewer: string): Promise<void> {
    askedAt = now();
    const answer = await ask().catch(() => null);
    // The account can change while the service answers.
    if (account === viewer) keepPlaces(answer?.places ?? []);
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
      if (!account || !placeOf(relay, channelId)) return;
      if (now() - askedAt > OLD_MS) void read(account);
    },
    forget(): void {
      account = undefined;
      keepPlaces([]);
    },
  };
}
export type PlaceBook = ReturnType<typeof createPlaces>;
