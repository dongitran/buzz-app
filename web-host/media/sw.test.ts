// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./sw.js", import.meta.url), "utf8");
const BLOB = `https://relay.example.org/media/${"ab".repeat(32)}.mp4`;
const SIZE = 1000;

/** A relay whose CORS answer shows only the safelisted headers. */
async function relay(_url: string, init: RequestInit): Promise<Response> {
  const range = new Headers(init.headers).get("range");
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range ?? "") ?? [];
  if (init.method === "HEAD" || !range)
    return new Response(init.method === "HEAD" ? null : "x".repeat(SIZE), {
      headers: { "content-length": String(SIZE) },
    });
  const start = from ? Number(from) : SIZE - Number(to);
  const end = from && to ? Number(to) : SIZE - 1;
  const length = end - start + 1;
  return new Response("x".repeat(length), {
    status: 206,
    headers: { "content-length": String(length) },
  });
}

/** Runs the worker as a browser would, and returns one media request's answer. */
function ask(range: string): Promise<Response> {
  const listeners = new Map<string, (event: unknown) => void>();
  const page = {
    postMessage: (_message: unknown, [port]: MessagePort[]) =>
      port?.postMessage({ authorization: "Nostr test" }),
  };
  const self = {
    location: { origin: "https://app.example.org" },
    clients: { get: async () => page },
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  };
  runInNewContext(source, {
    self,
    fetch: relay,
    URL,
    Headers,
    Response,
    MessageChannel,
    setTimeout,
    clearTimeout,
  });
  return new Promise((resolve) =>
    listeners.get("fetch")?.({
      clientId: "page",
      request: new Request(
        `https://app.example.org/__buzz-media/${encodeURIComponent(BLOB)}`,
        { headers: { range } },
      ),
      respondWith: resolve,
    }),
  );
}

describe("media worker", () => {
  it.each([
    ["bytes=0-99", "bytes 0-99/1000"],
    ["bytes=900-", "bytes 900-999/1000"],
    ["bytes=-100", "bytes 900-999/1000"],
  ])(
    "tells a player which bytes %s is when the relay hides it",
    async (range, told) => {
      const response = await ask(range);
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe(told);
    },
  );
});
