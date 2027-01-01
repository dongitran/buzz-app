import type { Task, TaskStatus } from "./types";

export type TaskButton =
  | "send"
  | "stop"
  | "approve"
  | "requestChanges"
  | "reopen"
  | "claim";

const SENDABLE: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "blocked",
  "in_review",
];
const STOPPABLE: readonly TaskStatus[] = ["todo", "in_progress", "blocked"];
/** Sending work here again would redo something that already ended. */
const ENDED: readonly TaskStatus[] = ["in_review", "done", "canceled"];

/** The main actions of a task, for its panel; edit, move and assign are always offered. */
export function taskButtons(task: Task): readonly TaskButton[] {
  if (task.readOnly) return [];
  const { status, assignee } = task.content;
  const buttons: TaskButton[] = [];
  if (assignee?.agent && SENDABLE.includes(status)) buttons.push("send");
  if (assignee?.agent && STOPPABLE.includes(status)) buttons.push("stop");
  if (status === "in_review") buttons.push("approve", "requestChanges");
  if (status === "done" || status === "canceled") buttons.push("reopen");
  else if (!assignee) buttons.push("claim");
  return buttons;
}

/** Giving a task in `status` to an agent: send at once, ask first, or park it. */
export function sendOnAssign(status: TaskStatus): "send" | "ask" | "never" {
  if (status === "backlog") return "never";
  return ENDED.includes(status) ? "ask" : "send";
}

/** Whether moving an agent's task should ask "Send to the agent?". */
export function asksBeforeMove(task: Task, next: TaskStatus): boolean {
  const { status, assignee } = task.content;
  const active = (s: TaskStatus) => s === "todo" || s === "in_progress";
  return !!assignee?.agent && active(next) && !active(status);
}
