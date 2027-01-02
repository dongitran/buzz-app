import { generateSecretKey, getPublicKey, verifyEvent } from "nostr-tools";
import { afterEach, describe, expect, it, vi } from "vitest";
// One example of every message, shared with the window of a call and with the
// service's side of the same addresses.
import examples from "../../src/bundled/agent-calls/call/examples.json";
import type { Vault } from "../identity/vault";
import { sha256Hex } from "../relay/auth";
import { voiceCommands } from "./commands";

const secret = generateSecretKey();
const vault = {
  identity: async () => ({ secret, viewer: getPublicKey(secret) }),
} as unknown as Vault;
const ORIGIN = "https://app.example.org";
const PLACES = `${ORIGIN}/__buzz-voice/v1/places`;
const JOIN = `${ORIGIN}/__buzz-voice/v1/join`;

const AGENT = { pubkey: "1".repeat(64), name: "Bee" };
const place = {
  relay: "https://relay.example.org",
  channel: "6f70656e-0000-4000-8000-0000000000aa",
  agent: AGENT,
};
const ticket = {
  call: "0a1b2c3d-1111-4222-8333-444455556666",
  room: "call:6f70656e-0000-4000-8000-0000000000aa:0a1b2c3d-1111-4222-8333-444455556666",
  identity: `${"a".repeat(64)}:${"0".repeat(32)}`,
  started: 1798790400,
  url: "wss://live.example.org",
  token: "header.claims.signature",
  deadline: 1798790520,
  agent: AGENT,
  minutes_left: 60,
};
const wanted = { relay: place.relay, channel: place.channel };

function serve(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer());
  vi.stubGlobal("location", { origin: ORIGIN });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const run = (command: string, args: unknown = {}) =>
  voiceCommands(vault)[command]?.(args, {});

/** The signed event that a request carries. */
function signedWith(init: RequestInit | undefined) {
  const header = new Headers(init?.headers).get("authorization") ?? "";
  return JSON.parse(atob(header.replace("Nostr ", "")));
}

afterEach(() => vi.unstubAllGlobals());

