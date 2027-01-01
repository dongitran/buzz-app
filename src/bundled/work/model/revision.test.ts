import { describe, expect, it } from "vitest";
import type { EventData } from "../../../features/relay/events";
import contract from "./fixtures/contract.json";
import { parseRevision, toRevision } from "./parse";
import { deleteRevision, restoreRevision, updateRevision } from "./revision";

const head: EventData = contract.head;

const liveTask = (event: EventData) => {
  const parsed = parseRevision(event);
  if (parsed?.kind !== "live") throw new Error("Not a live task revision");
  return parsed.task;
};

const signed = (
  template: { kind: number; content: string; tags: string[][] },
  id: string,
): EventData => ({
  ...template,
  id: id.repeat(32),
  pubkey: contract.requester,
  created_at: 1,
});

const withContent = (content: string, extra: string[][] = []): EventData => ({
  ...head,
  content,
  tags: [...head.tags, ...extra],
});

describe("reading a task revision", () => {
  it("keeps what it doesn't know, but never auth or preview", () => {
    const task = liveTask(head);
    expect(task.extraTags).toEqual(contract.expected.extraTags);
    expect(task.extraContent).toEqual(contract.expected.extraContent);
    expect(task).toMatchObject({
      id: contract.taskId,
      root: contract.threadRootId,
      eventId: contract.head.id,
      readOnly: false,
    });
  });

  it("reads null as absent", () => {
    const content = JSON.stringify({
      ...JSON.parse(contract.head.content),
      due: null,
      dispatch: null,
    });
    const task = liveTask(withContent(content));
    expect(task.content).not.toHaveProperty("due");
    expect(task.content).not.toHaveProperty("dispatch");
    expect(task.readOnly).toBe(false);
  });

  it("shows unreadable content from the tags, without writing it", () => {
    const task = liveTask(withContent("{not json"));
    expect(task.readOnly).toBe(true);
    expect(task.content).toMatchObject({
      status: "todo",
      priority: "high",
      assignee: { pubkey: contract.agent.pubkey },
      description: "",
      seq: 0,
      createdBy: contract.requester,
      createdAt: contract.head.created_at,
    });
  });

  it("does not write a newer format", () => {
    const content = JSON.stringify({
      ...JSON.parse(contract.head.content),
      v: 2,
    });
    const task = liveTask(withContent(content));
    expect(task.readOnly).toBe(true);
    expect(task.content.description).not.toBe("");
  });

  it("ignores other artifacts and events", () => {
    const other = {
      ...head,
      tags: head.tags.map((tag) => (tag[0] === "type" ? ["type", "doc"] : tag)),
    };
    expect(parseRevision(other)).toBeUndefined();
    expect(toRevision({ ...head, kind: 9 })).toBeUndefined();
  });
});

describe("writing the next revision", () => {
  const task = liveTask(head);

  it("carries root, unknown keys and tags, and rebuilds the filter tags", () => {
    const next = updateRevision(
      task,
      {
        title: "New title",
        content: {
          ...task.content,
          status: "done",
          assignee: undefined,
          due: undefined,
        },
      },
      5,
    );
    const again = liveTask(signed(next, "ab"));
    expect(again.root).toBe(contract.threadRootId);
    expect(again.extraContent).toEqual(contract.expected.extraContent);
    expect(again.extraTags).toEqual(contract.expected.extraTags);
    expect(next.tags).toContainEqual(["prev", contract.head.id]);
    expect(next.tags).toContainEqual(["status", "done"]);
    expect(next.tags).toContainEqual(["assignee", "none"]);
    expect(next.tags.map(([name]) => name)).not.toContain("due");
    expect(next.tags.map(([name]) => name)).not.toContain("auth");
    expect(next.content).not.toContain("null");
  });

  it("sets a root only when the head has none or it is replaced", () => {
    const rootless = { ...task, root: undefined };
    const content = task.content;
    const linked = updateRevision(
      rootless,
      { title: task.title, content, root: "cd".repeat(32) },
      5,
    );
    expect(linked.tags).toContainEqual(["root", "cd".repeat(32)]);
    const kept = updateRevision(task, { title: task.title, content }, 5);
    expect(kept.tags).toContainEqual(["root", contract.threadRootId]);
  });

  it("deletes with only the envelope and root, and restores on top", () => {
    const deletion = deleteRevision(task, 7);
    expect(deletion.content).toBe("");
    expect(deletion.tags.map(([name]) => name)).toEqual([
      "ar",
      "d",
      "h",
      "type",
      "op",
      "prev",
      "root",
    ]);
    const deleted = parseRevision(signed(deletion, "ef"));
    expect(deleted).toMatchObject({
      kind: "deleted",
      root: contract.threadRootId,
    });
    if (deleted?.kind !== "deleted") throw new Error("Not deleted");
    const restored = restoreRevision(deleted, task, task.content, 9);
    expect(restored.tags).toContainEqual(["op", "restore"]);
    expect(restored.tags).toContainEqual(["prev", "ef".repeat(32)]);
    expect(restored.tags).toContainEqual(["root", contract.threadRootId]);
    expect(restored.tags).toContainEqual(["title", task.title]);
    expect(restored.tags).toContainEqual(["client", "example", "1"]);
  });
});
