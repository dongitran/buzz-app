import type { ChannelSummary } from "../../../features/relay/contracts";
import type { RelaySession } from "../../../features/relay/session";
import { formatPublicKey } from "../../../shared/identity/public-key";
import type { Assignable } from "./controller";

/** One `ensure` of profiles stays well under the cache's capacity. */
const PROFILE_BATCH = 500;
const READY_TIMEOUT_MS = 10_000;

/** Stream channels the viewer joined, the ones a board shows; not huddles,
 * which are temporary rooms. */
export const holdsTasks = (channel: ChannelSummary): boolean =>
  channel.channelType === "stream" &&
  !channel.huddle &&
  !channel.archived &&
  channel.viewerMembership?.joined === true;

export function findChannel(
  session: RelaySession,
  channelId: string,
): ChannelSummary | undefined {
  return (
    session.channels.list().channels.find((item) => item.id === channelId) ??
    session.channels.get?.(channelId)
  );
}

export const isMember = (channel: ChannelSummary, pubkey: string): boolean =>
  !!channel.members?.includes(pubkey);

export function listSettled(session: RelaySession): boolean {
  const { status } = session.channels.list();
  return status === "ready" || status === "error" || status === "unavailable";
}

/** Whether the list has loaded, and this channel's metadata with it: a roster
 * can arrive before the metadata that says what kind of channel it is. */
export const channelKnown = (
  session: RelaySession,
  channelId: string,
): boolean =>
  listSettled(session) && !findChannel(session, channelId)?.metadataPending;

/** Resolves once the channel is known, or after a while, when what is known
 * decides. */
export function channelReady(
  session: RelaySession,
  channelId: string,
): Promise<void> {
  if (channelKnown(session, channelId)) return Promise.resolve();
  const signal = AbortSignal.any([
    session.lifetimeSignal,
    AbortSignal.timeout(READY_TIMEOUT_MS),
  ]);
  return new Promise((resolve) => {
    let stop = () => {};
    const done = () => {
      stop();
      signal.removeEventListener("abort", done);
      resolve();
    };
    const check = () => {
      if (channelKnown(session, channelId)) done();
    };
    stop = session.channels.subscribeList(check, { traffic: false });
    signal.addEventListener("abort", done, { once: true });
    session.channels.ensureList();
    check();
  });
}

async function loadProfiles(
  session: RelaySession,
  pubkeys: readonly string[],
): Promise<void> {
  const ids = [...new Set(pubkeys)];
  const size = Math.min(
    PROFILE_BATCH,
    session.profiles.limit?.() ?? PROFILE_BATCH,
  );
  // "background" does not ask again about people found to have no profile.
  // A failed read only leaves short keys where names would be.
  for (let start = 0; start < ids.length; start += size)
    await session.profiles
      .ensure(ids.slice(start, start + size), "background")
      .catch(() => {});
}

/** Names as profiles give them, after loading them. */
export async function namesOf(
  session: RelaySession,
  pubkeys: readonly string[],
): Promise<(pubkey: string) => string> {
  await loadProfiles(session, pubkeys);
  const profiles = session.profiles.snapshot();
  return (pubkey) =>
    profiles.get(pubkey)?.name || formatPublicKey(pubkey) || "Someone";
}

export async function assignees(
  session: RelaySession,
  channelId: string,
): Promise<readonly Assignable[]> {
  await channelReady(session, channelId);
  const members = findChannel(session, channelId)?.members;
  if (!members) throw new Error("The channel's members are not loaded yet.");
  const name = await namesOf(session, members);
  const profiles = session.profiles.snapshot();
  return members
    .map((pubkey) => {
      const profile = profiles.get(pubkey);
      return {
        pubkey,
        name: name(pubkey),
        agent: !!profile?.isAgent,
        ...(profile?.ownerPubkey ? { ownerPubkey: profile.ownerPubkey } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
