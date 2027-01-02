import type { ChannelSummary } from "../../../features/relay/contracts";
import type { RelayEvent } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import {
  type Actor,
  creation,
  type Decision,
  decide,
  type Effects,
  READ_ONLY_MESSAGE,
  restoredContent,
  type WriteAction,
} from "../model/actions";
import { derivedTaskId } from "../model/ids";
import { parseRevision } from "../model/parse";
import {
  createRevision,
  deleteRevision,
  restoreRevision,
  updateRevision,
} from "../model/revision";
import type {
  ActionResult,
  NewTask,
  Task,
  TaskAction,
  TaskRead,
} from "../model/types";
import { follow, linkSent, linkTask, taskOf } from "./effects";
import { postToThread } from "./messages";
import { channelReady, findChannel, isMember, namesOf } from "./people";
import { findByRoot, readHead, readRevisions, taskRead } from "./reads";
import { writeRevision, type Written } from "./writes";

/** How often a write that lost to somebody else's is decided again. */
const ATTEMPTS = 3;

/** Hears every head this controller writes. */
export type Note = (read: TaskRead, channelId: string, id: string) => void;

type Access = Readonly<{ channel: ChannelSummary; viewer: string }>;
type Writing = Extract<Decision, { kind: "write" | "delete" }>;
type Refusal = Extract<ActionResult, { ok: false }>;

const fail = (
  reason: "changed" | "denied" | "notFound" | "unsupported" | "failed",
  message: string,
): Refusal => ({ ok: false, reason, message });

const existing = (taskId: string): ActionResult => ({
  ok: false,
  reason: "exists",
  taskId,
  message: "This thread already has a task.",
});

const unsaved = (written: Exclude<Written, { status: "written" }>): Refusal =>
  written.status === "denied" || written.status === "failed"
    ? fail(written.status, written.message)
    : fail("failed", "The relay refused the change. Try again.");

const actor = (viewer: string): Actor => ({
  viewer,
  now: Math.floor(Date.now() / 1000),
});

/** Every action answers with a result; nothing is thrown at the UI. */
async function guard(run: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await run();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail("failed", `Couldn't finish: ${reason}`);
  }
}

const unrestorable = (last: Task | undefined): Refusal =>
  last
    ? fail("unsupported", READ_ONLY_MESSAGE)
    : fail("notFound", "There is nothing to restore.");

/** Who must be in the channel for this decision to reach them. */
function recipient(action: WriteAction, decision: Writing): string | undefined {
  if (action.kind === "assign") return action.assignee?.pubkey;
  if (decision.kind === "delete") return undefined;
  if (decision.effects.request) return decision.content.assignee?.pubkey;
  return decision.effects.tell?.pubkey;
}

async function notMember(
  session: RelaySession,
  channel: ChannelSummary,
  pubkey: string | undefined,
): Promise<string | undefined> {
  if (!pubkey || isMember(channel, pubkey)) return undefined;
  const name = await namesOf(session, [pubkey]);
  return `${name(pubkey)} isn't in #${channel.name}.`;
}

/** `create`, `run` and `restore`, one action per task at a time. */
export class WorkActions {
  private readonly session: RelaySession;
  private readonly note: Note;
  private readonly queue = new Map<string, Promise<ActionResult>>();

  constructor(session: RelaySession, note: Note) {
    this.session = session;
    this.note = note;
  }

  readonly create = (input: NewTask): Promise<ActionResult> =>
    guard(async (): Promise<ActionResult> => {
      const who = await this.access(input.channelId);
      if ("ok" in who) return who;
      if (who.channel.channelType !== "stream" || who.channel.huddle)
        return fail("failed", "Tasks can only be made in stream channels.");
      const first = creation(input, actor(who.viewer));
      if (first.kind === "refused") return fail(first.reason, first.message);
      const absent = await notMember(
        this.session,
        who.channel,
        first.content.assignee?.pubkey,
      );
      if (absent) return fail("failed", absent);
      const id = input.source
        ? derivedTaskId(who.channel.id, input.source.threadRootId)
        : crypto.randomUUID();
      return this.exclusive(id, () => this.add(who, input, first, id));
    });

