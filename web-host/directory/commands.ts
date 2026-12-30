/** The communities that a directory served beside the page lists for the
 * person's key. Most deployments have none, and then this address answers
 * anything, often the page itself: only a well-formed answer counts. */
import { z } from "zod";
import type { Vault } from "../identity/vault";
import type { Commands } from "../ipc/types";
import { httpAuthorization } from "../relay/auth";

const DOCUMENT = "__buzz-communities";
const ANSWER = z.object({ communities: z.array(z.string()).max(500) });
/** The first visit of all can wait some seconds for the directory's reads. */
const WAIT_MS = 15_000;

async function listedFor(secret: Uint8Array): Promise<string[] | null> {
  const url = new URL(import.meta.env.BASE_URL + DOCUMENT, location.origin)
    .href;
  try {
    const response = await fetch(url, {
      headers: { Authorization: httpAuthorization(secret, url, "GET") },
      cache: "no-store",
      // The signature is for this origin and must not follow a redirect.
      redirect: "error",
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (response.status !== 200) return null;
    const answer = ANSWER.safeParse(await response.json());
    return answer.success ? answer.data.communities : null;
  } catch {
    // No network, or a page where the directory's JSON would be.
    return null;
  }
}

export function directoryCommands(vault: Vault): Commands {
  return {
    community_directory: async () => listedFor((await vault.identity()).secret),
  };
}
