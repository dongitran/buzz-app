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
}>;

export type Assignable = Readonly<{
  pubkey: string;
  name: string;
  agent: boolean;
}>;

export type BoardState = Readonly<{
  /** `unsupported`: this community's relay has no artifact sync or writes. */
  status: "loading" | "ready" | "unsupported" | "error";
  /** Stream channels the viewer joined, except ones it may not read. */
  channels: readonly ChannelOption[];
  /** Every open task of `channels`. */
  open: readonly Task[];
  /** Done and canceled tasks read so far. */
  closed: readonly Task[];
  closedMore: boolean;
  closedLoading: boolean;
  /** By task id, for tasks whose thread matters to their attention state. */
  activity: ReadonlyMap<string, TaskActivity>;
  error?: string | undefined;
}>;

/** One task kept current, also after it leaves the open set. */
export type TaskWatch = Readonly<{
  /** Undefined while the first read is on its way. */
  snapshot(): TaskRead | undefined;
  subscribe(listener: () => void): () => void;
}>;

/**
 * Everything the Work UI does with tasks. One per relay session, shared by
 * every surface; see `workController`. Reads only while something subscribes.
 */
export type WorkController = Readonly<{
  /** Stable between changes, for useSyncExternalStore. */
  snapshot(): BoardState;
  subscribe(listener: () => void): () => void;
  /** Reads done and canceled tasks, one page per call. */
  loadClosed(): Promise<void>;
  watch(channelId: string, id: string): TaskWatch;
  /** Newest first. */
  history(channelId: string, id: string): Promise<readonly Revision[]>;
  /** The task of a thread, deleted ones included. */
  findByRoot(channelId: string, rootId: string): Promise<TaskRead>;
  /** The channel's members who can be given a task. */
  assignees(channelId: string): Promise<readonly Assignable[]>;
  /** Who else last changed the title or description, if anyone. */
  textEditedByOther(task: Task): Promise<string | undefined>;
  create(input: NewTask): Promise<ActionResult>;
  /** `base` is the task the person saw; see the action rules for `changed`. */
  run(base: Task, action: TaskAction): Promise<ActionResult>;
  restore(channelId: string, id: string): Promise<ActionResult>;
}>;
