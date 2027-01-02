import type { ChannelSummary } from "../../../features/relay/contracts";
import type { EventData } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import { type Effects, unlinkedRequest } from "../model/actions";
import {
  approvedNote,
  assignedMessage,
  CANCEL_MESSAGE,
  changesMessage,
  createdNote,
  movedNote,
  type Opening,
  requestMessage,
} from "../model/message";
import { parseRevision } from "../model/parse";
import { updateRevision } from "../model/revision";
import type { Dispatch, Task } from "../model/types";
import { findRequest, post, postToThread } from "./messages";
import { isMember, namesOf } from "./people";
import { readHead } from "./reads";
import { writeRevision } from "./writes";

const LINK_ATTEMPTS = 3;

export type Followed = Readonly<{
  task: Task;
  /** A `!cancel` went out. */
  stopSent?: boolean | undefined;
  warning?: "notSent" | "notStopped" | undefined;
}>;

/** "none" when there was no turn to stop. */
type Stopped = "sent" | "none" | "failed";

type Sent = Readonly<{ task: Task; sent: boolean }>;

type Link = Readonly<{
  root?: string | undefined;
  /** The deleted root a new message takes over from. */
  replaced?: string | undefined;
  message?: Readonly<{ id: string; seq: number }> | undefined;
}>;

const now = () => Math.floor(Date.now() / 1000);

export function taskOf(event: EventData): Task | undefined {
  const parsed = parseRevision(event);
  return parsed?.kind === "live" ? parsed.task : undefined;
}

/** The dispatch with its message, while that request is still the latest. */
function linkedDispatch(
  dispatch: Dispatch | undefined,
  message: Link["message"],
) {
  if (!dispatch || dispatch.seq !== message?.seq) return undefined;
  return dispatch.message === message.id
    ? undefined
    : { ...dispatch, message: message.id };
}

/** The head with the link applied; undefined when it already holds it. */
function withLink(task: Task, link: Link) {
  const root =
    !task.root || task.root === link.replaced ? link.root : task.root;
  const dispatch = linkedDispatch(task.content.dispatch, link.message);
  if (root === task.root && !dispatch) return undefined;
  return {
    title: task.title,
    root,
    content: {
      ...task.content,
      ...(dispatch ? { dispatch } : {}),
      updatedAt: now(),
    },
  };
}

async function writeLink(
  session: RelaySession,
  channelId: string,
  id: string,
  link: Link,
): Promise<Task | undefined> {
  for (let attempt = 0; attempt < LINK_ATTEMPTS; attempt++) {
    const head = await readHead(session, channelId, id);
    if (head?.kind !== "live" || head.task.readOnly) return undefined;
    const next = withLink(head.task, link);
    if (!next) return head.task;
    const template = updateRevision(head.task, next, now());
    const written = await writeRevision(session, template, channelId, id);
    if (written.status === "written") return taskOf(written.event);
    if (written.status !== "conflict") return undefined;
  }
  return undefined;
}

/** Records the request message and the thread on the task. The message is
 * sent whatever happens here: a missing link shows as "Not sent", and Send
 * then finds the message instead of sending another. */
export const linkTask = (
  session: RelaySession,
  task: Task,
  link: Link,
): Promise<Task | undefined> =>
  writeLink(session, task.channelId, task.id, link).catch(() => undefined);

/** Links a request that went out but was never recorded. */
export async function linkSent(
  session: RelaySession,
  task: Task,
): Promise<Task | undefined> {
  const dispatch = unlinkedRequest(task);
  if (!dispatch) return undefined;
  const found = await findRequest(session, task, dispatch.by, {
    seq: dispatch.seq,
    agent: task.content.assignee?.pubkey,
  }).catch(() => undefined);
  if (!found) return undefined;
  const linked = await linkTask(session, task, {
    root: found.root,
    message: { id: found.id, seq: dispatch.seq },
  });
  return linked ?? task;
}

/** The request message of a dispatch, if it went out. */
async function sentRequest(
  session: RelaySession,
  task: Task,
  dispatch: Dispatch,
  agent: string,
): Promise<string | undefined> {
  if (dispatch.message) return dispatch.message;
  const found = await findRequest(session, task, dispatch.by, {
    seq: dispatch.seq,
    agent,
  }).catch(() => undefined);
  return found?.id;
}

/** `!cancel` as a reply to `parent`, which ends the agent's turn there. */
async function stopTurn(
  session: RelaySession,
  channelId: string,
  agent: string,
  root: string,
  parent: string,
): Promise<boolean> {
  const send = (to: string) =>
    post(session, channelId, CANCEL_MESSAGE, [agent], { root, parent: to });
  const sent = await send(parent);
  if (sent.ok) return true;
  // The request itself was deleted: its thread still reaches the agent.
  if (!sent.gone || parent === root) return false;
  return (await send(root)).ok;
}

