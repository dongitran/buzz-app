/** The rows of the list of agents: what the app knows about whom the service
 * says can be called. */
import { useCallback, useState, useSyncExternalStore } from "react";
import type { Place } from "../../../features/agent-calls/contracts";
import { knownAgentPubkeys } from "../../../features/agents/known";
import { useAgentChoices } from "../../../features/agents/use-choices";
import {
  agentOwnerLabel,
  knownOwnerName,
} from "../../../features/profiles/owner-label";
import { useProfiles } from "../../../features/relay/react";
import type { RelaySession } from "../../../features/relay/session";
import { avatarMedia } from "../../../shared/avatar-source";
import { formatPublicKey } from "../../../shared/identity/public-key";
import { type Group, inCall, keyOf, type Row, sorted } from "./agents";

/** The verified owners of these agents, in their order. The app checks the
 * owner's signature in an agent's profile and says when it has: a name or a
 * claim alone never makes an agent somebody's. */
function useOwners(
  session: RelaySession,
  agents: readonly string[],
): readonly string[] {
  const read = () =>
    agents.map((key) => session.profiles.owner?.(key) ?? "").join(":");
  return useSyncExternalStore(session.profiles.subscribe, read, read).split(
    ":",
  );
}

/** The members of the channel, as its roster lists them. */
function useMembers(
  session: RelaySession,
  channelId: string,
): readonly string[] | undefined {
  const read = useCallback(
    () =>
      session.channels.list().channels.find((item) => item.id === channelId)
        ?.members,
    [session, channelId],
  );
  return useSyncExternalStore(session.channels.subscribeList, read, read);
}

/** The list does not jump while it is open: what it has shown stays where it
 * is, and what is new comes after it. */
function useSteady(rows: readonly Row[]): Row[] {
  const [seen] = useState(
    () => new Map<string, { group: Group; at: number }>(),
  );
  for (const row of sorted(rows))
    if (!seen.has(keyOf(row)))
      seen.set(keyOf(row), { group: row.group, at: seen.size });
  const at = (row: Row) => seen.get(keyOf(row))?.at ?? 0;
  return rows
    .map((row) => ({ ...row, group: seen.get(keyOf(row))?.group ?? row.group }))
    .sort((a, b) => at(a) - at(b));
}

export function useAgentRows(
  session: RelaySession,
  places: readonly Place[],
  viewer: string,
  channelId: string,
) {
  const agents = places.map((place) => place.agent.pubkey);
  const owners = useOwners(session, agents);
  const members = useMembers(session, channelId) ?? [];
  const inCalls = places.flatMap((place) => place.call?.people ?? []);
  const profiles = useProfiles(
    session.profiles,
    [...agents, ...owners, ...inCalls, ...members].filter(Boolean),
  );
  const known = knownAgentPubkeys(profiles, useAgentChoices(session));
  const rows = places.map((place, index): Row => {
    const owner = owners[index];
    const name = owner
      ? (knownOwnerName(profiles.get(owner)) ?? formatPublicKey(owner))
      : undefined;
    return {
      place,
      group: owner && owner === viewer ? "yours" : "others",
      owner: owner && name ? agentOwnerLabel(owner, viewer, name) : undefined,
    };
  });
  return {
    rows: useSteady(rows),
    /** Agents of the channel that the service does not offer to call. */
    silent: members.filter(
      (key) => key !== viewer && known.has(key) && !agents.includes(key),
    ).length,
    picture: (pubkey: string) =>
      avatarMedia(profiles.get(pubkey)?.picture, session.media),
    /** What the agent says it is good at. */
    about: (pubkey: string) =>
      profiles.get(pubkey)?.about?.trim().replace(/\s+/g, " ") || undefined,
    inCall: (people: readonly string[]) =>
      inCall(people, viewer, (key) => knownOwnerName(profiles.get(key))),
  };
}
