import { requestHash } from "./attention";
import { changedSince, mergeEdit } from "./merge";
import type { Moved, Opening } from "./message";
import { DUE_DAY } from "./parse";
import { sendOnAssign, taskButtons } from "./rules";
import {
  type Assignee,
  CLOSED_STATUSES,
  COMMENT_MAX_CHARS,
  DESCRIPTION_MAX_CHARS,
  type Dispatch,
  type NewTask,
  type Task,
  type TaskAction,
  type TaskContent,
  type TaskPatch,
  type TaskStatus,
  TITLE_MAX_BYTES,
  TITLE_MAX_CHARS,
} from "./types";

/** What has to happen in the thread once a revision is written. */
export type Effects = Readonly<{
  /** The agent whose turn this decision ends. */
  cancel?: string | undefined;
  /** Ask the assignee agent to work. */
  request?: Opening | undefined;
  /** Tell a person. */
  tell?:
    | Readonly<{
        kind: "assigned";
        pubkey: string;
        previous?: string | undefined;
      }>
    | Readonly<{ kind: "changes"; pubkey: string; comment: string }>
    | undefined;
  /** Leave the approval note in the thread. */
  approved?: boolean | undefined;
  /** Note in the thread that the task was closed or reopened. */
  moved?: Moved | undefined;
  /** Note in the thread of the message a task was made from. */
  created?: boolean | undefined;
}>;

type Write = Readonly<{
  kind: "write";
  title: string;
  content: TaskContent;
  effects: Effects;
}>;

type Refused = Readonly<{
  kind: "refused";
  reason: "changed" | "failed" | "unsupported";
  message: string;
}>;

export type Decision =
  | Write
  | Refused
  | Readonly<{ kind: "unchanged" }>
  | Readonly<{ kind: "delete"; effects: Effects }>;

/** Who acts, and when (Unix seconds). */
export type Actor = Readonly<{ viewer: string; now: number }>;

/** A reply changes nothing on the task, so it is not decided here. */
export type WriteAction = Exclude<TaskAction, { kind: "reply" }>;

export const CHANGED_MESSAGE =
  "Someone else changed this task. Check the new version and try again.";
export const READ_ONLY_MESSAGE =
  "This task was saved by a newer version of Work, so it can't be changed here.";

const UNCHANGED = { kind: "unchanged" } as const;

const refused = (
  message: string,
  reason: Refused["reason"] = "failed",
): Refused => ({ kind: "refused", reason, message });

/** Whether an agent may still be working on the task, or waiting to. */
export function isWaiting(content: TaskContent): boolean {
  const { assignee, status, blockedBy } = content;
  if (!assignee?.agent) return false;
  if (status === "blocked") return blockedBy === "agent";
  return status === "todo" || status === "in_progress";
}

const stopped = ({ content }: Task) =>
  isWaiting(content) ? content.assignee?.pubkey : undefined;

/** The time that entering a status records. */
const STAMPS: Partial<
  Record<TaskStatus, "startedAt" | "finishedAt" | "completedAt">
> = {
  in_progress: "startedAt",
  in_review: "finishedAt",
  done: "completedAt",
};

/** `content` in `status`, with the times that entering it sets or clears. */
function withStatus(
  content: TaskContent,
  status: TaskStatus,
  now: number,
): TaskContent {
  if (status === content.status) return content;
  const cleared =
    status === "todo" || status === "backlog"
      ? {
          startedAt: undefined,
          finishedAt: undefined,
          completedAt: undefined,
        }
      : {};
  const stamp = STAMPS[status];
  return {
    ...content,
    ...cleared,
    ...(stamp ? { [stamp]: now } : {}),
    status,
    // Only a person blocks a task here; agents write their own revisions.
    blockedBy: status === "blocked" ? "person" : undefined,
  };
}

/** The next content: `bump` counts a decision the assignee has to follow. */
const step = (
  head: Task,
  actor: Actor,
  status: TaskStatus,
  bump: boolean,
): TaskContent => ({
  ...withStatus(head.content, status, actor.now),
  seq: head.content.seq + (bump ? 1 : 0),
  updatedAt: actor.now,
});

/** `content` with the request that is about to be sent for it. */
const asked = (
  content: TaskContent,
  title: string,
  actor: Actor,
): TaskContent => ({
  ...content,
  dispatch: {
    seq: content.seq,
    by: actor.viewer,
    at: actor.now,
    hash: requestHash(title, content.description),
  },
});

function opening(head: Task, takeover = false): Opening {
  const { dispatch, description } = head.content;
  if (!dispatch) return { kind: "new" };
  if (takeover) return { kind: "takeover" };
  const same = dispatch.hash === requestHash(head.title, description);
  return { kind: same ? "again" : "changed" };
}

const write = (
  head: Task,
  content: TaskContent,
  effects: Effects = {},
): Write => ({ kind: "write", title: head.title, content, effects });

/** A write that also asks the agent, with `how` opening the message. */
const request = (
  head: Task,
  content: TaskContent,
  actor: Actor,
  how: Opening,
  cancel?: string,
): Write =>
  write(head, asked(content, head.title, actor), { request: how, cancel });

