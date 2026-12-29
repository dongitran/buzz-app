/** The signed headers this host attaches itself. The interface can never ask
 * for one of these kinds (see sign-policy.ts). */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { finalizeEvent } from "nostr-tools";
import { base64Json } from "./base64";

const HTTP_AUTH = 27235;
const BLOB_AUTH = 24242;
const now = () => Math.floor(Date.now() / 1000);

export function sha256Hex(data: string | Uint8Array): string {
  return bytesToHex(
    sha256(typeof data === "string" ? utf8ToBytes(data) : data),
  );
}

/** NIP-98 for one request: its URL, method and exact body. */
export function httpAuthorization(
  secret: Uint8Array,
  url: string,
  method: string,
  body?: string,
): string {
  const tags = [
    ["u", url],
    ["method", method],
    ...(body === undefined ? [] : [["payload", sha256Hex(body)]]),
    ["nonce", crypto.randomUUID()],
  ];
  const event = finalizeEvent(
    { kind: HTTP_AUTH, created_at: now(), content: "", tags },
    secret,
  );
  return `Nostr ${base64Json(event)}`;
}

/** Blossom authorization to read or store one blob on one server. */
export function blobAuthorization(
  secret: Uint8Array,
  action: "get" | "upload",
  server: URL,
  extra: readonly string[][] = [],
  lifetime = 60,
): string {
  const tags = [
    ["t", action],
    ["server", server.host],
    ["expiration", String(now() + lifetime)],
    ...extra,
  ];
  const content = action === "get" ? "Read media" : "Upload media";
  const event = finalizeEvent(
    { kind: BLOB_AUTH, created_at: now(), content, tags: [...tags] },
    secret,
  );
  return `Nostr ${base64Json(event)}`;
}
