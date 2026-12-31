/** What the app asks about agents. Agents that run on this computer are a
 * desktop feature, so the local library is empty here. */
import { schnorr } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  decodeAgentMemory,
  memoryFilter,
} from "../../browser-host/agent-memory.mjs";
import { field, optionalText, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { sha256Hex } from "./auth";
import { communityOrigin, socketAddress } from "./community";
import { relayExchange } from "./http-commands";
import { controlFrame, decodeFrame } from "./observer";
import type { Reads } from "./reads";

const DENIED = "MemoryDenied";
const HEX64 = /^[0-9a-f]{64}$/;

async function readMemories(vault: Vault, args: unknown, signal: AbortSignal) {
  const origin = communityOrigin(args);
  const agent = text(args, "agent");
  const slug = optionalText(args, "slug");
  const identity = await vault.identity();
  const filters = memoryFilter({ agent }, identity.viewer);
  const response = await relayExchange(
    {
      origin,
      path: "/query",
      method: "POST",
      body: JSON.stringify(filters),
      signal,
    },
    identity,
  );
  if (response.status === 401 || response.status === 403)
    throw new Error(DENIED);
  if (response.status !== 200) throw new Error("Memory read failed");
  const listing = await decodeAgentMemory(
    JSON.parse(response.body),
    identity.secret,
    identity.viewer,
    agent,
    signal,
  );
  if (slug === undefined) return listing;
  return {
    ...listing,
    entries: listing.entries.filter((entry) => entry.slug === slug),
  };
}

/** A signature proving to the person's own harness that they ask for its log.
 * It signs one fixed message, never a caller's digest. */
async function logProof(vault: Vault, args: unknown): Promise<string> {
  const origin = communityOrigin(args);
  const relay = socketAddress(origin);
  const target = field(args, "target") as Record<string, unknown> | undefined;
  const { id, pubkey, relayUrl, nonce } = target ?? {};
  const { secret, viewer } = await vault.identity();
  if (
    typeof pubkey !== "string" ||
    !HEX64.test(pubkey) ||
    pubkey === viewer ||
    relayUrl !== relay ||
    id !== `${pubkey}-${sha256Hex(relay)}` ||
    typeof nonce !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(nonce)
  )
    throw new Error("Log authorization unavailable");
  const message = `buzz-app:harness-log:v1:${id}:${pubkey}:${relay}:${nonce}`;
  return bytesToHex(schnorr.sign(sha256(utf8ToBytes(message)), secret));
}

export function agentCommands(vault: Vault, reads: Reads): Commands {
  return {
    relay_agent_library: () => ({ definitions: [], identities: [] }),
    // Like native: one answer per event, null for a frame that does not decode.
    relay_agent_observer_batch: async (args) => {
      const events = field(args, "events") as unknown[];
      const identity = await vault.identity();
      return events.map((event) => {
        try {
          return decodeFrame(event, identity);
        } catch {
          return null;
        }
      });
    },
    relay_agent_control: async (args) =>
      controlFrame(
        text(args, "agent"),
        field(args, "payload"),
        await vault.identity(),
      ),
    relay_agent_memories_read: (args) =>
      reads.run(
        text(args, "id"),
        (signal) => readMemories(vault, args, signal),
        () => {
          throw new Error("Memory read cancelled");
        },
      ),
    relay_agent_log_proof: (args) => logProof(vault, args),
  };
}
