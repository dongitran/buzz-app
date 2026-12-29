import { finalizeEvent, generateSecretKey } from "nostr-tools";
import { describe, expect, it } from "vitest";
import { verifyEventClaim } from "./sign-commands";

const event = JSON.parse(
  JSON.stringify(
    finalizeEvent(
      {
        kind: 9,
        created_at: 1_700_000_000,
        tags: [["h", "channel"]],
        content: "hello",
      },
      generateSecretKey(),
    ),
  ),
);

describe("what the interface may trust as a relay event", () => {
  it("accepts an event whose ID and signature both match", () => {
    expect(verifyEventClaim(event)).toBe(true);
  });

  it.each([
    ["changed content", { content: "changed" }],
    ["changed tags", { tags: [["h", "elsewhere"]] }],
    ["a signature for another event", { sig: "0".repeat(128) }],
    ["a malformed author", { pubkey: "not-a-key" }],
    ["a missing field", { created_at: undefined }],
  ])("refuses %s", (_, change) => {
    expect(verifyEventClaim({ ...event, ...change })).toBe(false);
  });
});
