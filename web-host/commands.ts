/** Every command the web host answers, in the native host's names. */
import { directoryCommands } from "./directory/commands";
import { followSignOut, identityCommands } from "./identity/commands";
import { browserRecords } from "./identity/records";
import { createVault, type Vault } from "./identity/vault";
import { eventCommands } from "./ipc/events";
import type { Commands } from "./ipc/types";
import { mediaCommands } from "./media/commands";
import { pairingCommands } from "./pairing/commands";
import { platformCommands } from "./platform/commands";
import { agentCommands } from "./relay/agent-commands";
import { channelCommands } from "./relay/channel-commands";
import { httpCommands } from "./relay/http-commands";
import { createReads } from "./relay/reads";
import { recordCommands } from "./relay/record-commands";
import { repoCommands } from "./relay/repo-commands";
import { signCommands } from "./relay/sign-commands";
import { socketCommands } from "./relay/socket-commands";
import { uploadCommands } from "./relay/upload";
import { voiceCommands } from "./voice/commands";

/** Verifying is pure, but a large backlog must not freeze the window. */
async function verify<T>(
  items: readonly T[],
  check: (item: T) => boolean,
): Promise<boolean[]> {
  const results: boolean[] = [];
  for (const [index, item] of items.entries()) {
    results.push(check(item));
    if (index % 32 === 31) await new Promise((done) => setTimeout(done));
  }
  return results;
}

export function webCommands(vault: Vault): Commands {
  const reads = createReads();
  return {
    ...eventCommands,
    ...identityCommands(vault),
    ...signCommands(vault, verify),
    ...httpCommands(vault, reads),
    ...channelCommands(vault),
    ...recordCommands(vault),
    ...agentCommands(vault, reads),
    ...repoCommands(vault),
    ...uploadCommands(vault),
    ...socketCommands,
    ...mediaCommands(vault),
    ...pairingCommands(vault),
    ...directoryCommands(vault),
    ...voiceCommands(vault),
    ...platformCommands,
  };
}

export function openVault(): Vault {
  followSignOut(() => location.replace(import.meta.env.BASE_URL));
  return createVault(browserRecords);
}
