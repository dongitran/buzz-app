/** Who the people of a call are, as Buzz knows them. */
import { useProfiles } from "../../../features/relay/react";
import type { RelaySession } from "../../../features/relay/session";
import { avatarMedia } from "../../../shared/avatar-source";
import { formatPublicKey } from "../../../shared/identity/public-key";
import type { Agent } from "./host";
import { pubkeyOf } from "./live";

export type Face = Readonly<{
  name: string;
  picture: string | undefined;
  agent: boolean;
}>;
export type Faces = (identity: string) => Face;

export function useFaces(
  session: RelaySession,
  agent: Agent,
  identities: readonly string[],
): Faces {
  // A channel without an agent has no key to look up.
  const pubkeys = [agent.pubkey, ...identities.map(pubkeyOf)].filter(Boolean);
  const profiles = useProfiles(session.profiles, pubkeys);
  return (identity) => {
    const pubkey = pubkeyOf(identity);
    const isAgent = pubkey === agent.pubkey;
    const profile = profiles.get(pubkey);
    // The agent goes by the name that the service gives it, on every button.
    const name = isAgent ? agent.name : profile?.name;
    return {
      name: name || formatPublicKey(pubkey) || "Someone",
      picture: avatarMedia(profile?.picture, session.media),
      agent: isAgent,
    };
  };
}
