import { describe, expect, it } from "vitest";
import { requestHash } from "./attention";
import contract from "./fixtures/contract.json";
import { derivedTaskId } from "./ids";
import { parseWorkLink } from "./link";
import { requestMessage, type RequestInput } from "./message";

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
