import { workLink } from "./link";
import type { TaskPriority } from "./types";

/** Sent as a reply mentioning the agent to stop its turn in that thread. */
export const CANCEL_MESSAGE = "!cancel";

export type Opening =
  | Readonly<{ kind: "new" }>
  /** Send again or continue. */
  | Readonly<{ kind: "again" }>
  | Readonly<{ kind: "takeover" }>
  | Readonly<{ kind: "changed" }>
  | Readonly<{ kind: "changes"; comment: string }>;

const OPENINGS = {
  // A stopped turn takes its session with it: the next one starts from nothing.
  again:
    "Read the thread first, then continue this task from where it stopped.",
  takeover: "Take over this task. Read the thread first.",
  changed: "This task changed. Follow this version.",
} as const;

const PRIORITY_NAMES = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
} as const;

export type RequestInput = Readonly<{
  agentName: string;
  channelId: string;
  taskId: string;
  seq: number;
  title: string;
  description: string;
  priority: TaskPriority;
  due?: string | undefined;
  opening: Opening;
}>;

/** The line before the link, which the agent's tools read. */
export function requestMarker(taskId: string, seq: number): string {
  return `Task ${taskId} · seq ${seq}`;
}

function openingLine(opening: Opening): string | undefined {
  if (opening.kind === "new") return undefined;
  if (opening.kind === "changes")
    return `Changes requested: ${opening.comment.trim()}`;
  return OPENINGS[opening.kind];
}

const block = (...lines: (string | undefined)[]) =>
  lines.filter(Boolean).join("\n");

/**
 * The signed request an agent works from. Its last two lines are the request
 * marker and the task link: the agent's tools trust only those two.
 */
export function requestMessage(input: RequestInput): string {
  const { channelId, taskId, priority, due } = input;
  const meta = [
    priority === "none" ? undefined : `Priority: ${PRIORITY_NAMES[priority]}`,
    due ? `Due: ${due}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return [
    block(`@${input.agentName} **${input.title}**`, openingLine(input.opening)),
    input.description.trim() || undefined,
    block(
      meta || undefined,
      requestMarker(taskId, input.seq),
      workLink({ channelId, taskId }),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

type Linked = Readonly<{ title: string; channelId: string; taskId: string }>;

const taskLines = ({ title, channelId, taskId }: Linked) =>
  `**${title}**\n${workLink({ channelId, taskId })}`;

/** Mentions a person who was given the task. */
export function assignedMessage(
  input: Linked & Readonly<{ name: string; previousName?: string | undefined }>,
): string {
  const was = input.previousName ? ` (was @${input.previousName})` : "";
  return `@${input.name} this task is yours now${was}:\n${taskLines(input)}`;
}

/** Mentions a person whose finished work needs changes. */
export function changesMessage(
  input: Linked & Readonly<{ name: string; comment: string }>,
): string {
  return `@${input.name} changes requested: ${input.comment.trim()}\n${taskLines(input)}`;
}

/** Asks the agent to read an answer that did not mention it. */
export function nudgeMessage(agentName: string): string {
  return `@${agentName} please read my answer above and continue.`;
}

/** What a person did to close a task or take it up again. */
export type Moved = "done" | "canceled" | "reopened";

const MOVED = {
  done: "✅ Done",
  canceled: "🚫 Canceled",
  reopened: "🔁 Reopened",
} as const satisfies Readonly<Record<Moved, string>>;

/** Left in the thread, without a mention, when a person moves a task so. */
export function movedNote(moved: Moved, title: string): string {
  return `${MOVED[moved]}: **${title}**`;
}

/** Left in the thread, without a mention, when a task is approved. */
export function approvedNote(title: string): string {
  return `✅ Approved: **${title}**`;
}

/** Left in the thread of a message a task was made from, when nothing else is sent. */
export function createdNote(input: Linked): string {
  return `📋 Task created:\n${taskLines(input)}`;
}
