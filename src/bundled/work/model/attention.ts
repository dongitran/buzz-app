import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Task } from "./types";

/** An agent that has not started after this long probably never will. */
export const NOT_PICKED_UP_SECS = 5 * 60;
/** Longer than the harness's 15-minute turn limit. */
export const STALLED_SECS = 20 * 60;
/** A send that has not been linked after this long did not go out. */
export const NOT_SENT_SECS = 60;

export type Attention =
  | "notSent"
  | "notPickedUp"
  | "repliedNotUpdated"
  | "replyNotDelivered"
  | "stalled"
  | "changedSinceSent";

/** What happened in the task's thread, read only for tasks that need a look. */
export type TaskActivity = Readonly<{
  /** Newest message of the assignee agent after the request. */
  agentRepliedAt?: number | undefined;
  /** A person's message after the agent's question that did not mention it. */
  unansweredAt?: number | undefined;
}>;

/** The hash a request message carries for its title and description. */
export function requestHash(title: string, description: string): string {
  return bytesToHex(sha256(utf8ToBytes(`${title}\n${description}`)));
}

function requestProblem(
  task: Task,
  now: number,
  activity: TaskActivity,
): Attention | undefined {
  const { dispatch, seq, status, startedAt } = task.content;
  // The current decision was never sent to the agent.
  if (dispatch?.seq !== seq) return "notSent";
  if (status === "in_progress")
    return startedAt !== undefined && now - startedAt > STALLED_SECS
      ? "stalled"
      : undefined;
  const age = now - dispatch.at;
  if (!dispatch.message && age > NOT_SENT_SECS) return "notSent";
  const { agentRepliedAt } = activity;
  if (agentRepliedAt !== undefined && agentRepliedAt > dispatch.at)
    return "repliedNotUpdated";
  return age > NOT_PICKED_UP_SECS ? "notPickedUp" : undefined;
}

/**
 * What a person should check on an agent's task, from stored data and its
 * thread: reactions are removed when a turn ends, so they prove nothing later.
 */
export function attention(
  task: Task,
  now: number,
  activity: TaskActivity = {},
): Attention | undefined {
  const { assignee, status, blockedBy, dispatch } = task.content;
  if (!assignee?.agent) return undefined;
  if (status === "blocked")
    return blockedBy === "agent" && activity.unansweredAt !== undefined
      ? "replyNotDelivered"
      : undefined;
  if (status !== "todo" && status !== "in_progress") return undefined;
  const problem = requestProblem(task, now, activity);
  if (problem) return problem;
  return dispatch?.hash === requestHash(task.title, task.content.description)
    ? undefined
    : "changedSinceSent";
}
