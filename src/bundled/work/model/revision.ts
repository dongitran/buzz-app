import type { EventTemplate } from "nostr-tools";
import { TASK_KIND } from "./parse";
import { type Task, type TaskContent, TASK_TYPE } from "./types";

type Identity = Readonly<{ id: string; channelId: string }>;

/** The tags the relay filters on, rebuilt from the content of every revision. */
const filterTags = (content: TaskContent) => [
  ["status", content.status],
  ["priority", content.priority],
  ["assignee", content.assignee?.pubkey ?? "none"],
  ...(content.due ? [["due", content.due]] : []),
];

const envelopeTags = (
  { id, channelId }: Identity,
  op: "create" | "update" | "delete" | "restore",
) => [
  ["ar", "1"],
  ["d", id],
  ["h", channelId],
  ["type", TASK_TYPE],
  ["op", op],
];

type Body = Readonly<{
  title: string;
  content: TaskContent;
  root?: string | undefined;
  extraContent?: Readonly<Record<string, unknown>> | undefined;
  extraTags?: readonly (readonly string[])[] | undefined;
}>;

function liveRevision(
  tags: string[][],
  body: Body,
  now: number,
): EventTemplate {
  return {
    kind: TASK_KIND,
    created_at: now,
    // JSON drops absent fields; unknown keys of the head are written back.
    content: JSON.stringify({ ...body.extraContent, ...body.content }),
    tags: [
      ...tags,
      ["title", body.title],
      ...(body.root ? [["root", body.root]] : []),
      ...filterTags(body.content),
      ...(body.extraTags ?? []).map((tag) => [...tag]),
    ],
  };
}

export function createRevision(
  input: Identity & Body,
  now: number,
): EventTemplate {
  return liveRevision(envelopeTags(input, "create"), input, now);
}

/** The next revision of `head`. A `root` is given only to set or replace it. */
export function updateRevision(
  head: Task,
  next: Pick<Body, "title" | "content" | "root">,
  now: number,
): EventTemplate {
  return liveRevision(
    [...envelopeTags(head, "update"), ["prev", head.eventId]],
    {
      title: next.title,
      content: next.content,
      root: next.root ?? head.root,
      extraContent: head.extraContent,
      extraTags: head.extraTags,
    },
    now,
  );
}

/** Brings back the last live revision `last` on top of its deletion. */
export function restoreRevision(
  deletion: Readonly<{ eventId: string; root?: string | undefined }>,
  last: Task,
  content: TaskContent,
  now: number,
): EventTemplate {
  return liveRevision(
    [...envelopeTags(last, "restore"), ["prev", deletion.eventId]],
    {
      title: last.title,
      content,
      root: deletion.root ?? last.root,
      extraContent: last.extraContent,
      extraTags: last.extraTags,
    },
    now,
  );
}

/** NIP-AR keeps only the envelope and `root` on a deletion. */
export function deleteRevision(head: Task, now: number): EventTemplate {
  return {
    kind: TASK_KIND,
    created_at: now,
    content: "",
    tags: [
      ...envelopeTags(head, "delete"),
      ["prev", head.eventId],
      ...(head.root ? [["root", head.root]] : []),
    ],
  };
}
