import type { TaskActivity } from "../model/attention";
import type {
  ActionResult,
  NewTask,
  Revision,
  Task,
  TaskAction,
  TaskRead,
} from "../model/types";

/** A channel whose tasks the viewer can see; guests can't write. */
export type ChannelOption = Readonly<{
  id: string;
  name: string;
  writable: boolean;
  /** Who is in the channel; absent while its roster isn't read. */
  members?: readonly string[] | undefined;
}>;

export type Assignable = Readonly<{
  pubkey: string;
  name: string;
  agent: boolean;
  /** An agent's owner as its profile names it; display only. */
  ownerPubkey?: string | undefined;
}>;

export type BoardState = Readonly<{
  /** `unsupported`: this community's relay has no artifact sync or writes. */
  status: "loading" | "ready" | "unsupported" | "error";
  /** Stream channels the viewer joined, except ones it may not read. */
  channels: readonly ChannelOption[];
  /** Every task of `channels`, whatever its status. */
  tasks: readonly Task[];
  /** Done and canceled tasks are left out: too many to show. */
  closedOmitted: boolean;
  /** By task id, for tasks whose thread matters to their attention state. */
  activity: ReadonlyMap<string, TaskActivity>;
  error?: string | undefined;
}>;

/** What a watch holds: also a first read that failed. */
export type WatchedRead = TaskRead | Readonly<{ state: "failed" }>;

/** One task kept current. */
export type TaskWatch = Readonly<{
  /** Undefined while the first read is on its way. */
  snapshot(): WatchedRead | undefined;
  subscribe(listener: () => void): () => void;
  /** Reads again after a failure. */
  retry(): void;
}>;

/** The task of a thread, for the chip on its first message. */
export type ThreadTask = Readonly<{
  snapshot(): Task | undefined;
  subscribe(listener: () => void): () => void;
}>;

/**
 * Everything the Work UI does with tasks. One per relay session, shared by
 * every surface; see `workController`.
 *
 * Reading:
 * - The board is one `session.artifacts.sync` per 250 channels:
 *   {artifact:"current", kinds:[45010], "#h", "#type":["work.task"]}. Reopen
 *   when the channel list changes. A view the relay ends as `restricted` is
 *   split in halves until the channel it may not read is left out. A view
 *   over 4096 tasks is reopened with "#status" of OPEN_STATUSES, and
 *   `closedOmitted` is set.
 * - `sync` throws at 32 views per session: catch it and report "error".
 * - `threadTask` keeps one such sync of its own channel while it has
 *   listeners, shared by that channel's chips.
 * - `watch` opens no view: it reads the board's or a chip's, when open. An id
 *   they do not hold gets one history read (limit 1): live, deleted or
 *   missing, or "failed" until `retry` or a change; read it again when the id
 *   leaves a view.
 * - Only the board covers every channel and reads threads.
 * - Every view, timer and read ends when its last listener leaves, and when
 *   `session.lifetimeSignal` aborts.
 *
 * Writing:
 * - An action that changes nothing (same assignee, same status, an empty
 *   patch) returns ok and writes nothing.
 * - Before a write that sends, the agent must be a member of the channel,
 *   else "failed" and nothing is written.
 * - Every revision rebuilds the status, priority, assignee ("none" when
 *   empty) and due tags from its content.
 * - A revision whose result is unknown: read the head (history, limit 1) and
 *   go on only when its id is the one signed, else "failed", nothing sent.
 * - Relay refusals: "conflict: artifact head changed" reads again; "conflict:
 *   artifact identity is taken" means a task exists; "deleted artifacts
 *   require restore" means it was deleted meanwhile.
 * - Opening of a request: "changes" for requestChanges; else "new" without a
 *   dispatch; else "takeover" for assign; else "changed" when the hash
 *   differs; else "again".
 * - A note goes to `root`. Without one, a mention goes to the top level and
 *   becomes the root, and the approval and move notes post nothing.
 * - A person who closes or reopens a task leaves such a note, except where a
 *   request goes out, which shows in the thread by itself.
 * - A reply the relay refuses because the root was deleted ("reply parent not
 *   found") goes to the top level, and that message becomes the root.
 * - "!cancel" replies to `dispatch.message` in the thread of `root`.
 */
export type WorkController = Readonly<{
  /** Stable between changes, for useSyncExternalStore. */
  snapshot(): BoardState;
  subscribe(listener: () => void): () => void;
  /** Reads the channels and tasks again after the board failed. */
  retry(): void;
  watch(channelId: string, id: string): TaskWatch;
  threadTask(channelId: string, rootId: string): ThreadTask;
  /** Newest first. */
  history(channelId: string, id: string): Promise<readonly Revision[]>;
  /**
   * The task of a thread: the derived id first (also when deleted), then the
   * current view by "#root". `create` with a `source` asks it first.
   */
  findByRoot(channelId: string, rootId: string): Promise<TaskRead>;
  /** The channel's members who can be given a task. */
  assignees(channelId: string): Promise<readonly Assignable[]>;
  /**
   * Who else last changed the title or description, if anyone. Ask before a
   * send, an assign or a move that sends, and requestChanges.
   */
  textEditedByOther(task: Task): Promise<string | undefined>;
  create(input: NewTask): Promise<ActionResult>;
  /** `base` is the task the person saw; see the action rules for `changed`. */
  run(base: Task, action: TaskAction): Promise<ActionResult>;
  restore(channelId: string, id: string): Promise<ActionResult>;
}>;
