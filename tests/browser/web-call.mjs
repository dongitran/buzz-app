// A call as the web app meets it, all on this machine: a LiveKit, the two
// addresses of the web API, and a browser page of its own that plays the agent.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { expect } from "./playwright-test.mjs";

const KEY = "journey";
const SECRET = "for-journeys-only-".repeat(3);
const CLIENT = fileURLToPath(
  new URL(
    "../../node_modules/livekit-client/dist/livekit-client.umd.js",
    import.meta.url,
  ),
);

/** The journeys of a call need a `livekit-server` on the PATH. */
export const hasLiveKit = () =>
  spawnSync("livekit-server", ["--version"]).status === 0;

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

export async function startLiveKit() {
  const [port, tcp, udp] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
  ]);
  const config = [
    `port: ${port}`,
    "bind_addresses: [127.0.0.1]",
    "rtc:",
    `  tcp_port: ${tcp}`,
    `  udp_port: ${udp}`,
    "  node_ip: 127.0.0.1",
    "  enable_loopback_candidate: true",
  ].join("\n");
  const server = spawn(
    "livekit-server",
    ["--config-body", config, "--keys", `${KEY}: ${SECRET}`],
    { stdio: "ignore" },
  );
  await expect
    .poll(() =>
      fetch(`http://127.0.0.1:${port}/`).then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
  return { url: `ws://127.0.0.1:${port}`, stop: () => server.kill() };
}

function token(identity, room, agent) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const video = {
    room,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    ...(agent && { agent: true, canUpdateOwnMetadata: true }),
  };
  const claims = {
    iss: KEY,
    sub: identity,
    nbf: now - 10,
    exp: now + 600,
    video,
    ...(agent && { kind: "agent" }),
  };
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}`;
  const signature = createHmac("sha256", SECRET).update(body);
  return `${body}.${signature.digest("base64url")}`;
}

/** In the agent's page: comes into the room and notes what reaches it. */
async function beAgent({ url, ticket }) {
  const room = new window.LivekitClient.Room();
  const heard = { early: 0, asked: [], published: 0 };
  window.agent = { room, heard };
  room.on(window.LivekitClient.RoomEvent.TrackPublished, () => {
    heard.published += 1;
  });
  room.registerByteStreamHandler(
    "lk.agent.pre-connect-audio-buffer",
    async (reader) => {
      for (const chunk of await reader.readAll())
        heard.early += chunk.byteLength;
    },
  );
  await room.connect(url, ticket);
  const me = room.localParticipant;
  me.registerRpcMethod("meeting.ask_anyway", async ({ payload }) => {
    heard.asked.push(JSON.parse(payload).id);
    return "ok";
  });
  await me.setAttributes({ "lk.agent.state": "listening" });
}

async function startAgent(browser, url, room, identity) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addScriptTag({ path: CLIENT });
  await page.evaluate(beAgent, { url, ticket: token(identity, room, true) });
  const inRoom = (work, argument) => page.evaluate(work, argument);
  return {
    page,
    /** How many bytes of what was said before the connection have arrived. */
    early: () => inRoom(() => window.agent.heard.early),
    /** How many times the person's microphone has been sent. */
    published: () => inRoom(() => window.agent.heard.published),
    asked: () => inRoom(() => window.agent.heard.asked),
    microphoneMuted: () =>
      inRoom(() => {
        const [person] = window.agent.room.remoteParticipants.values();
        return person?.getTrackPublication("microphone")?.isMuted;
      }),
    /** Sends the person one of the messages of section 5 of the contract. */
    send: (event) =>
      inRoom(async (said) => {
        const { localParticipant, remoteParticipants } = window.agent.room;
        await localParticipant.sendText(JSON.stringify(said), {
          topic: "meeting.events",
          destinationIdentities: [...remoteParticipants.keys()],
        });
      }, event),
  };
}

/** Answers for the call service of the page in `context`: one agent, who can be
 * called in `channel` of `relay`. `answer` lets the person's ticket through,
 * which is held until then when `held`. */
export async function serveCalls(
  browser,
  context,
  { url, relay, channel, pubkey, viewer, held = false },
) {
  const room = `call:${channel}:${randomUUID()}`;
  const identity = `${pubkey}:${randomUUID().replaceAll("-", "")}`;
  const agent = await startAgent(browser, url, room, identity);
  let answer = () => {};
  const answered = held
    ? new Promise((resolve) => {
        answer = resolve;
      })
    : Promise.resolve();
  const named = { pubkey, name: "Bee" };
  await context.route("**/__buzz-voice/v1/places", (route) =>
    route.fulfill({
      json: { places: [{ relay, channel, agent: named }], minutes_left: 60 },
    }),
  );
  await context.route("**/__buzz-voice/v1/join", async (route) => {
    await answered;
    const person = `${viewer}:${randomUUID().replaceAll("-", "")}`;
    const now = Math.floor(Date.now() / 1000);
    await route.fulfill({
      json: {
        call: room.split(":")[2],
        room,
        identity: person,
        started: now,
        url,
        token: token(person, room, false),
        deadline: now + 120,
        agent: named,
        minutes_left: 60,
      },
    });
  });
  return { agent, call: room.split(":")[2], answer: () => answer() };
}
