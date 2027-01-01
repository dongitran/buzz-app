import { sendOnAssign } from "./rules";
import type { Task, TaskAction, TaskContent, TaskPatch } from "./types";

type Field = "seq" | "status" | "assignee" | "title" | "description";

const VALUE: Readonly<Record<Field, (task: Task) => unknown>> = {
  seq: (task) => task.content.seq,
  status: (task) => task.content.status,
  assignee: (task) => task.content.assignee?.pubkey,
  title: (task) => task.title,
  description: (task) => task.content.description,
};

const REQUEST_FIELDS = [
  "seq",
  "status",
  "title",
  "description",
  "assignee",
] as const satisfies readonly Field[];

/**
 * What each action was decided on. An edit is merged field by field instead
 * (`mergeEdit`); deleting or replying never depends on what the task said.
 */
const DEPENDS_ON: Readonly<Record<TaskAction["kind"], readonly Field[]>> = {
  send: REQUEST_FIELDS,
  requestChanges: REQUEST_FIELDS,
  stop: ["assignee"],
  assign: ["assignee"],
  move: ["status", "assignee"],
  approve: ["status", "seq"],
  edit: [],
  delete: [],
  reply: [],
};

const differs = (base: Task, head: Task, fields: readonly Field[]) =>
  fields.some((field) => VALUE[field](base) !== VALUE[field](head));

const onAssign = ({ content }: Task) =>
  sendOnAssign(content.status, content.blockedBy);

/** Whether somebody changed, since the person saw `base`, what the action relies on. */
export function changedSince(
  base: Task,
  head: Task,
  action: TaskAction,
): boolean {
  if (differs(base, head, DEPENDS_ON[action.kind])) return true;
  if (action.kind !== "assign" && action.kind !== "move") return false;
  if (!action.send) return false;
  // Sending work along also relies on the text sent, and for a new assignee on
  // how it would start.
  return (
    differs(base, head, ["title", "description"]) ||
    (action.kind === "assign" && onAssign(base) !== onAssign(head))
  );
}

/**
 * Who else last wrote the title or description the task shows now, from its
 * revisions newest first. A restore or link copies the text, so the author is
 * whoever introduced the value, not whoever wrote the newest revision.
 */
export function otherWriter(
  revisions: readonly Task[],
  viewer: string,
): string | undefined {
  const [head] = revisions;
  if (!head) return undefined;
  const introducedAt = (same: (task: Task) => boolean) => {
    const end = revisions.findIndex((task) => !same(task));
    return (end === -1 ? revisions.length : end) - 1;
  };
  return [
    introducedAt((task) => task.title === head.title),
    introducedAt(
      (task) => task.content.description === head.content.description,
    ),
  ]
    .sort((a, b) => a - b)
    .map((index) => revisions[index]?.updatedBy)
    .find((by) => by !== undefined && by !== viewer);
}

type Editable = Readonly<{
  title: string;
  description: string;
  priority: TaskContent["priority"];
  due: string | undefined;
}>;

const editable = (task: Task): Editable => ({
  title: task.title,
  description: task.content.description,
  priority: task.content.priority,
  due: task.content.due,
});

function wanted(patch: TaskPatch): Partial<Editable> {
  const { title, description, priority, due } = patch;
  return {
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(description === undefined ? {} : { description }),
    ...(priority === undefined ? {} : { priority }),
    // `null` clears the date.
    ...(due === undefined ? {} : { due: due ?? undefined }),
  };
}

export type EditMerge =
  /** Somebody else gave a field this edit changes another value. */
  | Readonly<{ changed: true }>
  | Readonly<{
      changed: false;
      /** False when the head already says all of it. */
      touched: boolean;
      title: string;
      content: TaskContent;
    }>;

/**
 * Three-way merge of an edit: a field the person left as they saw it keeps
 * what the head says now, so other people's changes survive.
 */
export function mergeEdit(base: Task, head: Task, patch: TaskPatch): EditMerge {
  const before = editable(base);
  const now = editable(head);
  const mine = wanted(patch);
  const next: Record<string, unknown> = { ...now };
  let touched = false;
  for (const key of Object.keys(mine) as (keyof Editable)[]) {
    const value = mine[key];
    if (value === before[key] || value === now[key]) continue;
    if (now[key] !== before[key]) return { changed: true };
    next[key] = value;
    touched = true;
  }
  const { title, description, priority, due } = next as Editable;
  return {
    changed: false,
    touched,
    title,
    content: { ...head.content, description, priority, due },
  };
}
