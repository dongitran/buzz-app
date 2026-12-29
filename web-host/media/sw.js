/** Serves `/__buzz-media/<relay media URL>` with a Blossom authorization that
 * the asking page signs: the key never enters this worker. */
const PREFIX = "/__buzz-media/";
const PASSED = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "cache-control",
  "etag",
  "last-modified",
];
const BUILT_VARIANT = /\.(?:emoji|medium|large)\.webp$/;
const ASK_TIMEOUT_MS = 10_000;
const BUSY_RETRIES = 10;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
// A forced reload leaves its page uncontrolled until asked again.
self.addEventListener("message", (event) => {
  if (event.data?.type === "buzz-claim") event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX))
    return;
  event.respondWith(serve(event, url.pathname.slice(PREFIX.length)));
});

const refused = (status) => new Response(null, { status });

function ask(client, url) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(undefined), ASK_TIMEOUT_MS);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data?.authorization);
    };
    client.postMessage({ type: "buzz-media-auth", url }, [channel.port2]);
  });
}

/** What native loads when the relay has no such variant yet. */
function fallback(url) {
  if (url.endsWith(".thumb.webp")) return url.replace(/webp$/, "jpg");
  return BUILT_VARIANT.test(url) ? url.replace(BUILT_VARIANT, "") : undefined;
}

const sizes = new Map();

/** A blob's length, which never changes: its address is the hash of its bytes. */
async function sizeOf(url, authorization) {
  if (!sizes.has(url)) {
    const head = await fetch(url, {
      method: "HEAD",
      headers: { authorization },
      credentials: "omit",
      redirect: "error",
    });
    const size = head.ok ? Number(head.headers.get("content-length")) : 0;
    if (!size) return 0;
    sizes.set(url, size);
  }
  return sizes.get(url);
}

/** A relay that names its CORS origins may not let a page read
 * `Content-Range`, and no player accepts a part without it. Say again which
 * bytes these are; undefined when that can't be known. */
async function partRange(response, url, range, authorization) {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  const length = Number(response.headers.get("content-length"));
  if (!asked || !length) return undefined;
  const size = await sizeOf(url, authorization);
  if (!size) return undefined;
  const start = asked[1] ? Number(asked[1]) : size - length;
  return `bytes ${start}-${start + length - 1}/${size}`;
}

function answer(response, range) {
  const headers = new Headers();
  for (const name of PASSED) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (range) {
    headers.set("content-range", range);
    headers.set("accept-ranges", "bytes");
  }
  // Relay bytes must never run as a document of this origin.
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "sandbox");
  return new Response(response.body, { status: response.status, headers });
}

async function serve(event, encoded) {
  const { request } = event;
  // Only the app's own subresources: never a navigation to relay bytes.
  if (request.mode === "navigate" || request.method !== "GET")
    return refused(404);
  const client = event.clientId && (await self.clients.get(event.clientId));
  if (!client) return refused(404);
  let target;
  try {
    target = decodeURIComponent(encoded);
  } catch {
    return refused(400);
  }
  const authorization = await ask(client, target);
  if (!authorization) return refused(401);
  try {
    return await relayed(request, target, authorization);
  } catch {
    return refused(502);
  }
}

async function relayed(request, target, authorization) {
  const range = request.headers.get("range");
  const load = (url, part = range) =>
    fetch(url, {
      headers: { authorization, ...(part ? { range: part } : {}) },
      credentials: "omit",
      redirect: "error",
      signal: request.signal,
    });
  let url = target;
  let response = await whileBuilding(url, () => load(url));
  const other = response.status === 404 ? fallback(url) : undefined;
  if (other) {
    url = other;
    response = await load(url);
  }
  if (response.status !== 206 || response.headers.has("content-range"))
    return answer(response);
  const hidden = await partRange(response, url, range, authorization);
  // Without the range, the whole blob still plays.
  return hidden ? answer(response, hidden) : answer(await load(url, null));
}

/** A variant the relay is still building answers 503; ask again a second
 * later, as native does. Its `Retry-After` may be hidden by CORS. */
async function whileBuilding(url, send) {
  let response = await send();
  const variant = BUILT_VARIANT.test(url);
  for (let retry = 0; variant && retry < BUSY_RETRIES; retry++) {
    if (response.status !== 503) break;
    await new Promise((done) => setTimeout(done, 1000));
    response = await send();
  }
  return response;
}
