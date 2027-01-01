import type { Revision, Task } from "../model/types";
import { PRIORITY_LABELS, STATUS_LABELS } from "./format";

type Name = (pubkey: string) => string;
type Change = (before: Task, after: Task, name: Name) => string | undefined;

const CHANGES: readonly Change[] = [
  (before, after) =>
    before.title === after.title ? undefined : `renamed it “${after.title}”`,
  (before, after) =>
    before.content.description === after.content.description
      ? undefined
      : "edited the description",
  (before, after) =>
    before.content.status === after.content.status
      ? undefined
      : `moved it to ${STATUS_LABELS[after.content.status]}`,
  (before, after, name) => {
    const next = after.content.assignee?.pubkey;
    if (before.content.assignee?.pubkey === next) return undefined;
    return next ? `assigned ${name(next)}` : "removed the assignee";
  },
  (before, after) =>
    before.content.priority === after.content.priority
      ? undefined
      : `set priority to ${PRIORITY_LABELS[after.content.priority]}`,
  (before, after) => {
    const { due } = after.content;
    if (before.content.due === due) return undefined;
    return due ? `set the due date to ${due}` : "removed the due date";
  },
  (before, after, name) => {
    const { dispatch, assignee } = after.content;
    if (!dispatch || dispatch.seq === before.content.dispatch?.seq)
      return undefined;
    return `sent it to ${assignee ? name(assignee.pubkey) : "the agent"}`;
  },
];

function describe(
  revision: Revision,
  before: Task | undefined,
  name: Name,
): string | undefined {
  if (revision.op === "delete") return "deleted the task";
  if (revision.op === "restore") return "restored the task";
  if (revision.op === "create") return "created the task";
  const after = revision.task;
  if (!before || !after) return "updated the task";
  const changes = CHANGES.flatMap(
    (change) => change(before, after, name) ?? [],
  );
  return changes.length ? changes.join(", ") : undefined;
}

export type HistoryLine = Readonly<{
  eventId: string;
  by: string;
  at: number;
  what: string;
}>;

/**
 * One line per change a person can see, newest first; revisions that only link
 * a message to the task are left out.
 */
export function historyLines(
  history: readonly Revision[],
  name: Name,
): readonly HistoryLine[] {
  return history.flatMap((revision, index) => {
    const what = describe(revision, history[index + 1]?.task, name);
    const { eventId, by, at } = revision;
    return what ? [{ eventId, by, at, what }] : [];
  });
}
