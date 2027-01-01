import { createContext, useContext } from "react";
import { useIdentityNames } from "../../../features/identity-names/react";
import { useProfiles } from "../../../features/relay/react";
import type { RelaySession } from "../../../features/relay/session";
import { avatarMedia } from "../../../shared/avatar-source";
import { formatPublicKey } from "../../../shared/identity/public-key";

/** The session names and pictures come from; the entry points provide it. */
export const PeopleSession = createContext<RelaySession | undefined>(undefined);

export type People = Readonly<{
  name(pubkey: string): string;
  picture(pubkey: string): string | undefined;
}>;

export function usePeople(pubkeys: readonly string[]): People {
  const session = useContext(PeopleSession);
  const profiles = useProfiles(session?.profiles, pubkeys);
  const resolve = useIdentityNames(session?.names);
  return {
    name: (pubkey) =>
      resolve(
        pubkey,
        profiles.get(pubkey)?.name || formatPublicKey(pubkey) || "Someone",
      ),
    picture: (pubkey) =>
      avatarMedia(profiles.get(pubkey)?.picture, session?.media),
  };
}
