import { generateSecretKey, getPublicKey, verifyEvent } from "nostr-tools";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Vault } from "../identity/vault";
import { directoryCommands } from "./commands";

const secret = generateSecretKey();
const vault = {
  identity: async () => ({ secret, viewer: getPublicKey(secret) }),
} as unknown as Vault;
const address = "https://app.example.org/__buzz-communities";

function ask(answer: () => Response) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer());
  vi.stubGlobal("location", { origin: "https://app.example.org" });
  vi.stubGlobal("fetch", fetch);
  const command = directoryCommands(vault).community_directory;
  return { fetch, listed: command?.({}, {}) };
}

afterEach(() => vi.unstubAllGlobals());

describe("the community directory of a deployment", () => {
  it("is asked at the page's own origin, signed with the person's key", async () => {
    const { fetch, listed } = ask(() =>
      Response.json({ communities: ["https://relay.example.org"] }),
    );
    await expect(listed).resolves.toEqual(["https://relay.example.org"]);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(address);
    expect(init?.redirect).toBe("error");
    const header = new Headers(init?.headers).get("authorization") ?? "";
    const event = JSON.parse(atob(header.replace("Nostr ", "")));
    expect(verifyEvent(event)).toBe(true);
    expect(event.pubkey).toBe(getPublicKey(secret));
    expect(event.kind).toBe(27235);
    expect(event.tags).toContainEqual(["u", address]);
    expect(event.tags).toContainEqual(["method", "GET"]);
  });

  it.each([
    ["the page itself", () => new Response("<!doctype html>")],
    ["no such address", () => new Response("", { status: 404 })],
    ["a refusal", () => Response.json({ error: "no" }, { status: 401 })],
    ["another shape", () => Response.json({ communities: [1] })],
    ["a bare list", () => Response.json(["https://relay.example.org"])],
  ])("is not there when the answer is %s", async (_name, answer) => {
    await expect(ask(answer).listed).resolves.toBeNull();
  });

  it("is not there without a network", async () => {
    const { listed } = ask(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(listed).resolves.toBeNull();
  });
});
