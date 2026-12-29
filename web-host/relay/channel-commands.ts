/** Channel commands and direct messages: each route admits one narrow shape,
 * checked by the same validators the app applies before asking. */
import { finalizeEvent, type Event } from "nostr-tools";
import {
  directMessageEvent,
  directMessageReceipt,
} from "../../browser-host/direct-messages.mjs";
import {
  isAdminAddition,
  validateMemberAdministrationTemplate,
} from "../../src/features/channel-members/administration-protocol";
import { validateDetailsTemplate } from "../../src/features/relay/channel-details-protocol";
import { validateLifecycleTemplate } from "../../src/features/relay/channel-lifecycle-protocol";
import { directMessageRefusal } from "../../src/features/relay/direct-message-policy";
import { validateArchiveRequestTemplate } from "../../src/features/relay/identity-archive-protocol";
import { field, list, optionalText, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { ownEvent } from "./admit";
import { communityOrigin } from "./community";
import { relayExchange } from "./http-commands";
import { eventTemplate, type EventTemplate } from "./sign-policy";

type Validate = (event: EventTemplate, viewer: string) => void;

const ROUTES: Readonly<Record<string, Validate>> = {
  "channel-details": (event) => validateDetailsTemplate(event),
  "channel-lifecycle": (event) => validateLifecycleTemplate(event),
  "identity-archive": (event) => validateArchiveRequestTemplate(event),
  "member-administration": (event, viewer) => {
    if (!isAdminAddition(event, viewer))
      validateMemberAdministrationTemplate(event, viewer);
  },
};

function route(args: unknown): Validate {
  const name = text(args, "route");
  const validate = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined;
  if (!validate) throw new Error("Invalid channel command");
  return validate;
}

function publish(origin: string, event: Event, secret: Uint8Array) {
  return relayExchange(
    { origin, path: "/events", method: "POST", body: JSON.stringify(event) },
    { secret, viewer: event.pubkey },
  );
}

export function channelCommands(vault: Vault): Commands {
  return {
    relay_channel_sign: async (args) => {
      communityOrigin(args);
      const validate = route(args);
      const template = eventTemplate(field(args, "event"));
      const { secret, viewer } = await vault.identity();
      validate(template, viewer);
      return finalizeEvent(template, secret);
    },
    relay_channel_publish: async (args) => {
      const origin = communityOrigin(args);
      const validate = route(args);
      const { secret, viewer } = await vault.identity();
      const event = ownEvent(field(args, "event"), viewer);
      validate(event, viewer);
      return publish(origin, event, secret);
    },
    relay_direct_message: async (args) => openDirectMessage(vault, args),
  };
}

async function openDirectMessage(vault: Vault, args: unknown): Promise<string> {
  const origin = communityOrigin(args);
  const { secret, viewer } = await vault.identity();
  const channel = optionalText(args, "channel");
  const history = optionalText(args, "history");
  const event = directMessageEvent(
    {
      pubkeys: list(args, "pubkeys"),
      ...(channel === undefined ? {} : { channel }),
      ...(history === undefined
        ? {}
        : { includeHistory: history === "include" ? true : history }),
    },
    viewer,
    secret,
  );
  const response = await publish(origin, event, secret);
  if (response.status !== 200)
    throw new Error(refusalText(channel !== undefined, response.body));
  return directMessageReceipt(response.body, event.id).channelId;
}

function refusalText(adding: boolean, body: string): string {
  let reason: unknown;
  try {
    reason = (JSON.parse(body) as { error?: unknown }).error;
  } catch {
    reason = undefined;
  }
  return directMessageRefusal(adding, reason);
}