/** Stops the turn of an agent that was asked to work on `before`. */
async function cancel(
  session: RelaySession,
  channel: ChannelSummary,
  before: Task,
  agent: string,
): Promise<Stopped> {
  const { dispatch } = before.content;
  if (!dispatch || !isMember(channel, agent)) return "none";
  const message = await sentRequest(session, before, dispatch, agent);
  const root = before.root ?? message;
  if (!root) return "none";
  const parent = message ?? root;
  const sent = await stopTurn(session, channel.id, agent, root, parent);
  return sent ? "sent" : "failed";
}

async function requestAgent(
  session: RelaySession,
  task: Task,
  agent: string,
  opening: Opening,
): Promise<Sent> {
  const name = await namesOf(session, [agent]);
  const { content } = task;
  const text = requestMessage({
    agentName: name(agent),
    channelId: task.channelId,
    taskId: task.id,
    seq: content.seq,
    title: task.title,
    description: content.description,
    priority: content.priority,
    due: content.due,
    opening,
  });
  // Without a root, an earlier request of mine may already have a thread.
  const root =
    task.root ??
    (
      await findRequest(session, task, session.viewer ?? "").catch(
        () => undefined,
      )
    )?.root;
  const posted = await postToThread(
    session,
    task.channelId,
    text,
    [agent],
    root,
  );
  if (!posted.ok) return { task, sent: false };
  const linked = await linkTask(session, task, {
    root: posted.root,
    replaced: posted.replaced,
    message: { id: posted.id, seq: content.seq },
  });
  return { task: linked ?? task, sent: true };
}

/** Posts into the thread; a message that starts one becomes the task's root. */
async function note(
  session: RelaySession,
  task: Task,
  text: string,
  mentions: readonly string[] = [],
): Promise<Sent> {
  const posted = await postToThread(
    session,
    task.channelId,
    text,
    mentions,
    task.root,
  );
  if (!posted.ok) return { task, sent: false };
  if (posted.root === task.root) return { task, sent: true };
  const linked = await linkTask(session, task, {
    root: posted.root,
    replaced: posted.replaced,
  });
  return { task: linked ?? task, sent: true };
}

async function tellPerson(
  session: RelaySession,
  task: Task,
  tell: NonNullable<Effects["tell"]>,
): Promise<Sent> {
  const previous = tell.kind === "assigned" ? tell.previous : undefined;
  const name = await namesOf(
    session,
    previous ? [tell.pubkey, previous] : [tell.pubkey],
  );
  const about = {
    title: task.title,
    channelId: task.channelId,
    taskId: task.id,
    name: name(tell.pubkey),
  };
  const text =
    tell.kind === "assigned"
      ? assignedMessage({
          ...about,
          previousName: previous && name(previous),
        })
      : changesMessage({ ...about, comment: tell.comment });
  // Nobody needs a notification about their own comment.
  const mentions = tell.pubkey === session.viewer ? [] : [tell.pubkey];
  return note(session, task, text, mentions);
}

/** The note that only a task with a thread gets, mentioning nobody. */
function threadNote(task: Task, effects: Effects): string | undefined {
  if (!task.root) return undefined;
  if (effects.approved) return approvedNote(task.title);
  return effects.moved && movedNote(effects.moved, task.title);
}

function announce(
  session: RelaySession,
  task: Task,
  effects: Effects,
): Promise<Sent> {
  const agent = task.content.assignee?.pubkey;
  if (effects.request && agent)
    return requestAgent(session, task, agent, effects.request);
  if (effects.tell) return tellPerson(session, task, effects.tell);
  const noted = threadNote(task, effects);
  if (noted) return note(session, task, noted);
  if (effects.created)
    return note(
      session,
      task,
      createdNote({
        title: task.title,
        channelId: task.channelId,
        taskId: task.id,
      }),
    );
  return Promise.resolve({ task, sent: true });
}

/** What follows a written revision: `!cancel` first, then the new message. */
export async function follow(
  session: RelaySession,
  channel: ChannelSummary,
  before: Task,
  after: Task,
  effects: Effects,
): Promise<Followed> {
  const stopped = effects.cancel
    ? await cancel(session, channel, before, effects.cancel)
    : "none";
  const { task, sent } = await announce(session, after, effects);
  if (stopped === "failed") return { task, warning: "notStopped" };
  return {
    task,
    ...(stopped === "sent" ? { stopSent: true } : {}),
    ...(sent ? {} : { warning: "notSent" }),
  };
}
