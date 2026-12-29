/** The person's own encrypted records: sidebar, read state, thread follows
 * and reminders. Only their shapes cross this boundary, never a general
 * decrypt. */
import {
  decodeReadState,
  decodeThreadFollows,
  READ_STATE_DECODE_BYTES,
  signReadState,
  signThreadFollows,
} from "../../browser-host/read-state-records.mjs";
import {
  decodeSidebar,
  signSidebar,
} from "../../browser-host/sidebar-signing.mjs";
import { READ_STATE_EVENT_BYTES } from "../../src/features/relay/read-state-model";
import { field, integer, list, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { ownEvent } from "./admit";
import { communityOrigin } from "./community";
import { relayExchange } from "./http-commands";
import {
  decodeReminders,
  signReminder,
  signReminderDeletion,
} from "./reminders";

type Decode = typeof decodeReadState | typeof decodeThreadFollows;

/** Publishes one own record after reading it back, so the general writer can
 * never carry arbitrary kind 30078 data. */
async function publishRecord(vault: Vault, args: unknown, decode: Decode) {
  const origin = communityOrigin(args);
  const identity = await vault.identity();
  const event = ownEvent(field(args, "event"), identity.viewer);
  const body = JSON.stringify(event);
  if (body.length > READ_STATE_DECODE_BYTES)
    throw new Error("Invalid record event");
  const [row] = decode([event], identity.secret, READ_STATE_EVENT_BYTES);
  if (!row || ("payload" in row && row.payload === null))
    throw new Error("Invalid record event");
  return relayExchange(
    { origin, path: "/events", method: "POST", body },
    identity,
  );
}

/** Both functions check their input themselves; these only name it. */
type Records = Parameters<typeof decodeSidebar>[0];
type Coordinate = Parameters<typeof signSidebar>[0]["coordinate"];

function sidebarCommands(vault: Vault): Commands {
  return {
    relay_decode_sidebar: async (args) =>
      decodeSidebar(
        list(args, "events") as Records,
        (await vault.identity()).secret,
      ),
    relay_sign_sidebar: async (args) =>
      signSidebar(
        {
          coordinate: text(args, "coordinate") as Coordinate,
          payload: field(args, "payload"),
          createdAt: integer(args, "createdAt"),
        },
        (await vault.identity()).secret,
      ),
  };
}

function reminderCommands(vault: Vault): Commands {
  return {
    relay_decode_reminders: async (args) =>
      decodeReminders(list(args, "events"), await vault.identity()),
    relay_sign_reminder: async (args) =>
      signReminder(field(args, "intent"), await vault.identity()),
    relay_sign_reminder_deletion: async (args) =>
      signReminderDeletion(field(args, "intent"), await vault.identity()),
  };
}

export function recordCommands(vault: Vault): Commands {
  const secret = async (args: unknown) => {
    communityOrigin(args);
    return (await vault.identity()).secret;
  };
  return {
    ...sidebarCommands(vault),
    ...reminderCommands(vault),
    relay_decode_read_state: async (args) => {
      const key = await secret(args);
      return decodeReadState(list(args, "events"), key);
    },
    relay_sign_read_state: async (args) => {
      const key = await secret(args);
      return signReadState(field(args, "intent"), key);
    },
    relay_publish_read_state: (args) =>
      publishRecord(vault, args, decodeReadState),
    relay_decode_thread_follows: async (args) => {
      const key = await secret(args);
      return decodeThreadFollows(list(args, "events"), key);
    },
    relay_sign_thread_follows: async (args) => {
      const key = await secret(args);
      return signThreadFollows(field(args, "intent"), key);
    },
    relay_publish_thread_follows: (args) =>
      publishRecord(vault, args, decodeThreadFollows),
  };
}
