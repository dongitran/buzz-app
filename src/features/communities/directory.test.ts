import { Context } from "@deepseek-ai/cordis";
import { assert, afterEach, expect, it, vi } from "vitest";
import { flush } from "../relay/testing";
import { communityDestination } from "./destination";
import { addListedCommunities } from "./directory";
import { createCommunities } from "./service";

const viewer = "a".repeat(64);
const one = "https://one.example.org";
const two = "https://two.example.org";
const three = "https://three.example.org";
const roots: Context[] = [];

async function setup() {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      if (input.endsWith("/identity")) return Response.json({ viewer });
      if (input.endsWith("/session")) {
        const id = input.split("/")[3];
        assert.exists(id);
        return Response.json({
          viewer,
          relayAuthor: "b".repeat(64),
          relayUrl: communityDestination(decodeURIComponent(id)).url,
        });
      }
      return Response.json([]);
    }),
  );
  const ctx = new Context();
  roots.push(ctx);
  const communities = createCommunities(ctx, true);
  await flush();
  const ids = () => communities.snapshot().memberships.map((m) => m.id);
  const run = (listed: string[] | null, key = viewer) =>
    addListedCommunities(communities, key, async () => listed);
  return { communities, ids, run, storage };
}

afterEach(async () => {
  for (const root of roots.splice(0)) await root.fiber.dispose();
  vi.unstubAllGlobals();
});

it("adds what is listed, opens the first for someone with none, and connects to no other", async () => {
  const { communities, ids, run } = await setup();
  await run([one, two, three]);
  expect(ids()).toEqual([one, two, three]);
  expect(communities.snapshot().selected).toBe(one);
  expect(communities.held()).toEqual([one]);
});

it("keeps the community the person has open", async () => {
  const { communities, ids, run } = await setup();
  communities.joined({ id: three, name: "Own" }, { name: "", picture: "" });
  await run([one, three]);
  expect(ids()).toEqual([three, one]);
  expect(communities.snapshot().selected).toBe(three);
  expect(communities.held()).toEqual([three]);
});

it("does not bring back a community the person removed, and still adds a new one", async () => {
  const { communities, ids, run } = await setup();
  await run([one, two]);
  await communities.leave(two);
  await run([one, two]);
  expect(ids()).toEqual([one]);
  await run([one, two, three]);
  expect(ids()).toEqual([one, three]);
});

it("changes nothing without a directory, without a list, or for another key", async () => {
  const { ids, run, storage } = await setup();
  await run(null);
  await run([]);
  await run([one], "c".repeat(64));
  expect(ids()).toEqual([]);
  expect([...storage.keys()].filter((k) => k.includes("directory"))).toEqual(
    [],
  );
});

it("skips an address it cannot open and survives an unreadable record", async () => {
  const { ids, run, storage } = await setup();
  storage.set(`buzz-directory.v1:${viewer}`, "{not json");
  await run(["ftp://nowhere.example.org", "not an address", two]);
  expect(ids()).toEqual([two]);
  expect(storage.get(`buzz-directory.v1:${viewer}`)).toBe(
    JSON.stringify([two]),
  );
});