  readonly run = (base: Task, action: TaskAction): Promise<ActionResult> =>
    this.exclusive(base.id, async (): Promise<ActionResult> => {
      const who = await this.access(base.channelId);
      if ("ok" in who) return who;
      return action.kind === "reply"
        ? this.reply(who, base, action.text)
        : this.change(who, base, action);
    });

  readonly restore = (channelId: string, id: string): Promise<ActionResult> =>
    this.exclusive(id, async (): Promise<ActionResult> => {
      const who = await this.access(channelId);
      if ("ok" in who) return who;
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const result = await this.bringBack(who.viewer, channelId, id);
        if (result !== "retry") return result;
      }
      return fail("changed", "The task keeps changing. Try again.");
    });

  private exclusive(
    id: string,
    run: () => Promise<ActionResult>,
  ): Promise<ActionResult> {
    const prior: Promise<unknown> = this.queue.get(id) ?? Promise.resolve();
    const next = prior.then(() => guard(run));
    this.queue.set(id, next);
    void next.then(() => {
      if (this.queue.get(id) === next) this.queue.delete(id);
    });
    return next;
  }

  /** The head a write is decided on. */
  private head(channelId: string, id: string) {
    return readHead(this.session, channelId, id);
  }

  private async access(channelId: string): Promise<Access | Refusal> {
    await channelReady(this.session, channelId);
    const channel = findChannel(this.session, channelId);
    const { viewer } = this.session;
    if (!viewer || !channel?.viewerMembership?.joined)
      return fail("denied", "You're not a member of this channel.");
    if (channel.readOnly || channel.archived)
      return fail("denied", "You can't change tasks in this channel.");
    return { channel, viewer };
  }

  /** Reports a revision just saved; the task it holds, unless deleted. */
  private written(event: RelayEvent): Task | undefined {
    const parsed = parseRevision(event);
    if (!parsed) return undefined;
    const task = parsed.kind === "live" ? parsed.task : parsed;
    this.note(taskRead(parsed), task.channelId, task.id);
    return taskOf(event);
  }

  private async follow(
    channel: ChannelSummary,
    before: Task,
    after: Task,
    effects: Effects,
  ): Promise<ActionResult> {
    const followed = await follow(
      this.session,
      channel,
      before,
      after,
      effects,
    );
    const { task } = followed;
    // A link written after the first revision.
    if (task !== after)
      this.note({ state: "live", task }, task.channelId, task.id);
    return { ok: true, ...followed };
  }

  private async commit(
    channel: ChannelSummary,
    head: Task,
    decision: Writing,
    deleting: boolean,
  ): Promise<ActionResult | "retry"> {
    const now = Math.floor(Date.now() / 1000);
    const template =
      decision.kind === "delete"
        ? deleteRevision(head, now)
        : updateRevision(head, decision, now);
    const saved = await writeRevision(
      this.session,
      template,
      head.channelId,
      head.id,
    );
    if (saved.status === "conflict") return "retry";
    if (saved.status === "deleted")
      return deleting
        ? { ok: true, task: head }
        : fail("notFound", "This task was deleted.");
    if (saved.status !== "written") return unsaved(saved);
    // A deletion has no task: the last live one answers for it.
    const after = this.written(saved.event) ?? head;
    return this.follow(channel, head, after, decision.effects);
  }

  /** Decides `action` against the current head and carries it out. */
  private async apply(
    { channel, viewer }: Access,
    base: Task,
    head: Task,
    action: WriteAction,
  ): Promise<ActionResult | "retry"> {
    const decision = decide(base, head, action, actor(viewer));
    if (decision.kind === "unchanged") return { ok: true, task: head };
    if (decision.kind === "refused")
      return fail(decision.reason, decision.message);
    const absent = await notMember(
      this.session,
      channel,
      recipient(action, decision),
    );
    if (absent) return fail("failed", absent);
    if (action.kind === "send") {
      const linked = await linkSent(this.session, head);
      if (linked) return { ok: true, task: linked };
    }
    return this.commit(channel, head, decision, action.kind === "delete");
  }

  private async change(
    who: Access,
    base: Task,
    action: WriteAction,
  ): Promise<ActionResult> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const head = await this.head(base.channelId, base.id);
      if (!head) return fail("notFound", "This task no longer exists.");
      if (head.kind === "deleted")
        return action.kind === "delete"
          ? { ok: true, task: base }
          : fail("notFound", "This task was deleted.");
      const result = await this.apply(who, base, head.task, action);
      if (result !== "retry") return result;
    }
    return fail("changed", "The task keeps changing. Try again.");
  }

  /** A message in the thread that mentions the agent; the task stays as is. */
  private async reply(
    { channel }: Access,
    base: Task,
    text: string,
  ): Promise<ActionResult> {
    const message = text.trim();
    if (!message) return fail("failed", "Write a reply first.");
    const head = await this.head(base.channelId, base.id);
    if (head?.kind !== "live")
      return fail("notFound", "This task was deleted.");
    const { task } = head;
    const agent = task.content.assignee;
    if (!agent?.agent)
      return fail("failed", "This task has no agent to reply to.");
    const absent = await notMember(this.session, channel, agent.pubkey);
    if (absent) return fail("failed", absent);
    const name = await namesOf(this.session, [agent.pubkey]);
    return this.answer(task, message, agent.pubkey, name(agent.pubkey));
  }

  private async answer(
    task: Task,
    message: string,
    agent: string,
    name: string,
  ): Promise<ActionResult> {
    const mention = `@${name}`;
    const posted = await postToThread(
      this.session,
      task.channelId,
      message.includes(mention) ? message : `${mention} ${message}`,
      [agent],
      task.root,
    );
    if (!posted.ok)
      return fail("failed", `The reply was not sent: ${posted.reason}`);
    if (posted.root === task.root || task.readOnly) return { ok: true, task };
    const linked = await linkTask(this.session, task, {
      root: posted.root,
      replaced: posted.replaced,
    });
    return { ok: true, task: linked ?? task };
  }

  private async add(
    { channel }: Access,
    { source }: NewTask,
    first: Extract<Decision, { kind: "write" }>,
    id: string,
  ): Promise<ActionResult> {
    const taken = source && (await this.threadTask(channel.id, source));
    if (taken) return existing(taken);
    const template = createRevision(
      {
        id,
        channelId: channel.id,
        title: first.title,
        content: first.content,
        root: source?.threadRootId,
      },
      first.content.createdAt,
    );
    const saved = await writeRevision(this.session, template, channel.id, id);
    // The identity is taken: somebody else made the task of this thread.
    if (saved.status === "conflict" && (await this.head(channel.id, id)))
      return existing(id);
    if (saved.status !== "written") return unsaved(saved);
    const task = this.written(saved.event);
    if (!task) return fail("failed", "The saved task could not be read.");
    return this.follow(channel, task, task, first.effects);
  }

  /** The id of the task the thread already has, deleted or not. */
  private async threadTask(
    channelId: string,
    source: NonNullable<NewTask["source"]>,
  ): Promise<string | undefined> {
    const found = await findByRoot(
      this.session,
      channelId,
      source.threadRootId,
    );
    if (found.state === "live") return found.task.id;
    return found.state === "deleted" ? found.id : undefined;
  }

  /** The last live revision on top of the deletion, without sending. */
  private async bringBack(
    viewer: string,
    channelId: string,
    id: string,
  ): Promise<ActionResult | "retry"> {
    const [newest, ...older] = await readRevisions(this.session, channelId, id);
    const head = newest && parseRevision(newest);
    if (!head) return fail("notFound", "This task no longer exists.");
    if (head.kind === "live") return { ok: true, task: head.task };
    const last = older.map(taskOf).find((task) => task !== undefined);
    if (!last || last.readOnly) return unrestorable(last);
    return this.writeRestore(head, last, actor(viewer));
  }

  private async writeRestore(
    deletion: Readonly<{ eventId: string; root?: string | undefined }>,
    last: Task,
    who: Actor,
  ): Promise<ActionResult | "retry"> {
    const content = restoredContent(last, who);
    const template = restoreRevision(deletion, last, content, who.now);
    const saved = await writeRevision(
      this.session,
      template,
      last.channelId,
      last.id,
    );
    // Somebody else got there first: look again.
    if (saved.status === "conflict" || saved.status === "deleted")
      return "retry";
    if (saved.status !== "written") return unsaved(saved);
    const task = this.written(saved.event);
    return task
      ? { ok: true, task }
      : fail("failed", "The restored task could not be read.");
  }
}
