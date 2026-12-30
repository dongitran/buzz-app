import { useEffect, useSyncExternalStore } from "react";
import { addListedCommunities } from "./directory";
import type { Communities } from "./service";

/** Once per app open and key, adds what the deployment's directory lists. */
export function DirectoryCommunities({
  communities,
}: {
  communities: Communities;
}) {
  const viewer = useSyncExternalStore(communities.subscribe, () => {
    const { status, relayAvailable, viewer } = communities.snapshot();
    return status === "ready" && relayAvailable ? viewer : undefined;
  });
  useEffect(() => {
    if (!viewer) return;
    addListedCommunities(communities, viewer).catch(() => {
      // Nothing was added, and the next time the app opens asks again.
    });
  }, [communities, viewer]);
  return null;
}
