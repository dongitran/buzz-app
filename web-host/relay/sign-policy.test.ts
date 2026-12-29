import { generateSecretKey, getPublicKey, verifyEvent } from "nostr-tools";
import { describe, expect, it } from "vitest";
import { eventTemplate, signTemplate } from "./sign-policy";

const ORIGIN = "https://relay.example.org";
const secret = generateSecretKey();
const viewer = getPublicKey(secret);

const sign = (kind: number, tags: string[][] = [], content = "") =>
  signTemplate(
    ORIGIN,
    { kind, created_at: 1_700_000_000, tags, content },
    secret,
    viewer,
  );

describe("what the interface may have signed", () => {
  it("signs a message as the person", () => {
    const event = sign(9, [["h", "channel"]], "hello");
    expect(event.pubkey).toBe(viewer);
    expect(verifyEvent(event)).toBe(true);
  });

  // HTTP, blob and pairing authority are made by this host alone; sidebar,
  // reminder and private records go through commands that check their shape.
  it.each([1, 4, 24134, 24242, 27235, 30078, 30300])(
    "refuses kind %i",
    (kind) => {
      expect(() => sign(kind)).toThrow("not supported");
    },
  );

  it("answers only this community's sign-in challenge", () => {
    const auth = (relay: string) =>
      sign(22242, [
        ["relay", relay],
        ["challenge", "abc"],
      ]);
    expect(auth("wss://relay.example.org").kind).toBe(22242);
    expect(() => auth("wss://other.example.org")).toThrow("does not match");
  });

  it("deletes by address only what the person wrote", () => {
    const other = "0".repeat(64);
    expect(sign(5, [["a", `30030:${viewer}:pack`]]).kind).toBe(5);
    expect(() => sign(5, [["a", `30030:${other}:pack`]])).toThrow(
      "Only the author",
    );
  });

  it("refuses an event over the relay's size limit", () => {
    expect(() => sign(9, [], "x".repeat(64 * 1024))).toThrow("too large");
  });

  it("refuses a template carrying anything else", () => {
    const template = { kind: 9, created_at: 1, tags: [], content: "" };
    expect(eventTemplate(template)).toEqual(template);
    expect(() => eventTemplate({ ...template, pubkey: viewer })).toThrow(
      "Invalid event",
    );
  });
});
