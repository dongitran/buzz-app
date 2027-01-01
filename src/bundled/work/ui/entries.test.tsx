// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { RelayData } from "../../../features/relay/service";
import { WorkEntry } from "./entries";
import { canCreateFrom, hasTaskTab } from "./eligibility";

afterEach(cleanup);

const OPS = "11111111-1111-4111-8111-111111111111";
const channel = {
  id: OPS,
  name: "ops",
  channelType: "stream",
  viewerRole: "member",
};
const session = (artifactSync: boolean, over: object = {}) =>
  ({
    artifactSync,
    configArtifactWriter: {},
    snapshotRead: () => {},
    channels: { list: () => ({ channels: [{ ...channel, ...over }] }) },
  }) as never;

it("opens no tasks in a community whose relay can't keep them", () => {
  const snapshot = {
    status: "ready",
    generation: 1,
    session: session(false),
  };
  const relay = {
    snapshot: () => snapshot,
    subscribe: () => () => {},
  } as unknown as RelayData;

  render(<WorkEntry relay={relay} navigator={{ open: vi.fn() } as never} />);

  expect(
    screen.getByText("Work isn't available in this community"),
  ).toBeVisible();
});

const message = { id: "1".repeat(64), channelId: OPS } as never;

it("offers a task from a message only where the viewer can write one", () => {
  expect(canCreateFrom(message, session(true))).toBe(true);
  for (const blocked of [
    session(false),
    session(true, { viewerRole: "guest" }),
    session(true, { readOnly: true }),
    session(true, { archived: true }),
    session(true, { channelType: "forum" }),
    session(true, { channelType: "dm" }),
  ])
    expect(canCreateFrom(message, blocked)).toBe(false);
  const unsent = { ...(message as object), delivery: "sending" } as never;
  expect(canCreateFrom(unsent, session(true))).toBe(false);
});

it("shows guests a channel's Tasks tab", () => {
  const guest = { ...channel, viewerRole: "guest", readOnly: true } as never;
  expect(hasTaskTab(guest, session(true))).toBe(true);
});
