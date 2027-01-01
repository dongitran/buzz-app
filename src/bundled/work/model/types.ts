/** Tasks stored as NIP-AR artifacts, one thread per task. */
export const TASK_TYPE = "work.task";

export const TASK_STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "canceled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const OPEN_STATUSES: readonly TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "blocked",
];
export const CLOSED_STATUSES: readonly TaskStatus[] = ["done", "canceled"];

export const TASK_PRIORITIES = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TITLE_MAX_CHARS = 200;
export const TITLE_MAX_BYTES = 512;
export const DESCRIPTION_MAX_CHARS = 8000;
export const COMMENT_MAX_CHARS = 4000;

export type Assignee = Readonly<{ pubkey: string; agent: boolean }>;

export type Dispatch = Readonly<{
  /** The sequence number written into the request message. */
  seq: number;
  /** The request message, once the relay accepted it. */
  message?: string | undefined;
  by: string;
  /** Unix seconds. */
  at: number;
  /** SHA-256 hex of `title + "\n" + description` as sent. */
  hash: string;
}>;

/*
 * Times (startedAt, finishedAt, completedAt, createdAt, updatedAt, dispatch.at)
 * are Unix seconds, whole numbers.
 *
 * Revisions are written with op "create", "update" (status and assignee
 * changes too), "delete" and "restore". "move" changes the channel, and the
 * relay refuses it otherwise.
 *
 * A head whose content cannot be read is still shown: status, priority and
 * assignee from its tags (else "backlog" and "none"), no description, seq 0,
 * createdBy = updatedBy = its author, times = its created_at, readOnly.
 */

/**
 * The artifact's JSON content. Optional fields are omitted, never written as
 * null; readers accept null as absent. Unknown keys are written back unchanged.
 */
export type TaskContent = Readonly<{
  v: 1;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** Calendar day, `YYYY-MM-DD`. */
  due?: string | undefined;
  assignee?: Assignee | undefined;
  /** Counts the decisions that change what the assignee should do. */
  seq: number;
  dispatch?: Dispatch | undefined;
  blockedBy?: "agent" | "person" | undefined;
  startedAt?: number | undefined;
  finishedAt?: number | undefined;
  completedAt?: number | undefined;
  /** The message the task was made from. */
  source?: string | undefined;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}>;

export type Task = Readonly<{
  /** Artifact `d`. */
  id: string;
  /** Home channel `h`. */
  channelId: string;
  /** The head revision: the next revision's `prev`. */
  eventId: string;
  title: string;
  /** The thread of the task. Every revision must carry it forward. */
  root?: string | undefined;
  /** Author of the head revision. */
  updatedBy: string;
  content: TaskContent;
  /** Content keys this version doesn't know, written back unchanged. */
  extraContent: Readonly<Record<string, unknown>>;
  /**
   * Tags outside the envelope and the filter tags, written back unchanged.
   * Never `auth` (it attests the previous signer, and the relay checks it
   * against the next one) or `preview` (bound to the previous revision).
   */
  extraTags: readonly (readonly string[])[];
  /** A newer format or unreadable content: shown, never written. */
  readOnly: boolean;
}>;

export type Revision = Readonly<{
  eventId: string;
  by: string;
  /** Unix seconds. */
  at: number;
  op: "create" | "update" | "move" | "delete" | "restore";
  /** Absent for a deletion. */
  task?: Task | undefined;
}>;

export type TaskRead =
  | Readonly<{ state: "live"; task: Task }>
  | Readonly<{
      state: "deleted";
      id: string;
      channelId: string;
      eventId: string;
      by: string;
      at: number;
    }>
  | Readonly<{ state: "missing" }>;

export type NewTask = Readonly<{
  channelId: string;
  title: string;
  description: string;
  status: "backlog" | "todo";
  priority: TaskPriority;
  due?: string | undefined;
  assignee?: Assignee | undefined;
  /** Made from a message: one task per thread. */
  source?: Readonly<{ messageId: string; threadRootId: string }> | undefined;
}>;

export type TaskPatch = Readonly<{
  title?: string | undefined;
  description?: string | undefined;
  priority?: TaskPriority | undefined;
  /** `null` clears the date. */
  due?: string | null | undefined;
}>;

export type TaskAction =
  /** Send, send again or continue: asks the assignee agent to work. */
  | Readonly<{ kind: "send" }>
  | Readonly<{ kind: "stop" }>
  /** `send` also asks an agent assignee to work. */
  | Readonly<{
      kind: "assign";
      assignee: Assignee | undefined;
      send: boolean;
    }>
  | Readonly<{ kind: "move"; status: TaskStatus; send: boolean }>
  | Readonly<{ kind: "approve" }>
  | Readonly<{ kind: "requestChanges"; comment: string }>
  | Readonly<{ kind: "edit"; patch: TaskPatch }>
  | Readonly<{ kind: "delete" }>
  /**
   * A message in the task's thread that mentions the agent, such as an answer
   * to its question; the task doesn't change.
   */
  | Readonly<{ kind: "reply"; text: string }>;

export type ActionResult =
  | Readonly<{
      ok: true;
      /** The new head; for a deletion, the last live one. */
      task: Task;
      /** The task changed, but a message did not go out. */
      warning?: "notSent" | "notStopped" | undefined;
      /** A `!cancel` went out. */
      stopSent?: boolean | undefined;
    }>
  | Readonly<{
      ok: false;
      /** `changed`: someone else changed what this action was based on. */
      reason: "changed" | "denied" | "notFound" | "unsupported" | "failed";
      /** Ready to show to the person. */
      message: string;
    }>
  /** A thread already has a task (possibly deleted). */
  | Readonly<{
      ok: false;
      reason: "exists";
      taskId: string;
      message: string;
    }>;
