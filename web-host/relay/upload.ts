/** `relay_upload_*`: the file arrives in chunks, is hashed, and goes to the
 * community's `PUT /upload` with a Blossom authorization signed here. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { UPLOAD_MAX_BYTES } from "../../src/features/relay/attachments";
import { channelSender } from "../ipc/callbacks";
import type { Preparation } from "../media/convert";
import type { Commands, InvokeOptions } from "../ipc/types";
import { integer, text } from "../ipc/args";
import type { Vault } from "../identity/vault";
import { blobAuthorization } from "./auth";
import { communityOrigin } from "./community";
import type { RelayResponse } from "./send";

const MAX_CHUNK = 64 * 1024;
const UPLOAD_LIFETIME_S = 60;
const INVALID_ID = "Invalid upload ID";

export type Put = (request: {
  url: string;
  headers: Record<string, string>;
  body: Blob;
  signal: AbortSignal;
  progress?: (sent: number) => void;
}) => Promise<RelayResponse>;

export type Convert = (
  kind: Preparation,
  source: Blob,
  signal: AbortSignal,
) => Promise<Blob>;
export type Transport = Readonly<{ put: Put; convert: Convert }>;

/** The converter and its codecs load only when a file needs them. */
const browserConvert: Convert = async (kind, source, signal) =>
  (await import("../media/convert")).convert(kind, source, signal);

type Spool = {
  size: number;
  received: number;
  parts: Uint8Array<ArrayBuffer>[];
  abort: AbortController;
};

/** `XMLHttpRequest`, since `fetch` reports no upload progress. */
export const browserPut: Put = ({ url, headers, body, signal, progress }) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers))
      request.setRequestHeader(name, value);
    if (progress) request.upload.onprogress = (event) => progress(event.loaded);
    const failed = () => reject(new Error("Upload did not finish"));
    request.onerror = failed;
    request.onabort = failed;
    request.onload = () => {
      const type = request.getResponseHeader("content-type");
      resolve({
        status: request.status,
        headers: type ? { "content-type": type } : {},
        body: request.responseText,
      });
    };
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body);
  });

function uploadId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(value))
    throw new Error(INVALID_ID);
  return value;
}

/** A browser may lack the codec native ffmpeg has. */
function unprepared(kind: string): RelayResponse {
  const code = kind === "image" ? "image" : kind === "video" ? "video" : "type";
  return {
    status: 415,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  };
}

const MIME = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/;

/** The bytes to send: as received, or converted as the app asked. */
async function payload(
  spool: Spool,
  headers: Readonly<Record<string, string>>,
  convert: Convert,
): Promise<Blob | RelayResponse> {
  const preparation = headers["x-buzz-preparation"];
  if (!preparation) {
    const requested = headers["x-buzz-content-type"] ?? "";
    const type = MIME.test(requested) ? requested : "application/octet-stream";
    return new Blob(spool.parts, { type });
  }
  const [kind = ""] = preparation.split(":");
  if (kind !== "voice" && kind !== "video" && kind !== "image")
    return unprepared(kind);
  try {
    return await convert(kind, new Blob(spool.parts), spool.abort.signal);
  } catch {
    spool.abort.signal.throwIfAborted();
    return unprepared(kind);
  }
}

async function hash(blob: Blob): Promise<string> {
  const digest = sha256.create();
  // Reading in chunks keeps a large file out of one buffer.
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return bytesToHex(digest.digest());
    digest.update(value);
  }
}

async function transfer(
  vault: Vault,
  { put, convert }: Transport,
  spool: Spool,
  headers: Readonly<Record<string, string>>,
): Promise<RelayResponse> {
  const origin = communityOrigin({ community: headers["x-buzz-community"] });
  const body = await payload(spool, headers, convert);
  if (!(body instanceof Blob)) return body;
  const digest = await hash(body);
  const usage = headers["x-buzz-upload-usage"];
  const url = new URL("/upload", origin);
  const { secret } = await vault.identity();
  const authorization = blobAuthorization(
    secret,
    "upload",
    url,
    [
      ["x", digest],
      ...(usage && ["emoji", "attachment", "avatar"].includes(usage)
        ? [["usage", usage]]
        : []),
    ],
    UPLOAD_LIFETIME_S,
  );
  const report = channelSender(headers["x-buzz-upload-progress"]);
  return put({
    url: url.href,
    headers: { authorization, "content-type": body.type, "x-sha-256": digest },
    body,
    signal: spool.abort.signal,
    ...(report
      ? { progress: (sent: number) => report({ sent, total: body.size }) }
      : {}),
  });
}

export function uploadCommands(
  vault: Vault,
  transport: Transport = { put: browserPut, convert: browserConvert },
): Commands {
  const spools = new Map<string, Spool>();
  const take = (options: InvokeOptions) => {
    const id = uploadId(options.headers?.["x-buzz-upload-id"]);
    const spool = spools.get(id);
    if (!spool) throw new Error(INVALID_ID);
    return { id, spool };
  };
  return {
    relay_upload_begin: (args) => {
      const id = uploadId(text(args, "id"));
      const size = integer(args, "size");
      if (spools.has(id) || size < 1 || size > UPLOAD_MAX_BYTES)
        throw new Error("Invalid upload");
      spools.set(id, {
        size,
        received: 0,
        parts: [],
        abort: new AbortController(),
      });
    },
    relay_upload_chunk: (args, options) => {
      const { id, spool } = take(options);
      const offset = Number(options.headers?.["x-buzz-upload-offset"]);
      const bytes = args instanceof ArrayBuffer ? new Uint8Array(args) : null;
      if (
        !bytes?.length ||
        bytes.length > MAX_CHUNK ||
        offset !== spool.received ||
        offset + bytes.length > spool.size
      ) {
        spools.delete(id);
        throw new Error("Invalid upload chunk");
      }
      spool.parts.push(bytes);
      spool.received += bytes.length;
    },
    relay_upload: async (_args, options) => {
      const { id, spool } = take(options);
      try {
        if (spool.received !== spool.size)
          throw new Error("Invalid upload chunk");
        return await transfer(vault, transport, spool, options.headers ?? {});
      } finally {
        spools.delete(id);
      }
    },
    relay_upload_cancel: (args) => {
      const id = uploadId(text(args, "id"));
      spools.get(id)?.abort.abort();
      spools.delete(id);
    },
  };
}
