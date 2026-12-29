import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blobUrl } from "./auth";
import { downloadTarget, fallback, mediaPath, mediaTarget } from "./url";

const hash = "a".repeat(64);
const blob = `https://relay.example.org/media/${hash}.png`;

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://app.example.org" });
});
afterEach(() => vi.unstubAllGlobals());

describe("what the host signs a media read for", () => {
  it.each([
    blob,
    `https://relay.example.org/media/${hash}`,
    `https://relay.example.org/media/${hash}.thumb.jpg`,
    `https://relay.example.org/media/${hash}.medium.webp`,
  ])("reads a relay blob: %s", (url) => {
    expect(blobUrl(url)?.href).toBe(url);
  });

  it.each([
    blob.replace("https:", "http:"),
    `${blob}?download=1`,
    blob.replace("//", "//user@"),
    "https://relay.example.org/query",
    `https://relay.example.org/media/../api/${hash}`,
    "not a url",
  ])("reads nothing else: %s", (url) => {
    expect(blobUrl(url)).toBeUndefined();
  });
});

describe("media addresses in the page", () => {
  it("carry the relay URL through this origin only", () => {
    const path = mediaPath(blob);
    expect(path.startsWith("https://app.example.org/__buzz-media/")).toBe(true);
    expect(mediaTarget(path)).toBe(blob);
    expect(
      mediaTarget(path.replace("app.example.org", "evil.example.org")),
    ).toBeUndefined();
  });

  it("download the uploaded file, not a smaller variant", () => {
    const small = `https://relay.example.org/media/${hash}.medium.webp`;
    const named = `${mediaPath(small)}?original=${encodeURIComponent(blob)}`;
    expect(downloadTarget(named)).toBe(blob);
    expect(fallback(small)).toBe(`https://relay.example.org/media/${hash}`);
  });
});
