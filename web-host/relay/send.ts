/** One HTTP exchange with a relay, answered in the shape native answers. */
import { httpAuthorization } from "./auth";

export type RelayResponse = Readonly<{
  status: number;
  headers: Record<string, string>;
  body: string;
}>;

export const MAX_BODY = 1024 * 1024;
export const MAX_RESPONSE = 16 * 1024 * 1024;
const PASSED_HEADERS = ["content-type", "retry-after", "server-timing"];
const TIMEOUT_MS = 30_000;

export async function readResponse(
  response: Response,
  limit = MAX_RESPONSE,
): Promise<RelayResponse> {
  const headers: Record<string, string> = {};
  for (const name of PASSED_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  return {
    status: response.status,
    headers,
    body: await readText(response, limit),
  };
}

async function readText(response: Response, limit: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Relay response is too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export type RelayRequest = Readonly<{
  url: string;
  method: string;
  body?: string | undefined;
  /** Signs the request as this key; unsigned requests read NIP-11. */
  secret?: Uint8Array | undefined;
  signal?: AbortSignal | undefined;
  limit?: number;
}>;

export async function send(request: RelayRequest): Promise<RelayResponse> {
  const { url, method, body, secret } = request;
  const headers: Record<string, string> = secret
    ? {
        authorization: httpAuthorization(secret, url, method, body),
        "content-type": "application/json",
      }
    : { accept: "application/nostr+json" };
  const signal = AbortSignal.any([
    AbortSignal.timeout(TIMEOUT_MS),
    ...(request.signal ? [request.signal] : []),
  ]);
  try {
    const response = await fetch(url, {
      method,
      headers,
      signal,
      ...(body === undefined ? {} : { body }),
      // The signature is the credential; never send this site's cookies.
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    return await readResponse(response, request.limit);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Relay response"))
      throw error;
    // Never replay a write after a transport error: it may have arrived.
    throw new Error("Relay request could not be confirmed");
  }
}
