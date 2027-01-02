import { describe, expect, it } from "vitest";
import { attention, requestHash, type TaskActivity } from "./attention";
import type { Task, TaskContent } from "./types";

const NOW = 2_000_000_000;
const SCOUT = { pubkey: "33".repeat(32), agent: true } as const;
const BOB = { pubkey: "22".repeat(32), agent: false } as const;
const MINUTE = 60;

/** An agent's task whose current request went out `ago` seconds ago. */
function sent(
  ago: number,
  content: Partial<TaskContent> = {},
  title = "Check the backup",
): Task {
  const dispatch = {
    seq: 2,
    by: BOB.pubkey,
    at: NOW - ago,
    message: "aa".repeat(32),
    hash: requestHash("Check the backup", "Look at the log."),
  };
  return {
    id: "0a1b2c3d-0000-4000-8000-000000000009",
    channelId: "0a1b2c3d-0000-4000-8000-000000000001",
    eventId: "ee".repeat(32),
    title,
    updatedBy: BOB.pubkey,
    content: {
      v: 1,
      description: "Look at the log.",
      status: "todo",
      priority: "none",
      seq: 2,
      dispatch,
      assignee: SCOUT,
      createdBy: BOB.pubkey,
      createdAt: 1,
      updatedAt: 1,
      ...content,
    },
    extraContent: {},
    extraTags: [],
    readOnly: false,
  };
}

const unlinked = (ago: number): Task => {
  const task = sent(ago);
  const { dispatch } = task.content;
  return sent(ago, {
    dispatch: dispatch && { ...dispatch, message: undefined },
  });
};

describe("what an agent's task asks a person to check", () => {
  it.each<[string, Task, TaskActivity, ReturnType<typeof attention>]>([
    ["just sent", sent(MINUTE), {}, undefined],
    ["a later decision never sent", sent(MINUTE, { seq: 3 }), {}, "notSent"],
    ["a request not linked after a minute", unlinked(90), {}, "notSent"],
    ["no start after five minutes", sent(6 * MINUTE), {}, "notPickedUp"],
    [
      "an answer without a status",
      sent(6 * MINUTE),
      { agentRepliedAt: NOW - MINUTE },
      "repliedNotUpdated",
    ],
    [
      "work running past twenty minutes",
      sent(30 * MINUTE, {
        status: "in_progress",
        startedAt: NOW - 25 * MINUTE,
      }),
      {},
      "stalled",
    ],
    [
      "text changed since it was sent",
      sent(MINUTE, {}, "Check every backup"),
      {},
      "changedSinceSent",
    ],
    [
      "a result for text that changed since",
      sent(MINUTE, { status: "in_review" }, "Check every backup"),
      {},
      "changedSinceSent",
    ],
    [
      "a result for the text as sent",
      sent(MINUTE, { status: "in_review" }),
      {},
      undefined,
    ],
    [
      "an answer that did not reach it",
      sent(MINUTE, { status: "blocked", blockedBy: "agent" }),
      { unansweredAt: NOW },
      "replyNotDelivered",
    ],
    [
      "an agent that wrote again without taking the task up",
      sent(MINUTE, { status: "blocked", blockedBy: "agent" }),
      { followedUpAt: NOW },
      "repliedNotUpdated",
    ],
    [
      "a task a person blocked",
      sent(30 * MINUTE, { status: "blocked", blockedBy: "person" }),
      { unansweredAt: NOW },
      undefined,
    ],
    ["a person's task", sent(30 * MINUTE, { assignee: BOB }), {}, undefined],
  ])("%s", (_, task, activity, warning) => {
    expect(attention(task, NOW, activity)).toBe(warning);
  });
});
