/** `relay_http`: the relay requests the interface may make, signed here. */
import { optionalText, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Identity, Vault } from "../identity/vault";
import { admitEvent } from "./admit";
import { joinResponses, splitFilters } from "./batch";
import { communityOrigin } from "./community";
import { maxFilters } from "./info";
import { allowedRequest, cancellableRead, signedRequest } from "./paths";
import type { Reads } from "./reads";
import { reportRefusal } from "./refusal";
import { MAX_BODY, type RelayResponse, send } from "./send";

const CANCELLED: RelayResponse = { status: 499, headers: {}, body: "" };

export type RelayCall = Readonly<{
  origin: string;
  path: string;
  method: "GET" | "POST";
  body?: string | undefined;
  signal?: AbortSignal;
}>;

/** Sends an already admitted request, in parts if the relay requires it, and
 * reports a community's refusal of the signed-in key. */
export async function relayExchange(
  call: RelayCall,
  identity: Identity | undefined,
): Promise<RelayResponse> {
  const { origin, path, method, body, signal } = call;
  const one = (part?: string) =>
    send({
      url: `${origin}${path}`,
      method,
      body: part,
      secret: identity?.secret,
      signal,
    });
  let parts: string[] | undefined;
  if (path === "/query" && body !== undefined) {
    const max = await maxFilters(origin);
    parts = max === undefined ? undefined : splitFilters(body, max);
  }
  const response = parts
    ? joinResponses(await Promise.all(parts.map((part) => one(part))))
    : await one(body);
  if (identity) reportRefusal(origin, response);
  return response;
}

function readRequest(args: unknown): RelayCall {
  const origin = communityOrigin(args);
  const path = text(args, "path");
  const method = text(args, "method");
  const body = optionalText(args, "body");
  if (!allowedRequest(method, path))
    throw new Error("Unsupported relay request");
  if (
    (body !== undefined && body.length > MAX_BODY) ||
    (method === "POST") !== (body !== undefined)
  )
    throw new Error("Invalid relay request body");
  return { origin, path, method: method as "GET" | "POST", body };
}

export function httpCommands(vault: Vault, reads: Reads): Commands {
  async function relayHttp(args: unknown): Promise<RelayResponse> {
    const call = readRequest(args);
    const id = optionalText(args, "id");
    if (id && !cancellableRead(call.method, call.path))
      throw new Error("Relay writes cannot be cancelled");
    const identity = signedRequest(call.method, call.path)
      ? await vault.identity()
      : undefined;
    if (call.path === "/events" && identity && call.body !== undefined)
      admitEvent(call.body, call.origin, identity);
    if (!id) return relayExchange(call, identity);
    return reads.run(
      id,
      (signal) => relayExchange({ ...call, signal }, identity),
      () => CANCELLED,
    );
  }
  return {
    relay_http: relayHttp,
    relay_http_cancel: (args) => reads.cancel(text(args, "id")),
  };
}