function send(head: Task, actor: Actor): Decision {
  if (!taskButtons(head).includes("send"))
    return refused("Only an agent's task that has not ended can be sent.");
  return request(head, step(head, actor, "todo", true), actor, opening(head));
}

function stop(head: Task, actor: Actor): Decision {
  if (!taskButtons(head).includes("stop")) return UNCHANGED;
  return write(head, step(head, actor, "backlog", true), {
    cancel: head.content.assignee?.pubkey,
  });
}

function handToAgent(
  head: Task,
  agent: Assignee,
  sendNow: boolean,
  actor: Actor,
): Decision {
  const { status, blockedBy } = head.content;
  const mode = sendOnAssign(status, blockedBy);
  const sends = sendNow && mode !== "never";
  // Work in progress or waiting for an answer is not started by the new agent.
  const target = sends || mode === "send" ? "todo" : status;
  const content = { ...step(head, actor, target, true), assignee: agent };
  const cancel = stopped(head);
  return sends
    ? request(head, content, actor, opening(head, true), cancel)
    : write(head, content, { cancel });
}

function handToPerson(
  head: Task,
  person: Assignee | undefined,
  actor: Actor,
): Decision {
  const { assignee: previous, status } = head.content;
  const fromAgent = !!previous?.agent;
  const parked = status === "in_progress" || status === "blocked";
  const target = fromAgent && parked ? "todo" : status;
  const content = {
    ...step(head, actor, target, fromAgent),
    assignee: person,
  };
  const tell =
    person && person.pubkey !== actor.viewer
      ? ({
          kind: "assigned",
          pubkey: person.pubkey,
          previous: previous?.pubkey,
        } as const)
      : undefined;
  return write(head, content, { cancel: stopped(head), tell });
}

/** The stored shape only; callers may pass a richer assignee. */
const plain = (assignee: Assignee | undefined): Assignee | undefined =>
  assignee && { pubkey: assignee.pubkey, agent: assignee.agent };

function assign(
  head: Task,
  next: Assignee | undefined,
  sendNow: boolean,
  actor: Actor,
): Decision {
  if (next?.pubkey === head.content.assignee?.pubkey) return UNCHANGED;
  return next?.agent
    ? handToAgent(head, { pubkey: next.pubkey, agent: true }, sendNow, actor)
    : handToPerson(head, plain(next), actor);
}

/** What the thread hears about a move; other moves leave no note. */
function movedAs(from: TaskStatus, to: TaskStatus): Moved | undefined {
  if (to === "done" || to === "canceled") return to;
  return CLOSED_STATUSES.includes(from) ? "reopened" : undefined;
}

/** To "todo" or "in_progress": the only moves that can ask the agent. */
function resume(
  head: Task,
  target: TaskStatus,
  sendNow: boolean,
  actor: Actor,
): Decision {
  const { status, assignee } = head.content;
  if (assignee?.agent && sendNow)
    return request(head, step(head, actor, "todo", true), actor, opening(head));
  // A request for work that had ended must not stay open.
  const ended =
    status === "in_review" || status === "done" || status === "canceled";
  return write(head, step(head, actor, target, ended), {
    moved: movedAs(status, target),
  });
}

function move(
  head: Task,
  target: TaskStatus,
  sendNow: boolean,
  actor: Actor,
): Decision {
  if (target === head.content.status) return UNCHANGED;
  if (target === "todo" || target === "in_progress")
    return resume(head, target, sendNow, actor);
  return write(head, step(head, actor, target, true), {
    cancel: stopped(head),
    moved: movedAs(head.content.status, target),
  });
}

function approve(head: Task, actor: Actor): Decision {
  if (head.content.status !== "in_review")
    return refused("Only a task in review can be approved.");
  return write(head, step(head, actor, "done", true), { approved: true });
}

