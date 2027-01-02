import type { Task, TaskStatus } from "./types";

const TASK_BUTTONS = [
  "send",
  "stop",
  "approve",
  "requestChanges",
  "reopen",
  "claim",
] as const;

export type TaskButton = (typeof TASK_BUTTONS)[number];

const SENDABLE: readonly TaskStatus[] = [
  // Stopping parks a task here, and Send is how it goes on.
  "backlog",
  "todo",
  "in_progress",
  "blocked",
  "in_review",
];
const STOPPABLE: readonly TaskStatus[] = ["todo", "in_progress", "blocked"];
/** Sending work here again would redo something that already ended. */
const ENDED: readonly TaskStatus[] = ["in_review", "done", "canceled"];

const isClosed = (status: TaskStatus) =>
  status === "done" || status === "canceled";

/** Whether a task offers each of its main actions. */
const OFFERS: Readonly<
  Record<TaskButton, (content: Task["content"]) => boolean>
> = {
  send: ({ assignee, status }) =>
    !!assignee?.agent && SENDABLE.includes(status),
  stop: ({ assignee, status }) =>
    !!assignee?.agent && STOPPABLE.includes(status),
  approve: ({ status }) => status === "in_review",
  // A comment needs somebody to read it.
  requestChanges: ({ assignee, status }) =>
    !!assignee && status === "in_review",
  reopen: ({ status }) => isClosed(status),
  claim: ({ assignee, status }) => !assignee && !isClosed(status),
};

/** The main actions of a task, for its panel; edit, move and assign are always offered. */
export function taskButtons(task: Task): readonly TaskButton[] {
  if (task.readOnly) return [];
  return TASK_BUTTONS.filter((button) => OFFERS[button](task.content));
}

/** Giving a task to an agent: send at once, ask first, or park it. */
export function sendOnAssign(
  status: TaskStatus,
  blockedBy?: "agent" | "person",
): "send" | "ask" | "never" {
  if (status === "backlog") return "never";
  // Somebody blocked it on purpose, or the work already ended.
  return ENDED.includes(status) || blockedBy === "person" ? "ask" : "send";
}

/** Whether moving an agent's task should ask "Send to the agent?". */
export function asksBeforeMove(task: Task, next: TaskStatus): boolean {
  const { status, assignee } = task.content;
  const active = (s: TaskStatus) => s === "todo" || s === "in_progress";
  return !!assignee?.agent && active(next) && !active(status);
}