describe("where a person can call an agent", () => {
  it("is asked at the page's own origin, signed with the person's key", async () => {
    const fetch = serve(() =>
      Response.json({ places: [place], minutes_left: 59 }),
    );
    await expect(run("agent_call_places")).resolves.toEqual({
      places: [place],
      minutes_left: 59,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(PLACES);
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(init?.cache).toBe("no-store");
    const event = signedWith(init);
    expect(verifyEvent(event)).toBe(true);
    expect(event.pubkey).toBe(getPublicKey(secret));
    expect(event.kind).toBe(27235);
    expect(event.tags).toContainEqual(["u", PLACES]);
    expect(event.tags).toContainEqual(["method", "GET"]);
    expect(event.tags.map(([name]: string[]) => name)).not.toContain("payload");
  });

  it("keeps who is in a call that is going on", async () => {
    const call = { started: 1798790400, people: ["a".repeat(64)] };
    serve(() =>
      Response.json({ places: [{ ...place, call }], minutes_left: 5 }),
    );
    await expect(run("agent_call_places")).resolves.toEqual({
      places: [{ ...place, call }],
      minutes_left: 5,
    });
  });

  it("keeps when the agent rests and drops what it does not know", async () => {
    serve(() =>
      Response.json({
        places: [{ ...place, rests_until: 1798799400, later: true }],
        minutes_left: 0,
        notice: { version: 1, text: "…" },
      }),
    );
    await expect(run("agent_call_places")).resolves.toEqual({
      places: [{ ...place, rests_until: 1798799400 }],
      minutes_left: 0,
    });
  });

  it.each([
    ["the page itself", () => new Response("<!doctype html>")],
    ["no such address", () => new Response("", { status: 404 })],
    ["a refusal", () => Response.json({ error: "no" }, { status: 401 })],
    ["another shape", () => Response.json({ places: [1], minutes_left: 1 })],
    [
      "an agent that has no key",
      () =>
        Response.json({
          places: [{ ...place, agent: { name: "Bee" } }],
          minutes_left: 1,
        }),
    ],
  ])("is nowhere when the answer is %s", async (_name, answer) => {
    serve(answer);
    await expect(run("agent_call_places")).resolves.toBeNull();
  });

  it("is nowhere without a network", async () => {
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(run("agent_call_places")).resolves.toBeNull();
  });
});

describe("a ticket for a call", () => {
  it("is asked with a signed body and handed on as it is", async () => {
    const fetch = serve(() => Response.json(ticket));
    await expect(run("agent_call_join", wanted)).resolves.toEqual({
      ok: true,
      ...ticket,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(JOIN);
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(init?.cache).toBe("no-store");
    expect(init?.body).toBe(JSON.stringify(wanted));
    const event = signedWith(init);
    expect(verifyEvent(event)).toBe(true);
    expect(event.tags).toContainEqual(["u", JOIN]);
    expect(event.tags).toContainEqual(["method", "POST"]);
    expect(event.tags).toContainEqual([
      "payload",
      sha256Hex(JSON.stringify(wanted)),
    ]);
  });

  it("names the agent that is wanted, and signs the name with it", async () => {
    const fetch = serve(() => Response.json(ticket));
    const named = { ...wanted, agent: AGENT.pubkey };
    await run("agent_call_join", named);
    const [, init] = fetch.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual(named);
    expect(signedWith(init).tags).toContainEqual([
      "payload",
      sha256Hex(String(init?.body)),
    ]);
  });

  it.each([
    [400, "bad_request"],
    [401, "bad_signature"],
    [403, "not_allowed"],
    [403, "notice_needed"],
    [404, "no_agent_here"],
    [409, "full"],
    [413, "too_large"],
    [429, "too_many_requests"],
    [429, "no_minutes_left"],
    [503, "not_ready"],
  ])("is refused with %i as %s", async (status, code) => {
    serve(() => Response.json({ error: code }, { status }));
    await expect(run("agent_call_join", wanted)).resolves.toEqual({
      ok: false,
      error: code,
    });
  });

  it.each([
    [
      "a code it does not know",
      () => Response.json({ error: "tired" }, { status: 503 }),
    ],
    ["the page itself", () => new Response("<!doctype html>")],
    ["no such address", () => new Response("", { status: 404 })],
    ["a ticket without a token", () => Response.json({ ...ticket, token: "" })],
    [
      "an identity that is only a key",
      () => Response.json({ ...ticket, identity: "a".repeat(64) }),
    ],
    [
      "an address that is no socket",
      () => Response.json({ ...ticket, url: "https://live.example.org" }),
    ],
  ])("is not ready when the answer is %s", async (_name, answer) => {
    serve(answer);
    await expect(run("agent_call_join", wanted)).resolves.toEqual({
      ok: false,
      error: "not_ready",
    });
  });

  it("is not there without a network", async () => {
    serve(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(run("agent_call_join", wanted)).resolves.toEqual({
      ok: false,
      error: "offline",
    });
  });

  it("is not ready when the service does not answer in time", async () => {
    serve(() => {
      throw new DOMException("signal timed out", "TimeoutError");
    });
    await expect(run("agent_call_join", wanted)).resolves.toEqual({
      ok: false,
      error: "not_ready",
    });
  });

  it.each([
    ["no arguments", undefined],
    ["a channel that is no text", { relay: place.relay, channel: 7 }],
    ["an agent that is no key", { ...wanted, agent: "Bee" }],
  ])("refuses %s before it asks anything", async (_name, args) => {
    const fetch = serve(() => Response.json(ticket));
    await expect(
      Promise.resolve().then(() => run("agent_call_join", args)),
    ).rejects.toThrow("Invalid request");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the examples of the messages", () => {
  it.each([
    ["places", examples.web.places],
    ["places of an agent that rests", examples.web.places_without_quota],
    ["places of a stranger", examples.web.places_of_a_stranger],
  ])("are read as they are: %s", async (_name, answer) => {
    serve(() => Response.json(answer));
    await expect(run("agent_call_places")).resolves.toEqual(answer);
  });

  it("are asked for and read as they are: a ticket", async () => {
    const fetch = serve(() => Response.json(examples.web.join));
    await expect(
      run("agent_call_join", examples.web.join_request),
    ).resolves.toEqual({ ok: true, ...examples.web.join });
    const [, init] = fetch.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual(examples.web.join_request);
  });

  it("are read as they are: a refusal", async () => {
    serve(() => Response.json(examples.web.error, { status: 403 }));
    await expect(
      run("agent_call_join", examples.web.join_request),
    ).resolves.toEqual({ ok: false, ...examples.web.error });
  });
});
