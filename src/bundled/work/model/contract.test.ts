import { describe, expect, it } from "vitest";
import { requestHash } from "./attention";
import contract from "./fixtures/contract.json";
import { derivedTaskId } from "./ids";
import { parseWorkLink, workRoute } from "./link";
import { requestMessage, type RequestInput } from "./message";
import { sendOnAssign, taskButtons } from "./rules";
import type { Task, TaskContent } from "./types";

/**
 * The agent's tools read the same fixture: these are the wire formats both
 * sides must agree on.
 */
describe("Work wire formats", () => {
  it("derives the task id of a thread", () => {
    expect(derivedTaskId(contract.channelId, contract.threadRootId)).toBe(
      contract.taskId,
    );
  });

  it("writes the request message an agent works from", () => {
    const input = contract.request.input as RequestInput;
    expect(requestMessage(input)).toBe(contract.request.event.content);
  });

  it("hashes the title and description it sends", () => {
    const { title, description } = contract.request.input;
    const content = JSON.parse(contract.head.content) as {
      dispatch: { hash: string };
    };
    expect(requestHash(title, description)).toBe(content.dispatch.hash);
  });

  it("links the request to its task", () => {
    const link = contract.request.event.content.split("\n").at(-1) ?? "";
    expect(parseWorkLink(link)).toEqual({
      channelId: contract.channelId,
      taskId: contract.taskId,
    });
  });
});

const task = (content: Partial<TaskContent>): Task => ({
  id: contract.taskId,
  channelId: contract.channelId,
  eventId: contract.head.id,
  title: "Check the nightly backup",
  updatedBy: contract.requester,
  content: {
    v: 1,
    description: "",
    status: "todo",
    priority: "none",
    seq: 1,
    createdBy: contract.requester,
    createdAt: 0,
    updatedAt: 0,
    ...content,
  },
  extraContent: {},
  extraTags: [],
  readOnly: false,
});

describe("Work rules", () => {
  it("offers Send for a task an agent was stopped on", () => {
    const parked = task({
      status: "backlog",
      assignee: { pubkey: contract.agent.pubkey, agent: true },
    });
    expect(taskButtons(parked)).toContain("send");
  });

  it("asks before sending work that ended or a person blocked", () => {
    expect(sendOnAssign("done")).toBe("ask");
    expect(sendOnAssign("blocked", "person")).toBe("ask");
    expect(sendOnAssign("blocked", "agent")).toBe("send");
    expect(sendOnAssign("backlog")).toBe("never");
  });

  it("accepts only the Work page's own route params", () => {
    const { channelId, taskId } = contract;
    expect(workRoute({ channel: channelId, task: taskId })).toEqual({
      channelId,
      taskId,
    });
    expect(workRoute()).toEqual({});
    for (const params of [{ channel: "x" }, { other: channelId }, [taskId]])
      expect(workRoute(params)).toBeUndefined();
  });
});
