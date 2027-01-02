import { formatUsMonthDay } from "../../../shared/datetime";
import type { Attention } from "../model/attention";
import {
  CLOSED_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TITLE_MAX_BYTES,
  TITLE_MAX_CHARS,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from "../model/types";

export const STATUS_LABELS: Readonly<Record<TaskStatus, string>> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In progress",
  in_review: "In review",
  blocked: "Blocked",
  done: "Done",
  canceled: "Canceled",
};

export const PRIORITY_LABELS: Readonly<Record<TaskPriority, string>> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

export const PRIORITY_OPTIONS = TASK_PRIORITIES.map((value) => ({
  value,
  label: PRIORITY_LABELS[value],
}));

/** What a warning says on a task, and the button that answers it. */
export const ATTENTION: Readonly<
  Record<Attention, Readonly<{ text: string; button: string }>>
> = {
  notSent: { text: "Not sent", button: "Send" },
  notPickedUp: { text: "Not picked up", button: "Send again" },
  repliedNotUpdated: {
    text: "Replied, status not updated",
    button: "Open thread",
  },
  replyNotDelivered: {
    text: "Agent didn't get your reply",
    button: "Notify agent",
  },
  stalled: { text: "Might be stuck", button: "Continue" },
  changedSinceSent: {
    text: "Changed since sent",
    button: "Send new version",
  },
};

/** The viewer's local calendar day, written as `due` is stored. */
export function localDay(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dueTone(
  task: Task,
  today: string,
): "neutral" | "warning" | "danger" {
  const { due, status } = task.content;
  if (!due || CLOSED_STATUSES.includes(status)) return "neutral";
  if (due < today) return "danger";
  return due === today ? "warning" : "neutral";
}

export function dueLabel(due: string, today: string): string {
  // Without a zone, the date-time form is read as local time.
  const date = new Date(`${due}T00:00:00`);
  return formatUsMonthDay(date, due.slice(0, 4) !== today.slice(0, 4));
}

const urgency = (priority: TaskPriority) => TASK_PRIORITIES.indexOf(priority);

/** Most urgent first, then the earliest due date (none last), then the latest change. */
export function byUrgency(a: Task, b: Task): number {
  return (
    urgency(b.content.priority) - urgency(a.content.priority) ||
    (a.content.due ?? "9999").localeCompare(b.content.due ?? "9999") ||
    b.content.updatedAt - a.content.updatedAt
  );
}

/** "Send" the first time, then "Continue" for work under way, else "Send again". */
export function sendLabel(task: Task): string {
  const { dispatch, status } = task.content;
  if (!dispatch) return "Send";
  return status === "in_progress" || status === "blocked"
    ? "Continue"
    : "Send again";
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

export function titleError(title: string): string | undefined {
  const trimmed = title.trim();
  if (!trimmed) return "Write a title.";
  return byteLength(trimmed) > TITLE_MAX_BYTES
    ? "This title is too long."
    : undefined;
}

/** Cuts `text` to `max` UTF-16 units without splitting a character. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = "";
  for (const char of text) {
    if (kept.length + char.length > max) break;
    kept += char;
  }
  return kept;
}

/** A title a task can carry, from a message's first line. */
export function titleFrom(content: string): string {
  const line = content
    .split("\n")
    .map((part) => part.replace(/\p{Cc}/gu, " ").trim())
    .find(Boolean);
  let title = "";
  for (const char of clip(line ?? "", TITLE_MAX_CHARS)) {
    if (byteLength(title + char) > TITLE_MAX_BYTES) break;
    title += char;
  }
  return title;
}