function requestChanges(head: Task, comment: string, actor: Actor): Decision {
  const text = comment.trim();
  if (!text) return refused("Say what should change.");
  if ([...text].length > COMMENT_MAX_CHARS)
    return refused(`Comments can have up to ${COMMENT_MAX_CHARS} characters.`);
  const { status, assignee } = head.content;
  if (status !== "in_review" || !assignee)
    return refused("Only an assigned task in review can be sent back.");
  const content = step(head, actor, "todo", true);
  if (assignee.agent)
    return request(head, content, actor, { kind: "changes", comment: text });
  return write(head, content, {
    tell: { kind: "changes", pubkey: assignee.pubkey, comment: text },
  });
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

function titleProblem(title: string): string | undefined {
  if (!title) return "Give the task a title.";
  if (/[\p{Cc}\u2028\u2029]/u.test(title))
    return "The title has to be one line, without control characters.";
  const long =
    [...title].length > TITLE_MAX_CHARS || bytes(title) > TITLE_MAX_BYTES;
  return long
    ? `The title is too long (up to ${TITLE_MAX_CHARS} characters).`
    : undefined;
}

function descriptionProblem(text: string): string | undefined {
  // The relay's database cannot store a NUL.
  if (text.includes("\u0000"))
    return "The description has a character that can't be saved.";
  return [...text].length > DESCRIPTION_MAX_CHARS
    ? `The description is too long (up to ${DESCRIPTION_MAX_CHARS} characters).`
    : undefined;
}

function dueProblem(due: string | undefined): string | undefined {
  if (due === undefined) return undefined;
  const day = new Date(`${due}T00:00:00Z`);
  // `Date` rolls 30 February over into March instead of refusing it.
  const real =
    DUE_DAY.test(due) &&
    !Number.isNaN(day.getTime()) &&
    day.toISOString().startsWith(due);
  return real ? undefined : "The due date is not a real day.";
}

/** Only what this edit changes is checked; other writers' values stay. */
function editProblem(
  head: Task,
  title: string,
  content: TaskContent,
): string | undefined {
  const { description, due } = content;
  return (
    (title === head.title ? undefined : titleProblem(title)) ??
    (description === head.content.description
      ? undefined
      : descriptionProblem(description)) ??
    (due === head.content.due ? undefined : dueProblem(due))
  );
}

function edit(
  base: Task,
  head: Task,
  patch: TaskPatch,
  actor: Actor,
): Decision {
  const merged = mergeEdit(base, head, patch);
  if (merged.changed) return refused(CHANGED_MESSAGE, "changed");
  if (!merged.touched) return UNCHANGED;
  const { title, content } = merged;
  const problem = editProblem(head, title, content);
  if (problem) return refused(problem);
  return {
    kind: "write",
    title,
    content: { ...content, updatedAt: actor.now },
    effects: {},
  };
}

function byKind(
  base: Task,
  head: Task,
  action: WriteAction,
  actor: Actor,
): Decision {
  switch (action.kind) {
    case "send":
      return send(head, actor);
    case "stop":
      return stop(head, actor);
    case "assign":
      return assign(head, action.assignee, action.send, actor);
    case "move":
      return move(head, action.status, action.send, actor);
    case "approve":
      return approve(head, actor);
    case "requestChanges":
      return requestChanges(head, action.comment, actor);
    case "edit":
      return edit(base, head, action.patch, actor);
    case "delete":
      return { kind: "delete", effects: { cancel: stopped(head) } };
  }
}

/** What `action`, decided on `base`, does to the current `head`. */
export function decide(
  base: Task,
  head: Task,
  action: WriteAction,
  actor: Actor,
): Decision {
  if (head.readOnly) return refused(READ_ONLY_MESSAGE, "unsupported");
  if (changedSince(base, head, action))
    return refused(CHANGED_MESSAGE, "changed");
  return byKind(base, head, action, actor);
}

/**
 * The request that was written for the current decision but whose message was
 * never linked; sending again looks for that message first.
 */
export function unlinkedRequest(task: Task): Dispatch | undefined {
  const { dispatch, seq, status, assignee, description } = task.content;
  if (!assignee?.agent || status !== "todo") return undefined;
  if (!dispatch || dispatch.message || dispatch.seq !== seq) return undefined;
  return dispatch.hash === requestHash(task.title, description)
    ? dispatch
    : undefined;
}

export type Creation = Write | Refused;

/** A request is sent at once only for an agent's task that starts in "todo". */
function firstContent(
  input: NewTask,
  assignee: Assignee | undefined,
  actor: Actor,
): TaskContent {
  const { description, status, priority, due, source } = input;
  return {
    v: 1,
    description,
    status,
    priority,
    ...(due ? { due } : {}),
    ...(assignee ? { assignee } : {}),
    seq: assignee?.agent && status === "todo" ? 1 : 0,
    ...(source ? { source: source.messageId } : {}),
    createdBy: actor.viewer,
    createdAt: actor.now,
    updatedAt: actor.now,
  };
}

function firstEffects(content: TaskContent, viewer: string): Effects {
  const { assignee, source } = content;
  if (assignee?.agent && content.seq) return { request: { kind: "new" } };
  if (assignee && !assignee.agent && assignee.pubkey !== viewer)
    return { tell: { kind: "assigned", pubkey: assignee.pubkey } };
  // The thread of the message hears about the task even when nothing else says so.
  return source ? { created: true } : {};
}

/** The first revision of a new task, and what to post for it. */
export function creation(input: NewTask, actor: Actor): Creation {
  const title = input.title.trim();
  const problem =
    titleProblem(title) ??
    descriptionProblem(input.description) ??
    dueProblem(input.due);
  if (problem) return refused(problem);
  const content = firstContent(input, plain(input.assignee), actor);
  const effects = firstEffects(content, actor.viewer);
  return {
    kind: "write",
    title,
    content: effects.request ? asked(content, title, actor) : content,
    effects,
  };
}

/**
 * What a deleted task comes back as: its last content, except that an agent's
 * running or waiting work returns to "todo", since its turn was cancelled.
 */
export function restoredContent(last: Task, actor: Actor): TaskContent {
  const { assignee, status, seq } = last.content;
  const interrupted =
    !!assignee?.agent && (status === "in_progress" || status === "blocked");
  const content = interrupted
    ? withStatus(last.content, "todo", actor.now)
    : last.content;
  return { ...content, seq: seq + 1, updatedAt: actor.now };
}
