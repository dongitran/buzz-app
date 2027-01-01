import { z } from "zod";
import type { EventData } from "../../../features/relay/events";
import {
  type Revision,
  type Task,
  type TaskContent,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPE,
} from "./types";

/** NIP-AR's artifact revision kind. */
export const TASK_KIND = 45010;

const HEX = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DUE_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Tags that every write rebuilds, or must not carry over: `auth` attests only
 * the previous signer and `preview` is bound to the previous revision.
 */
const REBUILT_TAGS: ReadonlySet<string> = new Set([
  "ar",
  "d",
  "h",
  "type",
  "title",
  "op",
  "prev",
  "root",
  "status",
  "priority",
  "assignee",
  "due",
  "auth",
  "preview",
]);

const KNOWN_CONTENT: ReadonlySet<string> = new Set([
  "v",
  "description",
  "status",
  "priority",
  "due",
  "assignee",
  "seq",
  "dispatch",
  "blockedBy",
  "startedAt",
  "finishedAt",
  "completedAt",
  "source",
  "createdBy",
  "createdAt",
  "updatedAt",
]);

/** Writers omit absent fields; readers also accept `null` as absent. */
const absent = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? undefined);
const time = z.number().nonnegative();
const count = z.number().int().nonnegative();

// Loose nested objects keep keys this version doesn't know when written back.
const contentSchema = z.object({
  v: z.number(),
  description: z.string(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  due: absent(z.string().regex(DUE_DAY)),
  assignee: absent(
    z.looseObject({ pubkey: z.string().regex(HEX), agent: z.boolean() }),
  ),
  seq: count,
  dispatch: absent(
    z.looseObject({
      seq: count,
      message: absent(z.string().regex(HEX)),
      by: z.string(),
      at: time,
      hash: z.string(),
    }),
  ),
  blockedBy: absent(z.enum(["agent", "person"])),
  startedAt: absent(time),
  finishedAt: absent(time),
  completedAt: absent(time),
  source: absent(z.string()),
  createdBy: z.string(),
  createdAt: time,
  updatedAt: time,
});

type Op = Revision["op"];
const OPS: readonly Op[] = ["create", "update", "move", "delete", "restore"];

export type ParsedRevision =
  | Readonly<{ kind: "live"; op: Op; task: Task }>
  | Readonly<{
      kind: "deleted";
      op: "delete";
      id: string;
      channelId: string;
      eventId: string;
      by: string;
      at: number;
      root?: string | undefined;
    }>;

const tagValue = (event: EventData, name: string) =>
  event.tags.find((tag) => tag[0] === name)?.[1];

const matching = (value: string | undefined, pattern: RegExp) =>
  value && pattern.test(value) ? value : undefined;

function envelope(event: EventData) {
  if (
    event.kind !== TASK_KIND ||
    tagValue(event, "ar") !== "1" ||
    tagValue(event, "type") !== TASK_TYPE
  )
    return undefined;
  const id = matching(tagValue(event, "d"), UUID);
  const channelId = matching(tagValue(event, "h"), UUID);
  const op = OPS.find((value) => value === tagValue(event, "op"));
  if (!id || !channelId || !op) return undefined;
  return { id, channelId, op, root: matching(tagValue(event, "root"), HEX) };
}

function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value))
      : undefined;
  } catch {
    return undefined;
  }
}

const compact = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as T;

/** What the tags say when the content cannot be read. */
function fromTags(event: EventData): TaskContent {
  const status = tagValue(event, "status");
  const priority = tagValue(event, "priority");
  const assignee = tagValue(event, "assignee");
  return {
    v: 1,
    description: "",
    status: TASK_STATUSES.find((value) => value === status) ?? "backlog",
    priority: TASK_PRIORITIES.find((value) => value === priority) ?? "none",
    ...(assignee && HEX.test(assignee)
      ? { assignee: { pubkey: assignee, agent: false } }
      : {}),
    seq: 0,
    createdBy: event.pubkey,
    createdAt: event.created_at,
    updatedAt: event.created_at,
  };
}

function readContent(event: EventData) {
  const raw = jsonObject(event.content);
  const parsed = raw ? contentSchema.safeParse(raw) : undefined;
  if (!raw || !parsed?.success)
    return { content: fromTags(event), extra: {}, readOnly: true };
  const extra = Object.fromEntries(
    Object.entries(raw).filter(([key]) => !KNOWN_CONTENT.has(key)),
  );
  // A newer format is shown as far as it can be read, and never written.
  const content = compact({ ...parsed.data, v: 1 as const });
  return { content, extra, readOnly: parsed.data.v !== 1 };
}

function readTask(
  event: EventData,
  head: NonNullable<ReturnType<typeof envelope>>,
): Task {
  const { content, extra, readOnly } = readContent(event);
  return {
    id: head.id,
    channelId: head.channelId,
    eventId: event.id,
    title: tagValue(event, "title") ?? "",
    ...(head.root ? { root: head.root } : {}),
    updatedBy: event.pubkey,
    content,
    extraContent: extra,
    extraTags: event.tags
      .filter((tag) => !REBUILT_TAGS.has(tag[0] ?? ""))
      .map((tag) => [...tag]),
    readOnly,
  };
}

/** Undefined for an event that is not a revision of a task. */
export function parseRevision(event: EventData): ParsedRevision | undefined {
  const head = envelope(event);
  if (!head) return undefined;
  if (head.op !== "delete")
    return { kind: "live", op: head.op, task: readTask(event, head) };
  return {
    kind: "deleted",
    op: "delete",
    id: head.id,
    channelId: head.channelId,
    eventId: event.id,
    by: event.pubkey,
    at: event.created_at,
    ...(head.root ? { root: head.root } : {}),
  };
}

/** One entry of a task's history; undefined for another event. */
export function toRevision(event: EventData): Revision | undefined {
  const parsed = parseRevision(event);
  if (!parsed) return undefined;
  return {
    eventId: event.id,
    by: event.pubkey,
    at: event.created_at,
    op: parsed.op,
    ...(parsed.kind === "live" ? { task: parsed.task } : {}),
  };
}
