// A community the web app reaches directly: its HTTP surface and live socket,
// answered in the test. The web build has no broker in between, so what a
// journey sees here is what a deployment's page would send.
import { schnorr } from "@noble/curves/secp256k1.js";
import { createHash } from "node:crypto";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  verifyEvent,
} from "nostr-tools";
import { bytesToHex } from "nostr-tools/utils";

const now = () => Math.floor(Date.now() / 1000);
const FILE = `/media/${"ab".repeat(32)}.txt`;
const FILE_BODY = "quarterly notes";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
};

function matches(filter, event) {
  if (filter.ids && !filter.ids.includes(event.id)) return false;
  if (filter.authors && !filter.authors.includes(event.pubkey)) return false;
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
  if (filter.since && event.created_at < filter.since) return false;
  if (filter.until && event.created_at > filter.until) return false;
  return Object.entries(filter)
    .filter(([key]) => key.startsWith("#"))
    .every(([key, values]) =>
      event.tags.some(
        ([name, value]) => name === key.slice(1) && values.includes(value),
      ),
    );
}

/** What an agent's profile carries to prove whose it is (NIP-OA). */
function ownerProof(owner, agent) {
  const digest = createHash("sha256")
    .update(`nostr:agent-auth:${agent}:`)
    .digest();
  const signature = schnorr.sign(new Uint8Array(digest), owner);
  return ["auth", getPublicKey(owner), "", bytesToHex(signature)];
}

/** One open channel with `member` in it. `member` is a secret key. */
export function createWebRelay(origin, member) {
  const secret = generateSecretKey();
  const self = getPublicKey(secret);
  const viewer = getPublicKey(member);
  const channel = "6f70656e-0000-4000-8000-0000000000aa";
  const sign = (kind, tags, content = "", key = secret, at = now()) =>
    finalizeEvent({ kind, tags, content, created_at: at }, key);
  const events = [
    sign(39000, [["d", channel], ["name", "general"], ["public"], ["open"]]),
    sign(39002, [
      ["d", channel],
      ["p", viewer, "", "member"],
    ]),
    sign(13534, [["member", viewer, "member"]]),
    sign(0, [], JSON.stringify({ name: "Web Tester" }), member),
  ];
  const file = [
    "imeta",
    `url ${origin}${FILE}`,
    "m text/plain",
    `x ${"ab".repeat(32)}`,
    `size ${FILE_BODY.length}`,
    "filename notes.txt",
  ];
  const sockets = new Map();
  const requested = [];

  // A served history window ends with one signed bounds event (NIP-CW).
  const bounds = ({ top_level: topLevel, "#h": [h] = [], until }) =>
    topLevel && !until
      ? [
          sign(
            39006,
            [
              ["h", h],
              ["d", `${h}:head`],
            ],
            JSON.stringify({ has_more: false, next_cursor: null }),
          ),
        ]
      : [];
  const query = (filters) => [
    ...new Set(
      filters.flatMap((filter) => [
        ...events
          .filter((event) => matches(filter, event))
          .slice(-(filter.limit ?? 500)),
        ...bounds(filter),
      ]),
    ),
  ];

  function accept(event) {
    if (!verifyEvent(event)) return false;
    events.push(event);
    for (const [socket, subscriptions] of sockets)
      for (const [id, filters] of subscriptions)
        if (filters.some((filter) => matches(filter, event)))
          socket.send(JSON.stringify(["EVENT", id, event]));
    return true;
  }

  function frame(socket, [type, first, ...rest]) {
    const subscriptions = sockets.get(socket);
    if (type === "AUTH")
      return socket.send(JSON.stringify(["OK", first.id, true, ""]));
    if (type === "CLOSE") return subscriptions.delete(first);
    if (type === "EVENT")
      return socket.send(JSON.stringify(["OK", first.id, accept(first), ""]));
    if (type !== "REQ") return;
    subscriptions.set(first, rest);
    for (const event of query(rest))
      socket.send(JSON.stringify(["EVENT", first, event]));
    socket.send(JSON.stringify(["EOSE", first]));
  }

  function answer(path, body) {
    if (path === "/")
      return {
        name: "Example",
        // What a lookup needs before it takes an address for a Buzz community.
        software: "https://github.com/block/buzz",
        self,
        supported_nips: [1, 11, 42],
        limitation: { max_filters: 10 },
      };
    if (path === "/query") return query(JSON.parse(body));
    if (path === "/events") {
      const event = JSON.parse(body);
      return { event_id: event.id, accepted: accept(event), message: "" };
    }
    return undefined;
  }

  /** An agent of this test that writes messages with `message-data`, and edits
   * them, as a service that holds calls does. `owner` is the secret key of the
   * person it belongs to, if its profile is to prove one. */
  function agent(name, { key = generateSecretKey(), owner } = {}) {
    const pubkey = getPublicKey(key);
    const proof = owner ? [ownerProof(owner, pubkey)] : [];
    accept(sign(0, proof, JSON.stringify({ name }), key));
    // Each change is a second after the one before: of two edits in one second
    // the app keeps either.
    let last = 0;
    const write = (kind, tags, schema, payload, content) => {
      last = Math.max(now(), last + 1);
      const data = { schema, version: "1", payload };
      const event = sign(
        kind,
        [["h", channel], ...tags, ["message-data", JSON.stringify(data)]],
        content,
        key,
        last,
      );
      accept(event);
      return event.id;
    };
    return {
      pubkey,
      /** A new message; `root` makes it a reply in that message's thread. */
      post: (schema, payload, content, root) =>
        write(
          9,
          root ? [["e", root, "", "reply"]] : [],
          schema,
          payload,
          content,
        ),
      edit: (message, schema, payload, content) =>
        write(40003, [["e", message]], schema, payload, content),
    };
  }

  return {
    channel,
    agent,
    /** Every request and socket address the page asked this relay for. */
    requested,
    messages: () => events.filter((event) => event.kind === 9),
    /** The names published by anyone but the member the channel started with. */
    newcomers: () =>
      events
        .filter((event) => event.kind === 0 && event.pubkey !== viewer)
        .map((event) => JSON.parse(event.content).display_name),
    /** A message from the relay's side. */
    post: (content) => accept(sign(9, [["h", channel]], content)),
    /** A message from the relay's side that carries a file. */
    postFile: () =>
      accept(sign(9, [["h", channel], file], `[notes.txt](${origin}${FILE})`)),
    async serve(context) {
      await context.route(`${origin}/**`, (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        requested.push(request.url());
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers: CORS });
        if (path === FILE)
          return request.headers().authorization?.startsWith("Nostr ")
            ? route.fulfill({
                headers: CORS,
                contentType: "text/plain",
                body: FILE_BODY,
              })
            : route.fulfill({ status: 401, headers: CORS, body: "" });
        const body = answer(path, request.postData());
        return body === undefined
          ? route.fulfill({ status: 404, headers: CORS, body: "" })
          : route.fulfill({ headers: CORS, json: body });
      });
      const socketUrl = `${origin.replace(/^https:/, "wss:")}/**`;
      await context.routeWebSocket(socketUrl, (socket) => {
        requested.push(socket.url());
        sockets.set(socket, new Map());
        socket.onMessage((data) => frame(socket, JSON.parse(data)));
        socket.onClose(() => sockets.delete(socket));
        socket.send(JSON.stringify(["AUTH", "journey-challenge"]));
      });
    },
  };
}
