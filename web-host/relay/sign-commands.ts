/** Commands that sign or verify events. Each signs only its own shape. */
import { schnorr } from "@noble/curves/secp256k1.js";
import { hexToBytes } from "@noble/hashes/utils.js";
import { type Event, finalizeEvent, getEventHash } from "nostr-tools";
import {
  admitChannelKit,
  decodeChannelKit,
  prepareChannelKit,
} from "../../browser-host/channel-kit.mjs";
import { field, list, record } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { communityOrigin } from "./community";
import { eventTemplate, signTemplate } from "./sign-policy";

export type Claim = Readonly<{ id: string; pubkey: string; sig: string }>;

export function verifyClaim({ id, pubkey, sig }: Claim): boolean {
  try {
    return schnorr.verify(hexToBytes(sig), hexToBytes(id), hexToBytes(pubkey));
  } catch {
    return false;
  }
}

/** A relay event is genuine only if its ID hashes what it says and its author
 * signed that ID. Desktop checks both natively. */
export function verifyEventClaim(event: Event): boolean {
  try {
    return getEventHash(event) === event.id && verifyClaim(event);
  } catch {
    return false;
  }
}

export function signCommands(
  vault: Vault,
  verify: <T>(
    items: readonly T[],
    check: (item: T) => boolean,
  ) => Promise<boolean[]>,
): Commands {
  return {
    relay_sign: async (args) => {
      const origin = communityOrigin(args);
      const template = eventTemplate(field(args, "event"));
      const { secret, viewer } = await vault.identity();
      return signTemplate(origin, template, secret, viewer);
    },
    relay_kit_sign: async (args) => {
      const origin = communityOrigin(args);
      const template = eventTemplate(field(args, "event"));
      const { secret } = await vault.identity();
      admitChannelKit(template, secret, origin);
      return finalizeEvent(template, secret);
    },
    relay_kit_prepare: async (args) => {
      const origin = communityOrigin(args);
      const { secret } = await vault.identity();
      return prepareChannelKit(record(field(args, "record")), secret, origin);
    },
    relay_kit_decode: async (args) => {
      const origin = communityOrigin(args);
      const { secret } = await vault.identity();
      return decodeChannelKit(list(args, "events"), secret, origin);
    },
    relay_verify_signatures: (args) =>
      verify(list(args, "claims") as Claim[], verifyClaim),
    relay_verify_events: (args) =>
      verify(list(args, "events") as Event[], verifyEventClaim),
  };
}
