// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChannelMessage } from "../relay/contracts";
import type { RelaySession } from "../relay/session";
import { useCodeBlockReply } from "./code-block-reply";

afterEach(cleanup);

const viewer = "a".repeat(64);
const agent = "b".repeat(64);
const message = (change: Partial<ChannelMessage> = {}): ChannelMessage => ({
  id: "message",
  channelId: "channel",
  authorId: agent,
  createdAt: 1,
  content: "",
  attachments: [],
  reactions: [],
  replyCount: 0,
  participants: [],
  mentions: [],
  ...change,
});

function session(channel: { readOnly?: true; archived?: true } = {}) {
  const reply = vi.fn(async () => "reply");
  const list = { status: "ready", channels: [{ id: "channel", ...channel }] };
  return {
    reply,
    value: {
      viewer,
      outbox: { supports: () => true },
      channels: { list: () => list, subscribeList: () => () => {} },
      messages: { reply },
    } as unknown as RelaySession,
  };
}

const replyFor = (relay: ReturnType<typeof session>, row: ChannelMessage) =>
  renderHook(() => useCodeBlockReply(relay.value, row, "Reviewer")).result
    .current;

it("answers in the message's thread and notifies its author", async () => {
  const relay = session();
  await replyFor(relay, message())?.send("Fixed");
  await replyFor(relay, message({ threadRootId: "root" }))?.send("Fixed");
  expect(relay.reply.mock.calls).toEqual([
    ["channel", "message", "@Reviewer Fixed", [agent]],
    ["channel", "root", "@Reviewer Fixed", [agent]],
  ]);
});

it("mentions nobody when the viewer answers their own block", async () => {
  const relay = session();
  const own = replyFor(relay, message({ authorId: viewer, delivery: "seen" }));
  expect(own?.to).toBeUndefined();
  await own?.send("Fixed");
  expect(relay.reply).toHaveBeenCalledWith("channel", "message", "Fixed", []);
});

it.each([
  ["in a read-only channel", { readOnly: true as const }, {}],
  ["in an archived channel", { archived: true as const }, {}],
  ["to a send still on its way", {}, { delivery: "sending" as const }],
])("offers no reply %s", (_, channel, row) => {
  expect(replyFor(session(channel), message(row))).toBeUndefined();
});
